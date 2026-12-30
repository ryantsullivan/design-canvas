//! Animations as MP4 files. Only a browser can play an artboard, so an open page of the design records
//! them: the engine decides what is recorded and looks for secrets first, a page takes that on, and
//! hands in one video after another. `docs/ARCHITECTURE.md` has the steps.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use canvas_engine::docs::LiveDoc;
use canvas_engine::{Engine, ToolError};
use design_model::{Artboard, RUNS};
use serde_json::{Value, json};
use tokio::sync::oneshot;

use super::{Made, Making, Ready, called, deliver, file_name, folder_name, pictures, stop_for};
use crate::module::DesignModule;
use crate::presence::{Presence, Work};
use crate::tools::{blocking, err};

/// How long until a page takes on what Claude asked for. One in the background waits a moment.
const CLAIM: Duration = Duration::from_secs(12);
/// How long a page may say nothing. It says that it goes on every three seconds, but a browser slows
/// down the tabs that are not in front.
const SILENT: Duration = Duration::from_secs(90);
/// The most bytes a video has.
pub(crate) const MAX_BYTES: usize = 1 << 30;
/// The pictures in a second a video can have.
const RATES: [u64; 2] = [30, 60];

const CLOSED: &str = "A video is recorded in the open canvas, and this design is not open anywhere. Ask the person to open it with the link from open_design, and export again.";
const GONE: &str = "Nobody waits for this recording any more.";

/// The recordings that are being made, by id.
#[derive(Clone, Default)]
pub(crate) struct Films(Arc<Mutex<(u64, BTreeMap<String, Film>)>>);

struct Film {
    making: Making,
    /// The design's folder in the project.
    path: String,
    args: Value,
    ready: Ready,
    /// The artboards whose videos are still to come, each with the name of its file.
    boards: Vec<(String, String)>,
    /// What the page needs to know.
    asked: Value,
    /// When a page last said something, once one has taken it on.
    heard: Option<Instant>,
    /// Who waits for the end, when Claude asked.
    tells: Option<oneshot::Sender<Result<Value, ToolError>>>,
}

impl Film {
    fn end(mut self, how: Result<Value, ToolError>) {
        if let Some(tells) = self.tells.take() {
            // Claude may have stopped waiting.
            let _ = tells.send(how);
        }
    }
}

impl Films {
    fn add(&self, film: Film) -> String {
        let mut all = self.0.lock().unwrap();
        // One whose page went away is no longer of use to anybody.
        all.1.retain(|_, f| f.tells.is_some() || f.heard.is_none_or(|at| at.elapsed() < SILENT));
        all.0 += 1;
        let id = format!("{:x}-{}", std::process::id(), all.0);
        all.1.insert(id.clone(), film);
        id
    }

    /// Change the recording `id` of the design in `path`, if it is still made.
    fn with<T>(&self, path: &str, id: &str, change: impl FnOnce(&mut Film) -> T) -> Option<T> {
        self.0.lock().unwrap().1.get_mut(id).filter(|f| f.path == path).map(change)
    }

    fn take(&self, path: &str, id: &str) -> Option<Film> {
        let all = &mut self.0.lock().unwrap().1;
        all.get(id).is_some_and(|f| f.path == path).then(|| all.remove(id))?
    }

    /// A page takes on what Claude asked for. The first one gets it.
    pub(crate) fn claim(&self, path: &str, id: &str) -> Option<Value> {
        self.with(path, id, |film| {
            let free = film.heard.is_none();
            film.heard.get_or_insert_with(Instant::now);
            free.then(|| film.asked(id))
        })?
    }

    /// Whether the page should go on.
    pub(crate) fn goes_on(&self, path: &str, id: &str) -> bool {
        let gone = |film: &mut Film| {
            film.heard = Some(Instant::now());
            film.tells.as_ref().is_some_and(oneshot::Sender::is_closed)
        };
        match self.with(path, id, gone) {
            Some(true) => {
                self.take(path, id);
                false
            }
            Some(false) => true,
            None => false,
        }
    }

    pub(crate) fn stop(&self, path: &str, id: &str, why: &str) {
        if let Some(film) = self.take(path, id) {
            film.end(err(why));
        }
    }
}

