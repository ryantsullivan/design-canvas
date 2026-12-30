//! Pictures of artboards, drawn with no browser by the shared renderer: for Claude's `look`, and for
//! the other canvases that embed an artboard.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use canvas_engine::docs::LiveDoc;
use canvas_engine::embed::{EmbedRef, EmbedRequest, EmbedView, placeholder, xml_escape};
use canvas_engine::tools::arg_opt_str;
use canvas_engine::{Engine, ToolError, ToolOutput, ToolSpec, doc_key};
use canvas_look::{Artboard as Drawing, LookError, Picture, Renderer};
use design_model::{Artboard, Fidelity, Rect};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::{OnceCell, Semaphore};

use crate::code;
use crate::kit::{Kits, media_type};
use crate::libraries;
use crate::live::Design;
use crate::module::{DesignModule, KIND, design_path};
use crate::raster::Raster;
use crate::store::asset;
use crate::suggest;
use crate::tools::{blocking, err, no_artboard, path_schema};

/// How many pictures are drawn at once. Each takes a process of its own and about 100 MB. One more
/// than the page of all files takes for its own.
const AT_ONCE: usize = 3;

/// How many bytes of pictures are kept, so one that did not change is not drawn again.
const KEPT: usize = 32 << 20;

/// The longest side of a picture for Claude, in pixels. A larger one is only made smaller again.
pub(crate) const LOOK_SIDE: f64 = 1568.0;

/// How long a drawing of the engine's own may take.
pub(crate) const OWN: Duration = Duration::from_secs(90);

/// How long one for a card on the home page may take, where others wait behind it.
pub(crate) const BRIEF: Duration = Duration::from_secs(20);

/// The most artboards in one look.
const LOOK_BOARDS: usize = 4;

/// The look of links that have none, which comes before every other style, as in the page.
pub(crate) const LINKS: &str = include_str!("../../../canvas/frame/links.css");

/// What the page puts under every artboard. The renderer has another name for the element it fills.
pub(crate) fn under() -> String {
    include_str!("../../../canvas/frame/frame.css").replace("#artboard", "#root")
}

/// The most bytes of files that an artboard may name as it runs. The renderer reads each one before it
/// draws, and has a limit to its memory.
const GUESSED: u64 = 8 << 20;

/// The longest side of a picture in another canvas, in pixels.
const EMBED_SIDE: f64 = 4096.0;
/// The longest side of a whole artboard that a part is cut out of, and the most pixels it has.
const CUT_SIDE: f64 = 16_000.0;
const MOST_PIXELS: f32 = 32_000_000.0;

type Kept = VecDeque<([u8; 32], Arc<Picture>)>;

/// A picture, or why there is none.
type Answer = Result<Arc<Picture>, String>;

/// Draws artboards, a few at a time, and keeps the pictures.
pub struct Looks {
    renderer: Renderer,
    turns: Arc<Semaphore>,
    kept: Mutex<Kept>,
    /// The pictures that are being drawn now.
    running: Mutex<HashMap<[u8; 32], Arc<OnceCell<Answer>>>>,
}

impl Default for Looks {
    fn default() -> Self {
        Self::new(Renderer::default())
    }
}

/// How an artboard is drawn.
#[derive(Clone, Copy)]
pub(crate) struct How {
    pub dark: bool,
    /// All of it, also what the frame would scroll to.
    pub whole: bool,
    pub scale: f64,
    /// Also what it is made of.
    pub parts: bool,
    /// Also the same as shapes.
    pub svg: bool,
    pub only: Only,
}

/// What of an artboard is drawn.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Only {
    All,
    /// Everything but its words.
    Wordless,
    /// Its images and icons, on nothing.
    Images,
}

impl Only {
    /// The styles that hide the rest.
    fn css(self) -> &'static str {
        match self {
            Self::All => "",
            Self::Wordless => {
                "*, *::before, *::after { -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important }"
            }
            // `background` in one goes unheard by the renderer when it is important.
            Self::Images => {
                "*, *::before, *::after { -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; background-image: none !important; background-color: transparent !important; border-top-color: transparent !important; border-right-color: transparent !important; border-bottom-color: transparent !important; border-left-color: transparent !important; box-shadow: none !important; outline-color: transparent !important }"
            }
        }
    }
}

