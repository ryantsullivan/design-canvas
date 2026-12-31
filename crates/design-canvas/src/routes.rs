//! What the canvas page asks over HTTP, under `/api/design` and behind the engine's token, Host
//! and Origin checks. `docs/ARCHITECTURE.md` lists the routes.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use canvas_engine::axum::body::Bytes;
use canvas_engine::axum::extract::{DefaultBodyLimit, Query, State};
use canvas_engine::axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use canvas_engine::axum::response::{IntoResponse, Response};
use canvas_engine::axum::routing::{get, post};
use canvas_engine::axum::{Json, Router};
use canvas_engine::yrs::Transact;
use canvas_engine::{Engine, ToolError};
use canvas_tsx::{Edit, SomeWords};
use design_check::Drawn;
use design_model::{Artboard, Rect, Side, is_plain_id};
use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::boards::BoardHistory;
use crate::bring::MAX_FILE;
use crate::check::{Look, Report};
use crate::claudes::{Counts, Step, THINGS};
use crate::code;
use crate::covers::FRESH;
use crate::explorations::{self, Past};
use crate::export::{self, film};
use crate::files::Deleted;
use crate::history::History;
use crate::kit::{Kits, media_type};
use crate::kit_page::{Change, Unchanged};
use crate::live;
use crate::module::{DesignModule, design_path, holds_design};
use crate::picture::{self, Offers, PageEdit};
use crate::pieces;
use crate::returned;
use crate::specimen;
use crate::store::shown_file;

/// The policy of an artboard's frame. It runs an artboard's code, so it gets an origin of its own
/// and can load nothing: the page hands it the code, the kit and the pictures.
const FRAME_CSP: &str = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

/// The policy of an asset, for when one that can hold a script (an SVG) is opened by itself.
const ASSET_CSP: &str = "sandbox; default-src 'none'; style-src 'unsafe-inline'";

#[derive(Clone)]
struct Served {
    engine: Arc<Engine>,
    module: DesignModule,
}

/// How much a page may send to be checked: the code of every artboard and all that is written on them.
const MEASURED: usize = 64 << 20;

pub fn router(module: DesignModule, engine: Arc<Engine>) -> Router {
    Router::new()
        .route("/frame", get(frame))
        .route("/kit", get(kit))
        .route("/kit/look", get(kit_look))
        .route("/kit/about", get(kit_about))
        .route("/kit/tokens", post(kit_tokens))
        .route("/kit/specimen", post(kit_specimen))
        .route("/asset", get(asset_file).post(bring_asset).layer(DefaultBodyLimit::max(MAX_FILE)))
        .route("/reference", post(bring_reference).layer(DefaultBodyLimit::max(MAX_FILE)))
        .route("/repo", get(repo))
        .route("/compile", post(compile))
        .route("/copied", post(copied))
        .route("/edit", post(edit))
        .route("/words", post(last_words))
        .route("/check", post(check).layer(DefaultBodyLimit::max(MEASURED)))
        .route("/explorations", get(saved_directions).post(save_exploration))
        .route("/exploration", get(exploration))
        .route("/make-way", post(make_way))
        .route("/claude", get(claudes_steps).post(claudes_step))
        .route("/history", get(history))
        .route("/version", get(version))
        .route("/version/asset", get(version_asset))
        .route("/board/history", get(board_history))
        .route("/board/picture", get(board_picture))
        .route("/board/bring-back", post(bring_board_back))
        .route("/merge", post(merge))
        .route("/replace", post(replace))
        .route("/export", get(exported).post(export))
        .route(
            "/comments",
            // The file is a text in the body, where every quote takes a sign more.
            post(comments)
                .layer(DefaultBodyLimit::max(2 * returned::MAX_BYTES as usize + (1 << 16))),
        )
        .route("/film", post(film))
        .route("/film/claim", post(claim_film))
        .route("/film/goes-on", post(film_goes_on))
        .route("/film/video", post(filmed).layer(DefaultBodyLimit::max(film::MAX_BYTES)))
        .route("/film/stop", post(stop_film))
        .route("/me", get(me))
        .route("/asked", get(asked))
        .route("/listening", get(listening))
        .route("/files", get(all_files))
        .route("/words", get(all_words))
        .route("/new", post(begin))
        .route("/cover", get(cover))
        .route("/rename", post(rename_file))
        .route("/duplicate", post(duplicate_file))
        .route("/delete", post(delete_file))
        .route("/deleted", get(deleted_files))
        .route("/put-back", post(put_back))
        .route("/standing", get(standing))
        .route("/repair", post(repair))
        .route("/unsaved", get(unsaved))
        .route("/save-over", post(save_over))
        .route("/written", post(written))
        .with_state(Served { engine, module })
}

/// A request that could not be done, as `{ "message": … }`.
struct Failed(StatusCode, Value);

impl Failed {
    fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self(status, json!({ "message": message.into() }))
    }
}

impl From<ToolError> for Failed {
    fn from(e: ToolError) -> Self {
        Self::new(StatusCode::NOT_FOUND, e.0)
    }
}

impl IntoResponse for Failed {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}

/// Run `work` where it may read the disk or take its time.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, Failed> {
    tokio::task::spawn_blocking(work).await.map_err(|_| {
        Failed::new(StatusCode::INTERNAL_SERVER_ERROR, "The engine could not work that out.")
    })
}

/// What the person is called in the project's history, which is how they sign their comments.
async fn me(State(served): State<Served>) -> Result<Json<Value>, Failed> {
    let root = served.module.root.clone();
    let name = blocking(move || {
        let git = crate::git().args(["config", "user.name"]).current_dir(root).output().ok()?;
        let name = String::from_utf8(git.stdout).ok()?.trim().to_string();
        // Where Claude set git up, that says nothing about who is at the page.
        let claude = ["claude", "claude code"].contains(&name.to_lowercase().as_str());
        (!name.is_empty() && !claude).then_some(name)
    });
    Ok(Json(json!({ "name": name.await?.unwrap_or_else(|| "Someone".into()) })))
}

