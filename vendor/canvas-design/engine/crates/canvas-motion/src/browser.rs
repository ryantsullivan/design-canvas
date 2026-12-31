//! The browser path: draws the frames of a scene in headless Chromium, for scenes that the engine
//! cannot draw itself (HTML, films, WebGL). It plays the same player as a page and as the engine.

use std::{
    collections::HashMap,
    path::PathBuf,
    sync::mpsc::{Receiver, sync_channel},
    thread,
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD};
use canvas_browser::{Failed, Reply, Tab};
use resvg::tiny_skia::Pixmap;
use serde_json::json;

use crate::{FontFace, Frame, Frames, Notes, RenderError, Scene, film, render};

impl From<Failed> for RenderError {
    fn from(failed: Failed) -> Self {
        match failed {
            Failed::Browser(why) => Self::Browser(why),
            Failed::Page(why) => Self::Scene(why),
            Failed::Crashed => render::stopped(),
            Failed::TimedOut(limit) => Self::TimedOut(limit),
        }
    }
}

const RUNTIME: &str = include_str!("../js/browser-runtime.js");

/// Where the page and the scene seem to be. Relative imports need an address to be relative to, deep
/// enough for a few `../`. No such host can exist, and the engine answers for it.
const PAGE: &str = "https://scene.invalid/a/b/c/";
const SCENE: &str = "https://scene.invalid/a/b/c/scene.js";
/// How much of a file goes in one message. The browser hangs up at about 100 MB.
const PART: usize = 24 << 20;

/// How many browsers in a row may lose their graphics on one frame. On a Windows machine that has just
/// started, the first one often does, and the next one does not.
const TRIES: usize = 4;

/// A Chromium on this machine.
#[derive(Clone, Debug)]
pub struct Browser {
    pub program: PathBuf,
    /// How long starting, or one frame, may take.
    pub timeout: Duration,
    /// How many browsers share the frames. Each takes a few hundred megabytes.
    pub workers: usize,
}

impl Browser {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        let processors = thread::available_parallelism().map_or(2, usize::from);
        let program = program.into();
        Self {
            // The browser is started from another folder.
            program: std::path::absolute(&program).unwrap_or(program),
            timeout: Duration::from_secs(30),
            workers: processors.min(4),
        }
    }

    /// The one that `CANVAS_CHROMIUM` names, the first on the `PATH`, one that is installed on Windows,
    /// or the newest that Playwright has fetched. Only looks at files, and starts nothing.
    pub fn find() -> Option<Self> {
        canvas_browser::find().map(Self::new)
    }

    /// Draw frames and hand them over in order, as [`Renderer::draw`](crate::Renderer::draw) does.
    pub fn draw(
        &self,
        scene: &Scene,
        frames: &Frames,
        mut each: impl FnMut(Frame) -> Result<(), RenderError>,
    ) -> Result<Notes, RenderError> {
        let size = frames.size(scene)?;
        // A page would leave out a colour that it cannot read, and say nothing.
        scene.background.as_deref().map(render::colour).transpose()?;
        let count = self.workers.clamp(1, frames.range.len().max(1));
        thread::scope(|scope| {
            let start = |at: usize| {
                // Short, so that a browser that is ahead waits instead of filling the memory.
                let (send, drawn) = sync_channel(1);
                scope.spawn(move || {
                    let draw = || -> Result<(), RenderError> {
                        let mut page = Page::open(self, scene, frames)?;
                        for number in frames.range.clone().skip(at).step_by(count) {
                            let mut tries = 1;
                            let pixels = loop {
                                if let Some(pixels) = page.frame(number, frames.fps, size)? {
                                    break pixels;
                                }
                                if tries == TRIES {
                                    let why = "it lost the graphics that WebGL draws with";
                                    return Err(RenderError::Browser(why.into()));
                                }
                                tries += 1;
                                page = page.again(self, scene, frames)?;
                            };
                            // Nobody is listening when the drawing has been given up.
                            if send.send(Ok(Drawn::Frame(pixels))).is_err() {
                                break;
                            }
                        }
                        let _ = send.send(Ok(Drawn::Done(std::mem::take(&mut page.notes))));
                        Ok(())
                    };
                    if let Err(error) = draw() {
                        let _ = send.send(Err(error));
                    }
                });
                drawn
            };
            let drawn: Vec<Receiver<_>> = (0..count).map(start).collect();
            let hear = |at: usize| drawn[at % count].recv().map_err(|_| render::stopped())?;
            for (at, number) in frames.range.clone().enumerate() {
                let Drawn::Frame(pixels) = hear(at)? else { return Err(render::stopped()) };
                each(Frame { number, width: size.0, height: size.1, pixels: &pixels })?;
            }
            let mut notes = Notes::default();
            for at in 0..count {
                let Drawn::Done(more) = hear(at)? else { return Err(render::stopped()) };
                if at == 0 { notes = more } else { notes.add(more) }
            }
            Ok(notes)
        })
    }
}