/// What a picture is made from, and what there is to say about the kit.
struct Ready {
    drawing: Drawing,
    problem: Option<String>,
}

impl Looks {
    pub fn new(renderer: Renderer) -> Self {
        Self {
            renderer,
            turns: Arc::new(Semaphore::new(AT_ONCE)),
            kept: Default::default(),
            running: Default::default(),
        }
    }

    /// The picture with this key, moved to the end of the line to go.
    fn find(&self, key: &[u8; 32]) -> Option<Arc<Picture>> {
        let mut kept = self.kept.lock().unwrap();
        let at = kept.iter().position(|(k, _)| k == key)?;
        let found = kept.remove(at)?;
        let picture = found.1.clone();
        kept.push_back(found);
        Some(picture)
    }

    fn keep(&self, key: [u8; 32], picture: &Arc<Picture>) {
        let mut kept = self.kept.lock().unwrap();
        kept.push_back((key, picture.clone()));
        let mut bytes: usize = kept.iter().map(|(_, p)| weight(p)).sum();
        while bytes > KEPT && kept.len() > 1 {
            bytes -= kept.pop_front().map_or(0, |(_, p)| weight(&p));
        }
    }

    /// Draw it, or find the picture that is still right. The work goes on when the caller stops waiting,
    /// so whoever asks again gets it.
    async fn draw(self: Arc<Self>, drawing: Drawing, most: f64) -> Result<Arc<Picture>, ToolError> {
        let task = tokio::spawn(async move {
            let (drawing, key) = blocking(move || {
                let key = key(&drawing, most);
                (drawing, key)
            })
            .await?;
            // Everyone who asks for the same picture at the same time waits for the same drawing.
            let cell = self.running.lock().unwrap().entry(key).or_default().clone();
            let answer = cell.get_or_init(|| self.draw_once(drawing, most, key)).await.clone();
            self.running.lock().unwrap().remove(&key);
            answer.map_err(ToolError::new)
        });
        task.await.map_err(|e| ToolError::new(e.to_string()))?
    }

    /// Draw something of the engine's own, such as a board. It runs no design's code, so all that can
    /// take long is how much there is of it, and it gets more time.
    pub(crate) async fn draw_own(
        &self,
        drawing: Drawing,
        timeout: Duration,
    ) -> Result<Picture, ToolError> {
        let turn = self.turns.clone().acquire_owned().await;
        let turn = turn.map_err(|e| ToolError::new(e.to_string()))?;
        let renderer = Renderer { timeout, ..self.renderer.clone() };
        let drawn = blocking(move || {
            // Whoever asked may be gone, but the turn lasts as long as the drawing.
            let _turn = turn;
            renderer.draw(&drawing)
        });
        let drawn = drawn.await?;
        drawn.map_err(|e| ToolError::new(e.to_string()))
    }

    async fn draw_once(&self, drawing: Drawing, most: f64, key: [u8; 32]) -> Answer {
        if let Some(picture) = self.find(&key) {
            return Ok(picture);
        }
        let _turn = self.turns.acquire().await.map_err(|e| e.to_string())?;
        let renderer = self.renderer.clone();
        let picture = blocking(move || fitted(&renderer, drawing, most)).await.map_err(|e| e.0)?;
        let picture = Arc::new(picture.map_err(|e| e.to_string())?);
        self.keep(key, &picture);
        Ok(picture)
    }
}

/// How many bytes a picture takes.
fn weight(picture: &Picture) -> usize {
    picture.png.len() + picture.svg.as_ref().map_or(0, String::len)
}

/// Draw it. Only the renderer knows how long a whole artboard is, so a long one is drawn again, small
/// enough to be `most` pixels long.
fn fitted(renderer: &Renderer, mut drawing: Drawing, most: f64) -> Result<Picture, LookError> {
    let most = most as f32;
    let sharpest = drawing.scale;
    let mut drawn = renderer.draw(&drawing);
    if drawing.whole && matches!(drawn, Err(LookError::Size(_))) {
        drawing.scale /= 8.0;
        drawn = renderer.draw(&drawing);
    }
    let picture = drawn?;
    let long = picture.width.max(picture.height) as f32;
    // A pixel to spare, since the renderer rounds up.
    let area = picture.width as f32 * picture.height as f32;
    let fits = ((most - 1.0) / long).min((MOST_PIXELS / area).sqrt());
    let scale = (drawing.scale * fits).min(sharpest);
    if !drawing.whole || (long <= most && drawing.scale == sharpest) {
        return Ok(picture);
    }
    drawing.scale = scale;
    renderer.draw(&drawing)
}