#[derive(Deserialize)]
struct AskedQuery {
    path: String,
    #[serde(default)]
    board: bool,
    thread: String,
}

/// Where what waits on Claude in a thread stands, asked by the page that shows the thread.
async fn asked(
    State(served): State<Served>,
    Query(q): Query<AskedQuery>,
) -> Result<Json<Value>, Failed> {
    let state = served.module.asked(&served.engine, &q.path, q.board, &q.thread)?;
    Ok(Json(json!({ "state": state })))
}

#[derive(Deserialize)]
struct ListeningQuery {
    path: String,
}

/// Whether Claude listens for what a person asks in the page.
async fn listening(State(served): State<Served>, Query(q): Query<ListeningQuery>) -> Json<Value> {
    Json(json!({ "listening": served.module.is_heard(&q.path) }))
}

/// The designs and boards of the project, for the home page.
async fn all_files(State(served): State<Served>) -> Result<Json<Vec<Value>>, Failed> {
    Ok(Json(served.module.all_files(&served.engine).await?))
}

async fn all_words(
    State(served): State<Served>,
) -> Result<Json<BTreeMap<String, Arc<Vec<String>>>>, Failed> {
    Ok(Json(served.module.all_words().await?))
}

#[derive(Deserialize)]
struct NewBody {
    title: String,
    #[serde(default)]
    board: bool,
}

async fn begin(
    State(served): State<Served>,
    Json(body): Json<NewBody>,
) -> Result<Json<Value>, Failed> {
    let made = served.module.begin(&body.title, body.board).await;
    let path = made.map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))?;
    Ok(Json(json!({ "path": path })))
}

#[derive(Deserialize)]
struct CoverQuery {
    path: String,
    #[serde(default)]
    dark: bool,
    /// The last one that was drawn, if there is one, whatever has changed since.
    #[serde(default)]
    last: bool,
}

#[derive(Deserialize)]
struct RenameBody {
    path: String,
    title: String,
}

async fn rename_file(
    State(served): State<Served>,
    Json(body): Json<RenameBody>,
) -> Result<Json<Value>, Failed> {
    served.module.rename_file(&served.engine, &body.path, &body.title).await?;
    Ok(Json(json!({})))
}

#[derive(Deserialize)]
struct PathBody {
    path: String,
}

async fn duplicate_file(
    State(served): State<Served>,
    Json(body): Json<PathBody>,
) -> Result<Json<Value>, Failed> {
    let (path, title) = served.module.duplicate_file(&served.engine, &body.path).await?;
    Ok(Json(json!({ "path": path, "title": title })))
}

async fn delete_file(
    State(served): State<Served>,
    Json(body): Json<PathBody>,
) -> Result<Json<Deleted>, Failed> {
    Ok(Json(served.module.delete_file(&served.engine, &body.path).await?))
}

async fn deleted_files(State(served): State<Served>) -> Result<Json<Vec<Deleted>>, Failed> {
    Ok(Json(served.module.deleted_files().await?))
}

#[derive(Deserialize)]
struct PutBackBody {
    id: String,
}

async fn put_back(
    State(served): State<Served>,
    Json(body): Json<PutBackBody>,
) -> Result<Json<Value>, Failed> {
    let path = served.module.put_back(&served.engine, &body.id).await?;
    Ok(Json(json!({ "path": path })))
}

#[derive(Deserialize)]
struct StandingQuery {
    path: String,
    #[serde(default)]
    board: bool,
}

/// Whether a design or a board can be opened, asked by a page that could not open it.
async fn standing(
    State(served): State<Served>,
    Query(q): Query<StandingQuery>,
) -> Result<Json<Value>, Failed> {
    Ok(Json(served.module.standing(&served.engine, &q.path, q.board).await?))
}

/// Why what is changed on an open design or board is not saved, or null when it is.
async fn unsaved(
    State(served): State<Served>,
    Query(q): Query<StandingQuery>,
) -> Result<Json<Value>, Failed> {
    Ok(Json(served.module.unsaved(&q.path, q.board).await?))
}

/// Write what is changed on an open design or board to its files, and say whether they have it all.
async fn written(
    State(served): State<Served>,
    Json(q): Json<StandingQuery>,
) -> Result<Json<Value>, Failed> {
    let written = served.module.written(&served.engine, &q.path, q.board).await;
    Ok(Json(json!({ "written": written })))
}

/// Save an open design or board over its main file, which cannot be read.
async fn save_over(
    State(served): State<Served>,
    Json(q): Json<StandingQuery>,
) -> Result<Json<Value>, Failed> {
    let kept = served.module.save_over(&served.engine, &q.path, q.board).await;
    kept.map(|kept| Json(json!({ "kept": kept })))
        .map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))
}

async fn repair(
    State(served): State<Served>,
    Json(body): Json<PathBody>,
) -> Result<Json<Value>, Failed> {
    let asked = served.module.ask_to_repair(&served.engine, &body.path).await;
    asked.map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))?;
    Ok(Json(json!({})))
}

/// A small picture of a design or a board. Its address has the version `/files` gives it, so one that
/// changed is asked for again.
async fn cover(
    State(served): State<Served>,
    Query(q): Query<CoverQuery>,
) -> Result<Response, Failed> {
    if q.last {
        let last = served.module.last_cover(&q.path, q.dark).await?;
        // Having none is no error, which the browser would report.
        return Ok(last.map_or_else(
            || StatusCode::NO_CONTENT.into_response(),
            |png| file(png, "image/png", ASSET_CSP),
        ));
    }
    let mut response = file(served.module.cover(&q.path, q.dark).await?, "image/png", ASSET_CSP);
    let fresh = format!("private, max-age={}", FRESH.as_secs());
    let fresh = HeaderValue::from_str(&fresh).expect("letters and a number");
    response.headers_mut().insert(header::CACHE_CONTROL, fresh);
    Ok(response)
}