/// What a browser hands over.
enum Drawn {
    Frame(Vec<u8>),
    Done(Notes),
}

/// A tab with a scene in it, in a browser of its own.
struct Page {
    tab: Tab,
    notes: Notes,
    /// Whether there has been a frame.
    drawn: bool,
    films: Vec<crate::Reel>,
    /// The film pieces of each element that has some.
    pieces: Vec<(String, Vec<crate::Piece>)>,
}

impl Page {
    /// Start a browser and draw the scene in it.
    fn open(browser: &Browser, scene: &Scene, frames: &Frames) -> Result<Self, RenderError> {
        // The scene and the modules it can import, by the addresses that they seem to have.
        let mut code = HashMap::from([(SCENE.to_owned(), scene.code.clone())]);
        let mut modules = HashMap::new();
        for (at, (name, own)) in scene.modules.iter().enumerate() {
            let address = format!("{PAGE}module-{at}.js");
            code.insert(address.clone(), own.clone());
            modules.insert(name, address);
        }
        // The page itself or the scene, and nothing else.
        let answers = move |_: &str, address: &str| {
            let (kind, body) = match address == PAGE {
                true => ("text/html", "<!doctype html><body>"),
                false => ("text/javascript", code.get(address)?.as_str()),
            };
            let kind = format!("{kind}; charset=utf-8");
            Some(Reply { status: 200, kind, body: body.into() })
        };
        let tab = Tab::open(&browser.program, browser.timeout, Box::new(answers))?;
        // One that cannot be read is an error further down.
        let tracks = crate::Timeline::parse(&scene.timeline).unwrap_or_default().tracks;
        let films = tracks.into_iter().filter_map(|(id, track)| Some((id, track.film?)));
        let mut page = Self {
            tab,
            notes: Notes::default(),
            drawn: false,
            films: scene.films.clone(),
            pieces: films.collect(),
        };
        page.tab.ask("Page.navigate", json!({ "url": PAGE }))?;
        let screen = json!({
            "width": scene.width, "height": scene.height,
            "deviceScaleFactor": frames.scale, "mobile": false,
        });
        page.tab.ask("Emulation.setDeviceMetricsOverride", screen)?;
        let clear = json!({ "color": { "r": 0, "g": 0, "b": 0, "a": 0 } });
        page.tab.ask("Emulation.setDefaultBackgroundColorOverride", clear)?;
        page.tab.ask("Emulation.setTimezoneOverride", json!({ "timezoneId": "UTC" }))?;
        page.tab.ask("Emulation.setLocaleOverride", json!({ "locale": "en-US" }))?;
        page.tab.run(RUNTIME.to_owned())?;
        for (name, data) in &scene.images {
            page.give(&format!("image {name}"), data)?;
        }
        for (at, font) in scene.fonts.iter().enumerate() {
            page.give(&format!("font {at}"), &font.data)?;
        }
        let fonts = scene.fonts.iter().map(
            |FontFace { family, weight, italic, .. }| {
                json!({ "family": family, "weight": weight, "italic": italic })
            },
        );
        let files = json!({
            "modules": modules, "images": scene.images.keys().collect::<Vec<_>>(),
            "fonts": fonts.collect::<Vec<_>>(), "background": scene.background,
        });
        // The scene is drawn as it is at 0 first, and not again for a frame at that time.
        if frames.range.start == 0 {
            page.stills(0.0)?;
        }
        let start = format!("__motion.start({files}, {}, {})", json!(SCENE), scene.input()?);
        page.tab.run(start)?;
        Ok(page)
    }