/// Pixels for each CSS pixel of an artboard.
#[derive(Clone, Copy)]
enum Sharp {
    /// As sharp as Claude can see.
    ForClaude,
    /// Twice as sharp as a frame of this size, in steps, so that a frame that is dragged to another
    /// size mostly keeps its picture.
    InFrame(f64, f64),
}

fn scale(board: &Artboard, sharp: Sharp) -> f64 {
    let long = board.width.max(board.height);
    match sharp {
        Sharp::ForClaude => (LOOK_SIDE / long).min(2.0),
        Sharp::InFrame(w, h) => {
            let fit = 2.0 * (w / board.width).min(h / board.height);
            let step = [0.25, 0.5, 1.0, 2.0, 3.0].into_iter().find(|step| *step >= fit);
            step.unwrap_or(4.0).min(EMBED_SIDE / long)
        }
    }
}

/// Take out what is `missing` in every one of several pictures.
fn shared_missing(said: &mut [Value]) -> Option<Value> {
    let missing = said.first()?.get("missing")?.clone();
    let drawn = || said.iter().filter(|one| one.get("picture").is_some());
    if drawn().count() < 2 || drawn().any(|one| one.get("missing") != Some(&missing)) {
        return None;
    }
    for one in said.iter_mut().filter_map(Value::as_object_mut) {
        one.shift_remove("missing");
    }
    Some(missing)
}

fn is_picture(file: &Path) -> bool {
    media_type(file).is_some_and(|kind| kind.starts_with("image/"))
}

/// The `wanted` files of the design that its code or a tweak names as text, such as `src="assets/team.jpg"`. A name
/// can be put together as the design runs, so a text that stops early stands for all it can begin, the
/// smallest first and as many as fit in `most` bytes.
pub(crate) fn named(
    folder: &Path,
    texts: &[&str],
    wanted: impl Fn(&Path) -> bool,
    most: u64,
) -> Vec<String> {
    // An import is not a text, and it is looked up by its own name.
    let texts: Vec<String> = texts.iter().map(|text| text.replace("../assets/", "")).collect();
    let mut starts = Vec::new();
    for text in &texts {
        for (at, _) in text.match_indices("assets/") {
            let rest = &text[at..];
            let end = rest.find(['\'', '"', '`', '$']).unwrap_or(rest.len());
            starts.push(&rest[..end]);
        }
    }
    let (mut found, mut guessed) = (Vec::new(), Vec::new());
    let mut folders = if starts.is_empty() { vec![] } else { vec!["assets".to_string()] };
    while let Some(at) = folders.pop() {
        for entry in std::fs::read_dir(folder.join(&at)).into_iter().flatten().flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            let path = format!("{at}/{name}");
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                folders.push(path);
            } else if !wanted(Path::new(&path)) {
                continue;
            } else if texts.iter().any(|text| text.contains(&path)) {
                found.push(path);
            } else if starts.iter().any(|start| path.starts_with(start)) {
                guessed.push((entry.metadata().map_or(0, |file| file.len()), path));
            }
        }
    }
    guessed.sort();
    let mut bytes = 0;
    let fits = guessed.into_iter().take_while(|(size, _)| {
        bytes += size;
        bytes <= most
    });
    found.extend(fits.map(|(_, path)| path));
    found
}

/// Everything a picture depends on: what it is made from, and the day, since a design can show it.
fn key(drawing: &Drawing, most: f64) -> [u8; 32] {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    let day = since.unwrap_or_default().as_secs() / 86_400;
    let mut hash = Sha256::new();
    hash.update(day.to_le_bytes());
    hash.update(most.to_le_bytes());
    hash.update(serde_json::to_vec(drawing).unwrap_or_default());
    hash.finalize().into()
}

/// The name of an artboard's own code while it is drawn with other sample data.
const SAMPLED: &str = "@artboard";