async fn frame(State(served): State<Served>) -> Result<Response, Failed> {
    let missing = || Failed::new(StatusCode::NOT_FOUND, "This build has no canvas page.");
    let web = served.engine.config.web_dir.clone().ok_or_else(missing)?;
    let html = tokio::fs::read(web.join("frame/frame.html")).await.map_err(|_| missing())?;
    Ok(file(html, "text/html; charset=utf-8", FRAME_CSP))
}

fn file(bytes: Vec<u8>, kind: &'static str, policy: &'static str) -> Response {
    let headers = [
        (header::CONTENT_TYPE, kind),
        (header::CACHE_CONTROL, "no-store"),
        (HeaderName::from_static("x-content-type-options"), "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CONTENT_SECURITY_POLICY, policy),
    ];
    (headers, bytes).into_response()
}

#[derive(Deserialize)]
struct KitQuery {
    design: String,
    /// The version whose kit it is, when that is not the design as it is now.
    version: Option<String>,
}

async fn kit(
    State(served): State<Served>,
    Query(q): Query<KitQuery>,
) -> Result<Json<Value>, Failed> {
    let id = match &q.version {
        Some(version) => {
            let path = served.module.existing(&served.engine, &q.design)?;
            served.module.version(&path, version).await?.manifest.kit
        }
        None => kit_of(&served, &q.design).await?,
    };
    let kits: Arc<Kits> = served.module.kits.clone();
    let kit = blocking(move || {
        // Before the files are read, so a change in between counts as one.
        let look = kits.look(&id);
        let mut kit = kits.bundle(&id)?;
        kit["look"] = json!(look);
        Ok(kit)
    });
    kit.await?.map(Json).map_err(|problem: String| Failed::new(StatusCode::NOT_FOUND, problem))
}

/// The id of the kit that a design names.
async fn kit_of(served: &Served, design: &str) -> Result<String, Failed> {
    let path = design_path(design)?;
    let live = match served.module.open(&served.engine, &path).await {
        Ok(live) => live,
        Err(e) => {
            // Said apart from a design or a kit with a fault in it, since the page helps with each.
            let missing = !holds_design(&served.module.root, &path);
            let body = json!({ "message": e.0, "missing": missing, "broken": !missing });
            return Err(Failed(StatusCode::NOT_FOUND, body));
        }
    };
    Ok(served.module.design(&live)?.manifest.kit)
}

/// Whether the kit is still as the page has it. Every open page asks this all the time.
async fn kit_look(
    State(served): State<Served>,
    Query(q): Query<KitQuery>,
) -> Result<Json<Value>, Failed> {
    let id = kit_of(&served, &q.design).await?;
    let kits = served.module.kits.clone();
    Ok(Json(json!({ "look": blocking(move || kits.look(&id)).await? })))
}

async fn kit_about(
    State(served): State<Served>,
    Query(q): Query<KitQuery>,
) -> Result<Json<Value>, Failed> {
    let live = served.module.open(&served.engine, &design_path(&q.design)?).await?;
    let design = served.module.design(&live)?.manifest;
    let specimen = design.extra.get(specimen::MARK).map(|mark| mark["kit"].clone());
    let (kits, root) = (served.module.kits.clone(), served.module.root.clone());
    let about = blocking(move || kits.about(&root, &design.kit)).await?;
    let mut about = about.map_err(|problem| Failed::new(StatusCode::NOT_FOUND, problem))?;
    about["specimen"] = json!(specimen.is_some_and(|kit| kit == about["id"]));
    Ok(Json(about))
}

#[derive(Deserialize)]
struct TokensBody {
    design: String,
    /// The kit the page shows.
    kit: String,
    changes: Vec<Change>,
}

/// Change tokens in the files of a kit that is made in this project.
async fn kit_tokens(
    State(served): State<Served>,
    Json(body): Json<TokensBody>,
) -> Result<Json<Value>, Failed> {
    let id = kit_of(&served, &body.design).await?;
    let (kits, root) = (served.module.kits.clone(), served.module.root.clone());
    let done = blocking(move || kits.change_tokens(&root, &id, &body.kit, &body.changes)).await?;
    done.map(|were| Json(json!({ "were": were }))).map_err(|Unchanged { why, stale }| {
        Failed(StatusCode::CONFLICT, json!({ "message": why, "stale": stale }))
    })
}

#[derive(Deserialize)]
struct SpecimenBody {
    design: String,
}

/// Make the specimen of the kit a design is drawn with, or make it new when the design is that
/// specimen, and say where it is.
async fn kit_specimen(
    State(served): State<Served>,
    Json(body): Json<SpecimenBody>,
) -> Result<Json<Value>, Failed> {
    let Served { engine, module } = &served;
    let path = design_path(&body.design)?;
    let live = module.open(engine, &path).await?;
    let design = module.design(&live)?.manifest;
    let (kits, id) = (module.kits.clone(), design.kit.clone());
    let drawn = blocking(move || kits.for_design(&id).0).await?;
    let kit = drawn.map_err(|problem| Failed::new(StatusCode::NOT_FOUND, problem))?.kit.id;
    let mut args = json!({ "kit": kit });
    if design.extra.get(specimen::MARK).is_some_and(|mark| mark["kit"] == kit) {
        args["path"] = json!(path);
    }
    let made = module.kit_specimen(engine, &args, true).await;
    let made = made.map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))?;
    Ok(Json(json!({ "path": made["path"] })))
}

#[derive(Deserialize)]
struct AssetQuery {
    /// The folder of a design or a board.
    #[serde(alias = "path")]
    design: String,
    src: String,
}

impl Served {
    /// The plain path of a design or a board that is there.
    fn folder(&self, given: &str) -> Result<String, Failed> {
        let path = design_path(given)?;
        match self.module.is_board(&self.engine, &path) {
            true => Ok(path),
            false => Ok(self.module.existing(&self.engine, given)?),
        }
    }
}