impl Film {
    fn asked(&self, id: &str) -> Value {
        let mut asked = self.asked.clone();
        asked["id"] = json!(id);
        asked
    }
}

/// Takes a recording away when Claude stops waiting for it.
struct Waits<'a>(&'a Films, &'a str, &'a str);

impl Drop for Waits<'_> {
    fn drop(&mut self) {
        self.0.take(self.1, self.2);
    }
}

/// Takes the word that Claude waits for a recording away, once it is over.
struct Shows<'a>(&'a Presence, &'a Arc<LiveDoc>, &'a str);

impl Drop for Shows<'_> {
    fn drop(&mut self) {
        self.0.filmed(self.1, self.2);
    }
}

/// The artboards to record.
fn animations<'a>(making: &'a Making, args: &Value) -> Result<Vec<&'a Artboard>, ToolError> {
    let runs = |b: &&Artboard| b.animation.as_ref().is_some_and(|a| RUNS.contains(&a.seconds));
    if args["artboards"].is_array() {
        let boards = making.chosen(args)?;
        return match boards.iter().find(|b| !runs(b)) {
            Some(still) => err(format!(
                "`{}` does not say how long it runs. Set its `animation` with update_artboard first.",
                still.id
            )),
            None => Ok(boards),
        };
    }
    let boards: Vec<_> = making.design.manifest.artboards.iter().filter(runs).collect();
    if boards.is_empty() {
        return err(
            "No artboard of this design is an animation yet. Say how long one runs with `animation` in update_artboard.",
        );
    }
    Ok(boards)
}

impl DesignModule {
    /// Get a recording ready for a page to make.
    fn film(
        &self,
        making: Making,
        (path, name): (&str, &str),
        args: &Value,
    ) -> Result<Film, ToolError> {
        let fps = args.get("fps").map_or(Some(30), Value::as_u64);
        let Some(fps) = fps.filter(|fps| RATES.contains(fps)) else {
            return err("`fps` is 30 or 60.");
        };
        let scale = args.get("scale").map(Value::as_u64);
        if scale.is_some_and(|s| s.is_none_or(|s| !(1..=pictures::SHARPEST).contains(&s))) {
            return err(format!("`scale` is a whole number from 1 to {}.", pictures::SHARPEST));
        }
        let boards = animations(&making, args)?;
        let found = making.shown(&boards);
        stop_for("design", &found, args)?;
        let ids: Vec<&String> = boards.iter().map(|b| &b.id).collect();
        let mut asked = json!({ "artboards": ids, "fps": fps });
        asked["theme"] = json!(if making.dark { "dark" } else { "light" });
        if let Some(scale) = scale {
            asked["scale"] = json!(scale);
        }
        if !making.design.samples.is_empty() {
            asked["samples"] = json!(making.design.samples);
        }
        let dark = if making.dark { "-dark" } else { "" };
        let file = |b: &&Artboard| {
            (b.id.clone(), format!("{name}-{}{dark}.mp4", called(&making.design.manifest, b)))
        };
        Ok(Film {
            path: path.to_string(),
            args: args.clone(),
            ready: Ready { whole: "design", found, ..Ready::default() },
            boards: boards.iter().map(file).collect(),
            asked,
            heard: None,
            tells: None,
            making,
        })
    }

    /// Begin a recording for the page that asks.
    pub(crate) async fn begin_film(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let (this, path, args) = (self.clone(), path.to_string(), args.clone());
        let making = self.making(engine, &path, live, &args)?;
        blocking(move || {
            let name = file_name(&making.design.manifest.title, folder_name(&path));
            let mut film = this.film(making, (&path, &name), &args)?;
            film.heard = Some(Instant::now());
            let mut asked = film.asked.clone();
            asked["id"] = json!(this.films.add(film));
            Ok(asked)
        })
        .await?
    }