/// Code that draws the artboard with a set of its sample data. One that it does not have leaves its own.
fn with_sample(name: &str) -> String {
    format!(
        "import * as artboard from {SAMPLED:?};\nimport {{ jsx }} from \"react/jsx-runtime\";\nconst sets = artboard.samples, name = {};\nconst more = sets && Object.hasOwn(sets, name) ? {{ sample: sets[name] }} : {{}};\nexport default (props) => jsx(artboard.default, {{ ...props, ...more }});\n",
        json!(name)
    )
}

/// Compile an artboard and bring together what it is drawn with. Reads the disk.
fn ready(
    root: &Path,
    folder: &Path,
    kits: &Kits,
    web: Option<&Path>,
    design: &Design,
    board: &Artboard,
    how: How,
) -> Result<Ready, String> {
    let name = &board.name;
    let source = design.sources.get(&board.id).ok_or(format!("`{name}` has no code yet."))?;
    let checked = code::check(root, folder, &board.id, source);
    let compiled = match (checked.compiled, checked.errors.first()) {
        (_, Some(error)) => return Err(format!("`{name}` does not compile. {error}")),
        (None, None) => return Err(format!("`{name}` does not compile.")),
        (Some(compiled), None) => compiled,
    };
    let kit = kits.bundle(&design.manifest.kit)?;
    let app = checked.app;
    let text = |key: &str| kit[key].as_str().unwrap_or_default().to_string();
    let props = json!(design.manifest.tweaks.get(&board.id).cloned().unwrap_or_default());
    let imports = compiled.imports.iter().filter_map(|import| import.from.as_deref());
    let mut modules = libraries::code_for_look(web, imports, app.as_deref())?;
    modules.insert("@kit".into(), text("module"));
    let mut assets = BTreeMap::new();
    let imported = compiled.imports.iter().filter_map(|import| import.from.clone());
    for from in
        imported.chain(named(folder, &[&compiled.code, &props.to_string()], is_picture, GUESSED))
    {
        let src = from.strip_prefix("../").unwrap_or(&from);
        let Some(file) = asset(root, folder, src) else {
            continue;
        };
        // The renderer draws no film and plays no sound, so it only needs to know they are there.
        let bytes = if is_picture(&file) { std::fs::read(&file) } else { Ok(vec![]) };
        let bytes = bytes.map_err(|e| format!("Could not read `{from}`: {e}"))?;
        assets.insert(from, bytes);
    }
    let fidelity = if board.fidelity == Fidelity::Wireframe { "wireframe" } else { "full" };
    let theme = if how.dark { "dark" } else { "light" };
    let attributes = [
        ("data-kit", text("id")),
        ("data-theme", theme.into()),
        ("data-fidelity", fidelity.into()),
    ];
    let mut code = compiled.code;
    if let Some(sample) = design.samples.get(&board.id) {
        // The renderer gives an artboard its props, and what it exports is known only to who imports it.
        modules.insert(SAMPLED.into(), code);
        code = with_sample(sample);
    }
    let drawing = Drawing {
        code,
        props,
        modules,
        // The app's styles come first, as they do in the frame.
        css: [
            LINKS.to_string(),
            app.map(|app| app.css.clone()).unwrap_or_default(),
            text("css"),
            under().to_string(),
            how.only.css().to_string(),
        ]
        .join("\n"),
        assets,
        attributes: attributes.map(|(name, value)| (name.to_string(), value)).into(),
        width: board.width.round() as u32,
        height: board.height.round() as u32,
        whole: how.whole,
        scale: how.scale as f32,
        dark: how.dark,
        parts: how.parts,
        svg: how.svg,
        ..Default::default()
    };
    Ok(Ready { drawing, problem: kit["problem"].as_str().map(String::from) })
}

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "look",
        "See artboards as they are drawn, one picture each, or a board, whole or one section. Look after you write one and before you say it is ready. The renderer is not a browser: `missing` says what a browser would show and the picture may not, and `styles_left_out` which styles that is about.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "artboards": {
                    "type": "array",
                    "items": { "type": "string" },
                    "minItems": 1,
                    "maxItems": LOOK_BOARDS,
                    "description": "The artboards' ids, needed for a design."
                },
                "section": { "type": "string", "description": "For a board: the id of a section, to see it from near. The whole board when missing, where small words of a large board cannot be read." },
                "theme": { "enum": ["light", "dark"], "description": "`light` when missing." },
                "whole": { "type": "boolean", "description": "Also what is below the frame, for a screen that scrolls. A long one is smaller in its picture." },
                "suggested": { "type": "boolean", "description": "The artboards as your open suggestions make them." }
            },
            "required": ["path"]
        }),
    )
    .read_only()]
}