#[derive(Deserialize)]
struct RepoQuery {
    /// What an artboard uses of the app, as its code says in the last line.
    want: String,
}

/// The app's components that an artboard uses, as a module for its frame.
async fn repo(
    State(served): State<Served>,
    Query(q): Query<RepoQuery>,
) -> Result<Response, Failed> {
    let refused = |why: String| Failed::new(StatusCode::UNPROCESSABLE_ENTITY, why);
    let want: app_code::Want = serde_json::from_str(&q.want)
        .map_err(|e| refused(format!("`want` cannot be read: {e}")))?;
    let root = served.module.root.clone();
    let made = blocking(move || app_code::bundle(&root, &want)).await?;
    let bundle = made.map_err(|troubles| {
        let all =
            troubles.into_iter().map(|t| format!("`{}` cannot be drawn. {}", t.import, t.message));
        refused(all.collect::<Vec<_>>().join(" "))
    })?;
    Ok(file(bundle.code.clone().into_bytes(), "text/javascript; charset=utf-8", ASSET_CSP))
}

async fn asset_file(
    State(served): State<Served>,
    Query(q): Query<AssetQuery>,
    asked: HeaderMap,
) -> Result<Response, Failed> {
    let path = served.folder(&q.design)?;
    let root = served.module.root.clone();
    let read = blocking(move || {
        let file = shown_file(&root, &root.join(path), &q.src)?;
        let kind = media_type(Path::new(&q.src)).unwrap_or("application/octet-stream");
        Some((std::fs::read(file).ok()?, kind))
    });
    let missing = || Failed::new(StatusCode::NOT_FOUND, "There is no such file in this design.");
    let (bytes, kind) = read.await?.ok_or_else(missing)?;
    let range = asked.get(header::RANGE).and_then(|range| range.to_str().ok());
    Ok(part_of(bytes, range, kind))
}

/// The part of a file that is asked for, so a film can be played from any place in it.
fn part_of(bytes: Vec<u8>, range: Option<&str>, kind: &'static str) -> Response {
    let all = bytes.len();
    let range = range.and_then(|range| range.strip_prefix("bytes=")?.split_once('-'));
    let asked = range.and_then(|(from, to)| match (from.parse::<usize>(), to.parse::<usize>()) {
        (Ok(from), Ok(to)) if from <= to => Some((from, to.saturating_add(1).min(all))),
        (Ok(from), Err(_)) if to.is_empty() => Some((from, all)),
        (Err(_), Ok(last)) if from.is_empty() && last > 0 => Some((all.saturating_sub(last), all)),
        // One that cannot be read, or that asks for several parts, gets the whole file.
        _ => None,
    });
    let mut response = match asked {
        None => file(bytes, kind, ASSET_CSP),
        Some((from, _)) if from >= all => {
            let headers = [(header::CONTENT_RANGE, format!("bytes */{all}"))];
            (StatusCode::RANGE_NOT_SATISFIABLE, headers).into_response()
        }
        Some((from, to)) => {
            let part = file(bytes[from..to].to_vec(), kind, ASSET_CSP);
            let headers = [(header::CONTENT_RANGE, format!("bytes {from}-{}/{all}", to - 1))];
            (StatusCode::PARTIAL_CONTENT, headers, part).into_response()
        }
    };
    response.headers_mut().insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    response
}

#[derive(Deserialize)]
struct BringQuery {
    /// The folder of a design or a board.
    #[serde(alias = "path")]
    design: String,
    /// The name the file has where it comes from.
    name: String,
}

fn unusable(why: String) -> Failed {
    Failed::new(StatusCode::UNPROCESSABLE_ENTITY, why)
}

/// Put a file into the assets of a design or a board, and say how to show it.
async fn bring_asset(
    State(served): State<Served>,
    Query(q): Query<BringQuery>,
    body: Bytes,
) -> Result<Json<Value>, Failed> {
    let path = served.folder(&q.design)?;
    let one = served.module.bring(&q.name, body.into()).await.map_err(unusable)?;
    served.module.save_asset(&path, one).await.map(Json).map_err(unusable)
}

/// Write the files of a reference, and hand its entry back. As with an edit, the page puts that on the
/// canvas, so it can be undone there.
async fn bring_reference(
    State(served): State<Served>,
    Query(q): Query<BringQuery>,
    body: Bytes,
) -> Result<Json<Value>, Failed> {
    let Served { engine, module } = &served;
    let path = module.existing(engine, &q.design)?;
    let one = module.bring(&q.name, body.into()).await.map_err(unusable)?;
    let kept = module.save_reference(engine, &path, one).await;
    let (reference, known) = kept.map_err(unusable)?;
    Ok(Json(json!({ "reference": reference, "known": known })))
}

#[derive(Deserialize)]
struct CompileBody {
    design: String,
    artboard: String,
    source: String,
    /// The version the code is from, when it is not the design's own as it is now.
    version: Option<String>,
}

#[derive(Deserialize)]
struct CopiedBody {
    design: String,
    board: Artboard,
    source: String,
    tweaks: BTreeMap<String, Value>,
    /// The set of sample data that it showed.
    sample: Option<String>,
    #[serde(default)]
    dark: bool,
    /// Only what is here, in its own pixels.
    part: Option<Rect>,
}

/// The largest artboard that is drawn from what the clipboard says, in pixels.
const LARGEST: f64 = 20_000.0;

/// A picture of an artboard, or of a part of one, as it was when it was copied: what a board shows of it.
async fn copied(
    State(served): State<Served>,
    Json(body): Json<CopiedBody>,
) -> Result<Response, Failed> {
    let Served { engine, module } = &served;
    let path = module.existing(engine, &body.design).map_err(|_| {
        let why =
            "The picture could not be drawn: the design it was copied from is not in this project.";
        Failed::new(StatusCode::NOT_FOUND, why)
    })?;
    let CopiedBody { board, source, tweaks, sample, dark, part, .. } = body;
    check_id(&board.id)?;
    if ![board.width, board.height].iter().all(|side| (1.0..=LARGEST).contains(side)) {
        return Err(Failed::new(StatusCode::BAD_REQUEST, "This artboard is too large to draw."));
    }
    let mut design = module.design(&*module.open(engine, &path).await?)?;
    design.sources.insert(board.id.clone(), source);
    design.manifest.tweaks.insert(board.id.clone(), tweaks);
    // The set that others look at now is not what was copied.
    design.samples.clear();
    design.samples.extend(sample.map(|sample| (board.id.clone(), sample)));
    let png = module.copied(&path, design, &board, dark, part).await;
    let png = png.map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))?;
    Ok(file(png, "image/png", ASSET_CSP))
}