    /// The same scene in a new browser, which goes on with what this one found out.
    fn again(
        mut self,
        browser: &Browser,
        scene: &Scene,
        frames: &Frames,
    ) -> Result<Self, RenderError> {
        let (notes, drawn) = (std::mem::take(&mut self.notes), self.drawn);
        drop(self);
        let mut page = Self::open(browser, scene, frames)?;
        (page.notes, page.drawn) = (notes, drawn);
        Ok(page)
    }

    /// Hand a file to the page, in parts that fit in a message.
    fn give(&mut self, name: &str, data: &[u8]) -> Result<(), RenderError> {
        for part in data.chunks(PART) {
            let part = STANDARD.encode(part);
            self.tab.run(format!("__motion.give({}, \"{part}\")", json!(name)))?;
        }
        Ok(())
    }

    /// Hand over the pictures that the films show at a time.
    fn stills(&mut self, time: f64) -> Result<(), RenderError> {
        for (id, pieces) in self.pieces.clone() {
            let now = film::at(&pieces, time);
            let still = now.and_then(|(piece, at)| film::still(&self.films, &piece.src, at));
            let still = still.map(|picture| STANDARD.encode(picture));
            let src = now.map(|(piece, _)| &piece.src);
            self.tab.run(format!(
                "__motion.still({}, {}, {})",
                json!(id),
                json!(src),
                json!(still)
            ))?;
        }
        Ok(())
    }

    /// The pixels of a frame, or none when the browser has lost its graphics.
    fn frame(
        &mut self,
        number: u32,
        fps: u32,
        size: (u32, u32),
    ) -> Result<Option<Vec<u8>>, RenderError> {
        let time = f64::from(number) / f64::from(fps);
        self.stills(time)?;
        let shown = self.tab.run(format!("__motion.seek({})", json!(time)))?;
        let list = |name: &str| serde_json::from_value(shown[name].clone()).unwrap_or_default();
        let unused: Vec<String> = list("unused");
        // Nothing has been drawn before the first frame, so there is nothing to compare it with.
        match self.drawn {
            true => self.notes.unused.retain(|id| unused.contains(id)),
            false => self.notes.unused = unused,
        }
        self.drawn = true;
        for more in list("missing") {
            // One that a browser before this one said stays.
            if !self.notes.missing.contains(&more) {
                self.notes.missing.push(more);
            }
        }
        let png = self.tab.shot(json!({ "optimizeForSpeed": true }))?;
        if shown["graphics"] == true && self.tab.run("__motion.lost()".into())? == true {
            return Ok(None);
        }
        fit(Pixmap::decode_png(&png).map_err(broken)?, size).map(render::plain).map(Some)
    }
}

/// A picture of exactly this size. The browser rounds the sides of a frame in its own way, so there
/// can be a row or a column too many or too few, which then repeats the last.
fn fit(picture: Pixmap, (width, height): (u32, u32)) -> Result<Pixmap, RenderError> {
    if (picture.width(), picture.height()) == (width, height) {
        return Ok(picture);
    }
    let near = |a: u32, b: u32| a.abs_diff(b) <= 2;
    let fitted = Pixmap::new(width, height)
        .filter(|_| near(picture.width(), width) && near(picture.height(), height));
    let mut fitted = fitted.ok_or_else(|| {
        broken(format!("the browser drew {} by {}", picture.width(), picture.height()))
    })?;
    for (at, pixel) in fitted.pixels_mut().iter_mut().enumerate() {
        let (x, y) = (at as u32 % width, at as u32 / width);
        let from = picture.pixel(x.min(picture.width() - 1), y.min(picture.height() - 1));
        *pixel = from.unwrap_or(*pixel);
    }
    Ok(fitted)
}

fn broken(error: impl std::fmt::Display) -> RenderError {
    RenderError::Renderer(error.to_string())
}