impl DesignModule {
    /// Draw with another program that has the renderer in it, where this one does not.
    pub fn drawn_by(mut self, program: PathBuf) -> Self {
        self.looks = Arc::new(Looks::new(Renderer { program, ..Default::default() }));
        self
    }

    pub(crate) async fn picture(
        &self,
        path: &str,
        design: &Arc<Design>,
        board: &Artboard,
        how: How,
    ) -> Result<(Arc<Picture>, Option<String>), ToolError> {
        self.picture_to(LOOK_SIDE, path, design, board, how).await
    }

    /// The same, where a whole artboard is up to `most` pixels long.
    async fn picture_to(
        &self,
        most: f64,
        path: &str,
        design: &Arc<Design>,
        board: &Artboard,
        how: How,
    ) -> Result<(Arc<Picture>, Option<String>), ToolError> {
        let (root, folder) = (self.root.clone(), self.root.join(path));
        let (kits, web) = (self.kits.clone(), self.web.clone());
        let (design, board) = (design.clone(), board.clone());
        let ready =
            blocking(move || ready(&root, &folder, &kits, web.as_deref(), &design, &board, how))
                .await?;
        let Ready { drawing, problem } = ready.map_err(ToolError::new)?;
        Ok((self.looks.clone().draw(drawing, most).await?, problem))
    }

    /// The PNG of all of an artboard, as `look` shows it.
    pub(crate) async fn shown(
        &self,
        path: &str,
        design: &Arc<Design>,
        board: &Artboard,
        dark: bool,
    ) -> Result<Vec<u8>, ToolError> {
        let how = How {
            dark,
            whole: true,
            scale: scale(board, Sharp::ForClaude),
            parts: false,
            svg: false,
            only: Only::All,
        };
        Ok(self.picture(path, design, board, how).await?.0.png.clone())
    }

    /// The PNG of an artboard that was copied, with the code it had then, or of a `part` of it.
    pub(crate) async fn copied(
        &self,
        path: &str,
        design: Design,
        board: &Artboard,
        dark: bool,
        part: Option<Rect>,
    ) -> Result<Vec<u8>, ToolError> {
        // What is below the edge can only be seen with all of it.
        let below = part.is_some_and(|part| part.y + part.height > board.height + 1.0);
        let scale = scale(board, Sharp::InFrame(board.width, board.height));
        let how = How { dark, whole: below, scale, parts: false, svg: false, only: Only::All };
        let picture = self.picture_to(CUT_SIDE, path, &Arc::new(design), board, how).await?.0;
        let Some(part) = part else { return Ok(picture.png.clone()) };
        let by = f64::from(picture.width) / board.width;
        let cut = blocking(move || {
            let near = |n: f64| (n.max(0.0) * by).round() as usize;
            let all = Raster::read(&picture.png)?;
            let (left, top) = (near(part.x), near(part.y));
            let (right, foot) = (near(part.x + part.width), near(part.y + part.height));
            let cut = all.part(left, top, right - left, foot - top);
            match cut.rgba.is_empty() {
                true => Err("Nothing of it shows on its artboard.".to_string()),
                false => cut.png(),
            }
        });
        cut.await?.map_err(ToolError::new)
    }