fn check_id(id: &str) -> Result<(), Failed> {
    match is_plain_id(id) {
        true => Ok(()),
        false => {
            Err(Failed::new(StatusCode::BAD_REQUEST, format!("`{id}` is not an artboard id.")))
        }
    }
}

/// Compile the source the page shows, which may be newer than the live design's.
async fn compile(
    State(served): State<Served>,
    Json(body): Json<CompileBody>,
) -> Result<Json<Value>, Failed> {
    let path = served.module.existing(&served.engine, &body.design)?;
    check_id(&body.artboard)?;
    let root = served.module.root.clone();
    let checked = blocking(move || match body.version {
        Some(_) => code::check_apart(&root, &body.artboard, &body.source),
        None => code::check(&root, &root.join(path), &body.artboard, &body.source),
    });
    Ok(Json(checked.await?.answer()))
}

#[derive(Deserialize)]
struct EditBody {
    design: String,
    artboard: String,
    source: String,
    ops: Vec<PageEdit>,
}

/// Make direct edits in the source the page shows, and hand it back. The page puts the result in
/// the live design, so the edit can be undone there.
async fn edit(
    State(served): State<Served>,
    Json(body): Json<EditBody>,
) -> Result<Json<Value>, Failed> {
    let Served { engine, module } = &served;
    let path = module.existing(engine, &body.design)?;
    check_id(&body.artboard)?;
    let kit = match body.ops.iter().any(|op| matches!(op, PageEdit::Put(_))) {
        true => {
            let live = module.open(engine, &path).await?;
            Some(module.design(&live)?.manifest.kit)
        }
        false => None,
    };
    let kits = module.kits.clone();
    let edited = blocking(move || {
        let offers = kit.map(|kit| Offers {
            picture: kits.rules(&kit).0.instead_of("img"),
            pieces: pieces::pieces(&kits.pieces_of(&kit)),
        });
        picture::edit(&body.artboard, &body.source, &body.ops, &offers.unwrap_or_default())
    });
    // What cannot be done is an answer, and not a failure for the browser to report.
    Ok(Json(match edited.await? {
        Ok(edited) => json!(edited),
        Err(mut why) => {
            why["ok"] = json!(false);
            why
        }
    }))
}

#[derive(Deserialize)]
struct WordsBody {
    design: String,
    artboard: String,
    /// The mark of the code the page had, with every word it had written itself.
    mark: String,
    words: Vec<Words>,
}

#[derive(Deserialize)]
struct Words {
    id: String,
    text: String,
    /// Which of its texts, when the element holds more than words.
    run: Option<usize>,
    /// Or one of its lines when some words in it look different: all but what is skipped.
    line: Option<usize>,
    #[serde(default)]
    skip: [usize; 2],
    words: Option<Vec<SomeWords>>,
    /// Or data that code shows there: which piece of code, in which copy of the element, and what it
    /// becomes.
    part: Option<usize>,
    copy: Option<usize>,
    /// The set of sample data that it comes from.
    sample: Option<String>,
    value: Option<Value>,
    /// What the words need to show their lines.
    #[serde(default)]
    style: Map<String, Value>,
    /// Which way they go now, for the element to say. Empty when it says nothing any more.
    dir: Option<String>,
}

/// What tells one version of some code from another: its length and an FNV-1a hash of its UTF-16, as
/// `markOf` in the page works it out.
fn mark_of(source: &str) -> String {
    let (mut length, mut hash) = (0usize, 0x811c_9dc5_u32);
    for unit in source.encode_utf16() {
        length += 1;
        hash = (hash ^ u32::from(unit)).wrapping_mul(0x0100_0193);
    }
    format!("{length}-{hash}")
}

/// How long what a page wrote before it closed may still be on its way.
const ON_ITS_WAY: Duration = Duration::from_secs(2);