    /// Look for secrets again in a design as it is now, since a page records what is written at that
    /// moment, and somebody may have written one after the recording began.
    async fn still_shown(
        &self,
        engine: &Engine,
        path: &str,
        live: &LiveDoc,
        id: &str,
    ) -> Result<(), ToolError> {
        let asked = self.films.with(path, id, |f| (f.args.clone(), f.asked["artboards"].clone()));
        let (mut args, ids) = asked.ok_or_else(|| ToolError::new(GONE))?;
        // An artboard they name may be gone by now, and no words depend on them.
        args["samples"] = Value::Null;
        let making = self.making(engine, path, live, &args)?;
        let found = blocking(move || {
            let ids: Vec<_> =
                ids.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            // One that was taken away meanwhile holds nothing any more.
            let boards: Vec<_> =
                ids.iter().filter_map(|id| making.design.manifest.artboard(id)).collect();
            let found = making.shown(&boards);
            stop_for("design", &found, &args).map(|()| found)
        })
        .await??;
        self.films.with(path, id, |film| {
            for found in found {
                if !film.ready.found.contains(&found) {
                    film.ready.found.push(found);
                }
            }
        });
        Ok(())
    }

    /// The next video of a recording. With the last, all are written, and the answer is what an export
    /// gives.
    pub(crate) async fn filmed(
        &self,
        engine: &Engine,
        path: &str,
        live: &LiveDoc,
        id: &str,
        video: Vec<u8>,
        remarks: Vec<String>,
    ) -> Result<Value, ToolError> {
        // Every MP4 begins with the box that says what it is.
        if video.get(4..8) != Some(b"ftyp".as_slice()) {
            self.films.stop(path, id, "The page did not hand in a video.");
            return err("This is not an MP4.");
        }
        if let Err(ToolError(why)) = self.still_shown(engine, path, live, id).await {
            self.films.stop(path, id, &why);
            return err(why);
        }
        let left = self.films.with(path, id, |film| {
            film.heard = Some(Instant::now());
            if film.boards.is_empty() {
                return 0;
            }
            let (_, name) = film.boards.remove(0);
            film.ready.made.push(Made { name, bytes: video });
            film.ready.remarks.extend(remarks);
            film.boards.len()
        });
        if left.ok_or_else(|| ToolError::new(GONE))? > 0 {
            return Ok(json!({}));
        }
        let mut film = self.films.take(path, id).ok_or_else(|| ToolError::new(GONE))?;
        let state_dir = self.state_dir.clone();
        let (film, done) = blocking(move || {
            let ready = std::mem::take(&mut film.ready);
            let done = deliver(&film.making.root, ready, &state_dir, &film.path, &film.args);
            (film, done)
        })
        .await?;
        let answer = match &done {
            Ok(value) => Ok(value.clone()),
            Err(ToolError(why)) => err(why.clone()),
        };
        film.end(done);
        answer
    }

    /// Ask the open pages for videos, and wait for them.
    pub(super) async fn have_filmed(
        &self,
        making: Making,
        live: &Arc<LiveDoc>,
        (path, name): (&str, &str),
        args: &Value,
    ) -> Result<Value, ToolError> {
        if !watched(live) {
            return err(CLOSED);
        }
        let (this, args) = (self.clone(), args.clone());
        let (at, called) = (path.to_string(), name.to_string());
        let mut film = blocking(move || this.film(making, (&at, &called), &args)).await??;
        let (tells, mut told) = oneshot::channel();
        film.tells = Some(tells);
        let id = self.films.add(film);
        let _waits = Waits(&self.films, path, &id);
        self.presence.show(live, &Work::filming(&id));
        // Also when Claude stops waiting for it.
        let _shows = Shows(&self.presence, live, &id);
        let asked = Instant::now();
        loop {
            match tokio::time::timeout(Duration::from_secs(1), &mut told).await {
                Ok(Ok(how)) => return how,
                Ok(Err(_)) => return err("The recording was given up."),
                Err(_) => {}
            }
            match self.films.with(path, &id, |film| film.heard) {
                Some(None) if !watched(live) => return err(CLOSED),
                Some(None) if asked.elapsed() > CLAIM => {
                    return err(
                        "No open canvas took on the recording. Another one may be under way there. Ask the person to bring the canvas to the front, and export again.",
                    );
                }
                Some(Some(at)) if at.elapsed() > SILENT => {
                    return err(
                        "The canvas that recorded the video went away. Ask the person to keep it open, and export again.",
                    );
                }
                _ => {}
            }
        }
    }
}

/// Whether a page shows the design right now.
fn watched(live: &LiveDoc) -> bool {
    live.awareness().iter().any(|(_, state)| {
        let state = state.data.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok());
        state.is_some_and(|state| state["user"]["kind"] == "person")
    })
}