    pub(crate) async fn look(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        let ids: Vec<&str> =
            args["artboards"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        if ids.is_empty() || ids.len() > LOOK_BOARDS {
            return err(format!("`artboards` is a list of 1 to {LOOK_BOARDS} artboard ids."));
        }
        let dark = match arg_opt_str(args, "theme") {
            None | Some("light") => false,
            Some("dark") => true,
            Some(_) => return err("`theme` is `light` or `dark`."),
        };
        let given = |key: &str| args.get(key).and_then(Value::as_bool) == Some(true);
        let design = self.design(live)?;
        let (shown, stale) = suggest::with_own(&design);
        let (design, shown) = (Arc::new(design), Arc::new(shown));
        let mut boards = Vec::new();
        for id in ids {
            // One that is only suggested can be seen nowhere else.
            let suggested = given("suggested") || design.manifest.artboard(id).is_none();
            if let Some(why) = stale.get(id).filter(|_| suggested) {
                return err(format!("Your suggestion for `{id}` does not fit it any more. {why}"));
            }
            let from = if suggested { &shown } else { &design };
            let board = from.manifest.artboard(id);
            let board = board.ok_or_else(|| no_artboard(&from.manifest, id))?.clone();
            boards.push((from, board));
        }
        // Side by side, as far as there are turns.
        let mut drawing = Vec::new();
        for (from, board) in boards {
            let how = How {
                dark,
                whole: given("whole"),
                scale: scale(&board, Sharp::ForClaude),
                parts: false,
                svg: false,
                only: Only::All,
            };
            let (this, path, from) = (self.clone(), path.to_string(), from.clone());
            let task = tokio::spawn(async move {
                let drawn = this.picture(&path, &from, &board, how).await;
                (board, drawn)
            });
            drawing.push(task);
        }
        let (mut said, mut pictures) = (Vec::new(), Vec::new());
        for task in drawing {
            let (board, drawn) = task.await.map_err(|e| ToolError::new(e.to_string()))?;
            let mut one = json!({ "artboard": board.id, "name": board.name });
            match drawn {
                Ok((picture, problem)) => {
                    pictures.push(picture.png.clone());
                    one["picture"] = json!(pictures.len());
                    one["size"] = json!([picture.width, picture.height]);
                    for (key, list) in [
                        ("missing", &picture.missing),
                        ("styles_left_out", &picture.styles),
                        ("errors", &picture.errors),
                    ] {
                        if !list.is_empty() {
                            one[key] = json!(list);
                        }
                    }
                    if let Some(problem) = problem {
                        one["kit_problem"] = json!(problem);
                    }
                }
                Err(why) => one["problem"] = json!(why.0),
            }
            said.push(one);
        }
        let mut out = json!({});
        // What the kit has that cannot be drawn is the same for each, so it is said once.
        if let Some(missing) = shared_missing(&mut said) {
            out["missing"] = missing;
        }
        out["artboards"] = json!(said);
        let out = ToolOutput::json(out);
        Ok(pictures.into_iter().fold(out, ToolOutput::with_png))
    }

    /// An artboard in the frame another canvas has for it: all of it, in the middle.
    pub(crate) async fn embedded(
        &self,
        engine: &Arc<Engine>,
        request: &EmbedRequest,
    ) -> Result<EmbedView, ToolError> {
        let (w, h) = (request.width, request.height);
        if !(w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0) {
            return err("The frame needs a width and a height.");
        }
        let path = design_path(&request.src)?;
        let open = self.open(engine, &path).await?;
        let live = vec![doc_key(KIND, &path)];
        // What is wrong now can be right after the next change, so the answer still names the design.
        let (title, svg) = match self.framed(&path, &open, request).await {
            Ok(drawn) => drawn,
            Err(ToolError(why)) => {
                let (kind, src) = (KIND.to_string(), request.src.clone());
                let reference = EmbedRef { kind, src, view: request.view.clone() };
                return Ok(EmbedView { live, ..placeholder(&reference, w, h, &why) });
            }
        };
        Ok(EmbedView { svg, title, live, ..Default::default() })
    }

    /// The name of the artboard a frame is for, and the SVG that fills the frame.
    async fn framed(
        &self,
        path: &str,
        live: &LiveDoc,
        request: &EmbedRequest,
    ) -> Result<(String, String), ToolError> {
        let (w, h) = (request.width, request.height);
        let design = Arc::new(self.design(live)?);
        let board = match &request.view {
            Some(id) => design.manifest.artboard(id),
            None => design.manifest.artboards.first(),
        };
        let Some(board) = board else {
            return err(match &request.view {
                Some(id) => format!("The design has no artboard `{id}` any more."),
                None => "The design has no artboards yet.".to_string(),
            });
        };
        let dark = request.theme.as_deref() == Some("dark");
        let how = How {
            dark,
            whole: false,
            scale: scale(board, Sharp::InFrame(w, h)),
            parts: false,
            svg: false,
            only: Only::All,
        };
        let (picture, _) = self.picture(path, &design, board, how).await?;
        let svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><title>{}</title><image width="{w}" height="{h}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,{}"/></svg>"#,
            xml_escape(&board.name),
            STANDARD.encode(&picture.png),
        );
        Ok((board.name.clone(), svg))
    }
}