/// Write the words that were still being typed when a page closed. The page cannot wait for its edit
/// any more, so the engine makes it, as the person's own change.
async fn last_words(
    State(served): State<Served>,
    Json(body): Json<WordsBody>,
) -> Result<Json<Value>, Failed> {
    let Served { engine, module } = &served;
    let path = module.existing(engine, &body.design)?;
    let WordsBody { artboard, mark, words, .. } = body;
    check_id(&artboard)?;
    let live = module.open(engine, &path).await?;
    let changed =
        || Failed::new(StatusCode::CONFLICT, "The artboard was changed at the same time.");
    let now = || live::source(&live.doc().transact(), &artboard);
    // Two changes that write the same words would leave them there twice.
    let until = Instant::now() + ON_ITS_WAY;
    let source = loop {
        let source = now().ok_or_else(changed)?;
        if mark_of(&source) == mark {
            break source;
        }
        if Instant::now() > until {
            return Err(changed());
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    };
    let mut edits = Vec::new();
    let (mut styles, mut dirs) = (Vec::new(), Vec::new());
    for Words { id, text, run, line, skip, words, part, copy, sample, value, style, dir } in words {
        if let Some(dir) = dir {
            let value = if dir.is_empty() { Value::Null } else { dir.into() };
            dirs.push(PageEdit::Edit(Edit::SetProp { id: id.clone(), name: "dir".into(), value }));
        }
        if !style.is_empty() {
            styles.push(PageEdit::Edit(Edit::SetStyle { id: id.clone(), style }));
        }
        edits.push(PageEdit::Edit(match (value, words) {
            (Some(value), _) if part.is_some() => {
                Edit::SetData { id, prop: None, part, copy, sample, value }
            }
            (_, Some(words)) => Edit::SetWords { id, line: line.unwrap_or(0), skip, words },
            _ => Edit::SetText { id, text, run },
        }));
    }
    let edited = {
        let (artboard, source) = (artboard.clone(), source.clone());
        blocking(move || {
            // A style that comes from code cannot be set, nor can some other settings. The words are kept
            // all the same.
            let plain: Vec<_> = edits.iter().cloned().map(unstyled).collect();
            let all = [&edits[..], &dirs, &styles].concat();
            let with_dirs = [&plain[..], &dirs].concat();
            let make =
                |all: &[PageEdit]| picture::edit(&artboard, &source, all, &Offers::default());
            make(&all).or_else(|_| make(&with_dirs)).or_else(|_| make(&plain))
        })
        .await?
    };
    let edited = edited.map_err(|why| Failed(StatusCode::CONFLICT, why))?;
    let mut txn = live.doc().transact_mut();
    if live::source(&txn, &artboard).as_ref() != Some(&source) {
        return Err(changed());
    }
    live::set_source(&mut txn, &artboard, &edited.source);
    Ok(Json(json!({})))
}

/// The same words without the styles that change on elements that are there.
fn unstyled(edit: PageEdit) -> PageEdit {
    let PageEdit::Edit(Edit::SetWords { id, line, skip, mut words }) = edit else { return edit };
    let around = words.iter_mut().flat_map(|some| &mut some.around);
    around.filter(|one| one.id.is_some()).for_each(|one| {
        one.style.clear();
        one.name = None;
    });
    PageEdit::Edit(Edit::SetWords { id, line, skip, words })
}

#[derive(Deserialize)]
struct CheckBody {
    design: String,
    #[serde(default)]
    measured: Vec<Measured>,
}

/// What the page measured of an artboard it has just drawn, in each theme.
#[derive(Deserialize)]
struct Measured {
    artboard: String,
    look: Look,
    drawn: Vec<Drawn>,
}

/// Hold the live design to its kit, with what the page measured. That is kept for Claude's `check`
/// for as long as the artboard looks the same.
async fn check(
    State(served): State<Served>,
    Json(body): Json<CheckBody>,
) -> Result<Json<Report>, Failed> {
    let Served { engine, module } = &served;
    let path = design_path(&body.design)?;
    let live = module.open(engine, &path).await?;
    if !body.measured.is_empty() {
        let (module, path, design) = (module.clone(), path.clone(), module.design(&live)?);
        blocking(move || {
            let DesignModule { drawings, kits, .. } = &module;
            for Measured { artboard, look, drawn } in body.measured {
                drawings.keep(&path, kits, &design, &artboard, look, drawn);
            }
        })
        .await?;
    }
    Ok(Json(module.check_design(&path, &live, None).await?))
}

#[derive(Deserialize)]
struct HistoryQuery {
    design: String,
    limit: Option<usize>,
}

/// The commits that changed a design, from the project's own git history.
async fn history(
    State(served): State<Served>,
    Query(q): Query<HistoryQuery>,
) -> Result<Json<History>, Failed> {
    let path = design_path(&q.design)?;
    let live = served.module.open(&served.engine, &path).await?;
    Ok(Json(served.module.history(&path, &live, q.limit.unwrap_or(100)).await?))
}

#[derive(Deserialize)]
struct VersionQuery {
    design: String,
    id: String,
}

/// The design as it was in a commit.
async fn version(
    State(served): State<Served>,
    Query(q): Query<VersionQuery>,
) -> Result<Json<Value>, Failed> {
    let path = served.module.existing(&served.engine, &q.design)?;
    Ok(Json(served.module.version_for_page(&path, &q.id).await?))
}

#[derive(Deserialize)]
struct VersionAssetQuery {
    design: String,
    id: String,
    src: String,
}

async fn version_asset(
    State(served): State<Served>,
    Query(q): Query<VersionAssetQuery>,
) -> Result<Response, Failed> {
    let path = served.module.existing(&served.engine, &q.design)?;
    let bytes = served.module.version_asset(&path, &q.id, &q.src).await?;
    let kind = media_type(Path::new(&q.src)).unwrap_or("application/octet-stream");
    Ok(file(bytes, kind, ASSET_CSP))
}

#[derive(Deserialize)]
struct BoardHistoryQuery {
    board: String,
    limit: Option<usize>,
}

/// The commits that changed a board.
async fn board_history(
    State(served): State<Served>,
    Query(q): Query<BoardHistoryQuery>,
) -> Result<Json<BoardHistory>, Failed> {
    let path = design_path(&q.board)?;
    let live = served.module.board_doc(&served.engine, &path).await?;
    Ok(Json(served.module.board_history(&path, &live, q.limit.unwrap_or(100)).await?))
}

#[derive(Deserialize)]
struct BoardPictureQuery {
    board: String,
    /// The version it is of, or the board as it is now.
    version: Option<String>,
    #[serde(default)]
    dark: bool,
    #[serde(default)]
    large: bool,
}

async fn board_picture(
    State(served): State<Served>,
    Query(q): Query<BoardPictureQuery>,
) -> Result<Response, Failed> {
    let path = design_path(&q.board)?;
    let live = served.module.board_doc(&served.engine, &path).await?;
    let version = q.version.as_deref();
    let png = served.module.board_version_picture(&path, &live, version, q.dark, q.large).await?;
    Ok(png.map_or_else(
        || StatusCode::NO_CONTENT.into_response(),
        |png| file(png, "image/png", ASSET_CSP),
    ))
}

#[derive(Deserialize)]
struct BoardVersionBody {
    board: String,
    version: String,
}

/// What was on a board in a commit, for the page to put back.
async fn bring_board_back(
    State(served): State<Served>,
    Json(q): Json<BoardVersionBody>,
) -> Result<Json<Value>, Failed> {
    let path = design_path(&q.board)?;
    served.module.board_doc(&served.engine, &path).await?;
    Ok(Json(served.module.bring_board_back(&path, &q.version).await?))
}

#[derive(Deserialize)]
struct MergeBody {
    design: String,
    suggestion: String,
    /// The artboard the page shows, when it is there.
    now: Option<Side>,
    /// Settle only this change of it, counted from 0, and accept it or not.
    change: Option<usize>,
    #[serde(default)]
    accept: bool,
}

/// Work out what accepting a suggestion makes of the artboard. As with an edit, the page puts the
/// result in the live design and takes the suggestion away, in one step that can be undone.
async fn merge(
    State(served): State<Served>,
    Json(body): Json<MergeBody>,
) -> Result<Json<Value>, Failed> {
    let live = served.module.open(&served.engine, &design_path(&body.design)?).await?;
    let module = served.module.clone();
    let merged = blocking(move || {
        let one = body.change.map(|at| (at, body.accept));
        module.accepted(&live, &body.suggestion, body.now, one)
    })
    .await??;
    let missing = || Failed::new(StatusCode::NOT_FOUND, "That suggestion is not open any more.");
    let result = merged.ok_or_else(missing)?;
    // The page asks this all the time, and a suggestion that no longer fits is no fault of its request.
    Ok(Json(result.unwrap_or_else(|why| json!({ "ok": false, "message": why }))))
}

#[derive(Deserialize)]
struct ReplaceBody {
    design: String,
    artboard: String,
    /// The code the page shows, and the code to take its place.
    before: String,
    source: String,
}

/// Fit code from somewhere else, such as a variant, to an artboard: the elements that its comments
/// and flows point at keep their ids. The page puts the result in the live design.
async fn replace(
    State(served): State<Served>,
    Json(body): Json<ReplaceBody>,
) -> Result<Json<Value>, Failed> {
    let live = served.module.open(&served.engine, &design_path(&body.design)?).await?;
    check_id(&body.artboard)?;
    let module = served.module.clone();
    blocking(move || {
        let ReplaceBody { artboard, before, source, .. } = &body;
        let design = module.design(&live)?;
        let (source, (_, gone)) = module.would_keep_ids(&live, &design, artboard, before, source);
        let ids = code::follow(artboard, before, &source);
        Ok(Json(json!({ "source": source, "ids": ids, "gone": gone })))
    })
    .await?
}

/// The saved directions of a design, and the design this one was saved from, if it is one itself.
async fn saved_directions(
    State(served): State<Served>,
    Query(q): Query<KitQuery>,
) -> Result<Json<Value>, Failed> {
    let path = served.module.existing(&served.engine, &q.design)?;
    let root = served.module.root.clone();
    let found = blocking(
        move || json!({ "saved": explorations::list(&root, &path), "of": explorations::parent_of(&root, &path) }),
    );
    Ok(Json(found.await?))
}

#[derive(Deserialize)]
struct SaveBody {
    design: String,
    name: String,
}

/// Save the live design as an exploration. The page asks once the engine has all its changes.
async fn save_exploration(
    State(served): State<Served>,
    Json(body): Json<SaveBody>,
) -> Result<Json<Value>, Failed> {
    let path = design_path(&body.design)?;
    let live = served.module.open(&served.engine, &path).await?;
    let saved = served.module.save_exploration(&path, &live, &body.name).await;
    saved.map(Json).map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))
}

#[derive(Deserialize)]
struct ExplorationQuery {
    design: String,
    id: String,
}

async fn exploration(
    State(served): State<Served>,
    Query(q): Query<ExplorationQuery>,
) -> Result<Json<Value>, Failed> {
    let path = served.module.existing(&served.engine, &q.design)?;
    Ok(Json(served.module.exploration_for_page(&served.engine, &path, &q.id).await?))
}

/// What the `export` tool takes, with the design or the board as `design`.
async fn export(
    State(served): State<Served>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, Failed> {
    let path = design_path(body["design"].as_str().unwrap_or_default())?;
    let Served { engine, module } = &served;
    let made = if module.is_board(engine, &path) {
        let live = module.board_doc(engine, &path).await?;
        // The person chooses among all that can become of a board in one place.
        match body["format"].as_str() {
            Some("doc" | "deck" | "design") => {
                module.convert_board(engine, &path, &live, &body).await
            }
            _ => module.export_board(&path, &live, &body).await,
        }
    } else {
        let live = module.open(engine, &path).await?;
        module.export(engine, &path, &live, &body).await
    };
    made.map(Json).map_err(refused)
}

/// Why nothing is exported.
fn refused(e: ToolError) -> Failed {
    // The words are for Claude at the end, and the person who reads this here can say it may go.
    let secret = e.0.strip_suffix(export::ASK);
    let message = secret.unwrap_or(&e.0);
    Failed(StatusCode::CONFLICT, json!({ "message": message, "secret": secret.is_some() }))
}

/// Begin a recording that the page makes itself.
async fn film(
    State(served): State<Served>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, Failed> {
    let path = design_path(body["design"].as_str().unwrap_or_default())?;
    let live = served.module.open(&served.engine, &path).await?;
    let begun = served.module.begin_film(&served.engine, &path, &live, &body).await;
    begun.map(Json).map_err(refused)
}

#[derive(Deserialize)]
struct FilmBody {
    design: String,
    id: String,
    /// Why the page gives up.
    #[serde(default)]
    why: String,
}

/// Take on a recording that Claude asked for.
async fn claim_film(
    State(served): State<Served>,
    Json(body): Json<FilmBody>,
) -> Result<Json<Value>, Failed> {
    let claimed = served.module.films.claim(&design_path(&body.design)?, &body.id);
    let taken = || Failed::new(StatusCode::CONFLICT, "Another page records this.");
    claimed.map(Json).ok_or_else(taken)
}

/// The page is still recording. `410` says that nobody waits for it any more.
async fn film_goes_on(
    State(served): State<Served>,
    Json(body): Json<FilmBody>,
) -> Result<StatusCode, Failed> {
    let goes = served.module.films.goes_on(&design_path(&body.design)?, &body.id);
    Ok(if goes { StatusCode::NO_CONTENT } else { StatusCode::GONE })
}

async fn stop_film(
    State(served): State<Served>,
    Json(body): Json<FilmBody>,
) -> Result<StatusCode, Failed> {
    served.module.films.stop(&design_path(&body.design)?, &body.id, &body.why);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct FilmedQuery {
    design: String,
    id: String,
    /// What the person should know about this video, as a JSON array.
    remarks: String,
}

/// The next video of a recording.
async fn filmed(
    State(served): State<Served>,
    Query(q): Query<FilmedQuery>,
    video: Bytes,
) -> Result<Json<Value>, Failed> {
    let path = design_path(&q.design)?;
    let remarks = serde_json::from_str(&q.remarks).unwrap_or_default();
    let live = served.module.open(&served.engine, &path).await?;
    let Served { engine, module } = &served;
    let taken = module.filmed(engine, &path, &live, &q.id, video.into(), remarks).await;
    taken.map(Json).map_err(refused)
}

#[derive(Deserialize)]
struct ExportedQuery {
    design: String,
    /// The names of the files as a JSON array.
    files: String,
}

/// Exported files to download, as one `.zip` when there are several.
async fn exported(
    State(served): State<Served>,
    Query(q): Query<ExportedQuery>,
) -> Result<Response, Failed> {
    let path = served.folder(&q.design)?;
    let module = served.module.clone();
    let title = if module.is_board(&served.engine, &path) {
        module.board(&*module.board_doc(&served.engine, &path).await?)?.board.head.title
    } else {
        module.design(&*module.open(&served.engine, &path).await?)?.manifest.title
    };
    let made = blocking(move || {
        let names: Vec<String> = serde_json::from_str(&q.files).ok()?;
        export::read(&module.state_dir, &path, &title, &names)
    });
    let missing = || Failed::new(StatusCode::NOT_FOUND, "There is no such export any more.");
    let (name, bytes) = made.await?.ok_or_else(missing)?;
    let mut response = file(bytes, "application/octet-stream", ASSET_CSP);
    let quoted = canvas_engine::encode_query(&name);
    let how = format!("attachment; filename*=UTF-8''{quoted}");
    let how = how.parse().map_err(|_| missing())?;
    response.headers_mut().insert(header::CONTENT_DISPOSITION, how);
    Ok(response)
}

#[derive(Deserialize)]
struct CommentsBody {
    design: String,
    /// What is in the file the reviewer saved.
    saved: String,
}

/// Comments that come back from a copy for review.
async fn comments(
    State(served): State<Served>,
    Json(body): Json<CommentsBody>,
) -> Result<Json<Value>, Failed> {
    let path = design_path(&body.design)?;
    let live = served.module.open(&served.engine, &path).await?;
    let brought = served.module.import(&live, body.saved.as_bytes(), "The file");
    brought.map(Json).map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))
}

#[derive(Deserialize)]
struct WayBody {
    design: String,
    exploration: Option<String>,
    /// In place of an exploration.
    version: Option<String>,
    /// The artboards that come back, or none for all of the exploration.
    artboards: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct StepBody {
    /// The live document: `design:<path>` or `board:<path>`.
    doc: String,
    /// Make it again, in place of taking it back.
    #[serde(default)]
    again: bool,
}

#[derive(Deserialize)]
struct StepsQuery {
    doc: String,
}

/// Whether there is a request of Claude's to take back, and one to make again.
async fn claudes_steps(
    State(served): State<Served>,
    Query(query): Query<StepsQuery>,
) -> Result<Json<Value>, Failed> {
    let gone = || Failed::new(StatusCode::NOT_FOUND, "That is not open.");
    let live = served.engine.docs.get(&query.doc).ok_or_else(gone)?;
    let (undo, redo) = blocking(move || served.module.claudes.steps(&live)).await?;
    let ago = undo.map(|ago| u64::try_from(ago.as_millis()).unwrap_or(u64::MAX));
    Ok(Json(json!({ "undo": undo.is_some(), "redo": redo, "ago": ago })))
}

/// Take back what Claude changed directly for its last request, or make it again.
async fn claudes_step(
    State(served): State<Served>,
    Json(body): Json<StepBody>,
) -> Result<Json<Value>, Failed> {
    let gone = || Failed::new(StatusCode::NOT_FOUND, "That is not open.");
    let live = served.engine.docs.get(&body.doc).ok_or_else(gone)?;
    let step = blocking(move || served.module.claudes.step(&live, body.again)).await?;
    let of = |counts: Counts| {
        THINGS.iter().zip(counts).map(|((name, _), n)| (*name, n)).collect::<BTreeMap<_, _>>()
    };
    Ok(Json(match step {
        Step::Done { went, came, kept, back } => json!({
            "done": true, "spent": false, "went": of(went), "came": of(came), "kept": kept, "back": back
        }),
        Step::Kept => json!({ "done": false, "spent": false, "kept": 1 }),
        other => json!({ "done": false, "spent": other == Step::Spent, "kept": 0 }),
    }))
}

/// What has to be on disk before the page brings artboards back in the live design: the files they
/// use, and before all of them come back, a copy of the design as it is.
async fn make_way(
    State(served): State<Served>,
    Json(body): Json<WayBody>,
) -> Result<Json<Value>, Failed> {
    let WayBody { design, exploration, version, artboards } = body;
    let from = Past::of(exploration.as_deref(), version.as_deref(), artboards.is_some())?;
    let path = design_path(&design)?;
    let live = served.module.open(&served.engine, &path).await?;
    let ready = served.module.make_way(&served.engine, &path, &live, from, artboards).await;
    ready.map(Json).map_err(|e| Failed::new(StatusCode::CONFLICT, e.0))
}
