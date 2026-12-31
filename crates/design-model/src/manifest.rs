use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Map, Value};

/// The newest `canvas.json` version this code reads and writes.
pub const VERSION: u32 = 1;

/// The kit of a design that names none.
pub const DEFAULT_KIT: &str = "starter";

/// The smallest and largest side of an artboard, in CSS pixels.
pub const SIDE: std::ops::RangeInclusive<f64> = 1.0..=20_000.0;

/// How short and how long an animation can be, in seconds.
pub const RUNS: std::ops::RangeInclusive<f64> = 0.1..=120.0;

/// Fields this version does not know, kept in their order.
pub type Extra = Map<String, Value>;

/// `canvas.json`: what is on the canvas and where. The artboards' own code is in their TSX files.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: u32,
    pub title: String,
    /// The id of the kit the design is drawn with.
    #[serde(default = "default_kit")]
    pub kit: String,
    /// How Claude's edits land.
    #[serde(default)]
    pub mode: EditMode,
    /// In canvas order: the order of Tab, of the layers panel and of an export.
    pub artboards: Vec<Artboard>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub flows: Vec<Flow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<Note>,
    /// What the design is drawn from: sketches, screenshots and documents.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub references: Vec<Reference>,
    /// The tweak values that were chosen, by artboard id and then by tweak name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub tweaks: BTreeMap<String, BTreeMap<String, Value>>,
    #[serde(flatten)]
    pub extra: Extra,
}

pub(crate) fn default_kit() -> String {
    DEFAULT_KIT.into()
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EditMode {
    /// Direct edits on new artboards; suggestions once an artboard has content.
    #[default]
    Auto,
    /// Every Claude edit is a suggestion.
    Suggest,
    /// Every Claude edit is direct.
    Direct,
    /// A mode from a newer version, kept as it is. Claude suggests, which changes nothing by itself.
    #[serde(untagged)]
    Other(String),
}

/// One artboard. Its code is `artboards/<id>.tsx`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artboard {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub kind: ArtboardKind,
    /// The top left corner on the canvas, in CSS pixels. It may be negative.
    #[serde(serialize_with = "short")]
    pub x: f64,
    #[serde(serialize_with = "short")]
    pub y: f64,
    #[serde(serialize_with = "short")]
    pub width: f64,
    #[serde(serialize_with = "short")]
    pub height: f64,
    /// For a state or a variant: the artboard it belongs to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub of: Option<String>,
    /// For a state: which one, such as `empty`, `loading`, `error` or `overflow`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    /// For a variant that was mixed from others: their ids. Some may have gone since.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mixes: Vec<String>,
    /// `wireframe` draws the kit's components in their plain grey form.
    #[serde(default, skip_serializing_if = "Fidelity::is_full")]
    pub fidelity: Fidelity,
    /// The references it was drawn from.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cites: Vec<Cite>,
    /// For an animation: how it runs in a video.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub animation: Option<Animation>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// What makes an artboard an animation.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Animation {
    /// How long a video of it is.
    #[serde(serialize_with = "short")]
    pub seconds: f64,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Fidelity {
    #[default]
    Full,
    Wireframe,
    #[serde(untagged)]
    Other(String),
}

impl Fidelity {
    fn is_full(&self) -> bool {
        *self == Self::Full
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ArtboardKind {
    /// Product UI at a device size.
    #[default]
    Screen,
    /// A screen in another state, such as empty or loading.
    State,
    /// Another direction for an artboard.
    Variant,
    /// A fixed-size visual, such as a poster or a social tile.
    Visual,
    /// A kind from a newer version, kept as it is and shown as a screen.
    #[serde(untagged)]
    Other(String),
}

/// A link from an artboard, or an element on it, to another artboard.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Flow {
    pub id: String,
    pub from: FlowFrom,
    /// The artboard it leads to.
    pub to: String,
    #[serde(default)]
    pub trigger: Trigger,
    /// For the `delay` trigger: how long to wait, in milliseconds.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub delay: Option<f64>,
    #[serde(default)]
    pub transition: Transition,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowFrom {
    pub artboard: String,
    /// The element's `data-dc-id`. Without one, the whole artboard is the hotspot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trigger {
    #[default]
    Click,
    Hover,
    Delay,
    #[serde(untagged)]
    Other(String),
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Transition {
    #[default]
    Instant,
    Slide,
    Fade,
    Push,
    #[serde(untagged)]
    Other(String),
}

/// A sticky note on the canvas, outside the artboards.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    #[serde(serialize_with = "short")]
    pub x: f64,
    #[serde(serialize_with = "short")]
    pub y: f64,
    #[serde(serialize_with = "short")]
    pub width: f64,
    #[serde(serialize_with = "short")]
    pub height: f64,
    pub text: String,
    #[serde(flatten)]
    pub extra: Extra,
}

/// Something the design is drawn from, shown as a card on the canvas. Its files are in
/// `references/<id>/`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reference {
    pub id: String,
    /// What it is called: the name the file came with.
    pub name: String,
    #[serde(default)]
    pub kind: ReferenceKind,
    /// The file, from the design's folder: `references/<id>/original.<ending>`.
    pub file: String,
    /// How many pages, slides or sheets it has.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parts: Option<u32>,
    #[serde(serialize_with = "short")]
    pub x: f64,
    #[serde(serialize_with = "short")]
    pub y: f64,
    #[serde(serialize_with = "short")]
    pub width: f64,
    #[serde(serialize_with = "short")]
    pub height: f64,
    #[serde(flatten)]
    pub extra: Extra,
}

impl Reference {
    pub const FOLDER: &str = "references";

    /// The folder of the reference `id`, from the design's.
    pub fn folder(id: &str) -> String {
        format!("{}/{id}", Self::FOLDER)
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReferenceKind {
    /// A sketch, a screenshot or a photo.
    #[default]
    Picture,
    Pdf,
    /// A Word file.
    Document,
    Slides,
    Sheet,
    Text,
    #[serde(untagged)]
    Other(String),
}

/// Where something in an artboard comes from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cite {
    /// The reference's id.
    pub reference: String,
    /// Where in it, such as `Slide 3`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// What was taken from it, in a few words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// A place or size: rounded to a hundredth of a pixel, and without a decimal point when it is whole.
pub(crate) fn short<S: Serializer>(n: &f64, s: S) -> Result<S::Ok, S::Error> {
    let rounded = (n * 100.0).round() / 100.0;
    // A number too large to round is written as it is, never as `null`.
    whole(if rounded.is_finite() { &rounded } else { n }, s)
}

/// A number without a decimal point when it is whole.
fn whole<S: Serializer>(n: &f64, s: S) -> Result<S::Ok, S::Error> {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        s.serialize_i64(*n as i64)
    } else {
        s.serialize_f64(*n)
    }
}

pub(crate) fn short_some<S: Serializer>(n: &Option<f64>, s: S) -> Result<S::Ok, S::Error> {
    match n {
        Some(n) => short(n, s),
        None => s.serialize_none(),
    }
}

pub(crate) fn whole_some<S: Serializer>(n: &Option<f64>, s: S) -> Result<S::Ok, S::Error> {
    match n {
        Some(n) => whole(n, s),
        None => s.serialize_none(),
    }
}

/// Why a file could not be read. Each reads on from the file's name.
#[derive(Debug, thiserror::Error)]
pub enum ReadError {
    #[error("is not valid: {0}")]
    Invalid(String),
    #[error(
        "has version {found}, and this design-canvas reads up to {known}. Update the plugin to open it."
    )]
    Newer { found: u64, known: u32 },
    #[error("cannot be used: {0}")]
    Broken(String),
}

pub(crate) fn to_file(value: &impl Serialize) -> Vec<u8> {
    let mut bytes = serde_json::to_vec_pretty(value).expect("a design file is always JSON");
    bytes.push(b'\n');
    bytes
}

/// Read a JSON file that has a `version`, up to the one this code knows.
pub(crate) fn read_versioned<T: serde::de::DeserializeOwned>(
    bytes: &[u8],
    known: u32,
) -> Result<T, ReadError> {
    let value: Value = serde_json::from_slice(bytes).map_err(invalid)?;
    // Before the rest, since a newer version may have another shape.
    match value.get("version").and_then(Value::as_u64) {
        Some(found) if found > u64::from(known) => Err(ReadError::Newer { found, known }),
        _ => serde_json::from_value(value).map_err(invalid),
    }
}

fn invalid(e: serde_json::Error) -> ReadError {
    ReadError::Invalid(e.to_string())
}

impl Manifest {
    pub fn new(title: &str) -> Self {
        Self {
            version: VERSION,
            title: title.into(),
            kit: default_kit(),
            mode: EditMode::default(),
            artboards: Vec::new(),
            flows: Vec::new(),
            notes: Vec::new(),
            references: Vec::new(),
            tweaks: BTreeMap::new(),
            extra: Extra::new(),
        }
    }

    /// Read `canvas.json`.
    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        let manifest: Self = read_versioned(bytes, VERSION)?;
        manifest.check_ids()?;
        Ok(manifest)
    }

    /// `canvas.json` as it is written: two spaces, one field a line, a newline at the end.
    pub fn to_file(&self) -> Vec<u8> {
        to_file(self)
    }

    pub fn artboard(&self, id: &str) -> Option<&Artboard> {
        self.artboards.iter().find(|a| a.id == id)
    }

    /// Whether an artboard is a visual, or a variant or a state of one.
    pub fn is_visual(&self, id: &str) -> bool {
        let mut at = self.artboard(id);
        // One that is of itself, by whatever way, ends there.
        for _ in 0..=self.artboards.len() {
            let Some(board) = at else { return false };
            if board.kind == ArtboardKind::Visual {
                return true;
            }
            at = board.of.as_deref().and_then(|of| self.artboard(of));
        }
        false
    }

    pub fn reference(&self, id: &str) -> Option<&Reference> {
        self.references.iter().find(|r| r.id == id)
    }

    /// The variants of an artboard, in the order they are numbered.
    pub(crate) fn variants_of<'a>(
        &'a self,
        of: &'a str,
    ) -> impl DoubleEndedIterator<Item = &'a Artboard> {
        let is_one =
            move |a: &&Artboard| a.kind == ArtboardKind::Variant && a.of.as_deref() == Some(of);
        self.artboards.iter().filter(is_one)
    }

    /// The number people call a variant by, from 1. None for any other artboard.
    pub fn variant_number(&self, id: &str) -> Option<usize> {
        let of = self.artboard(id)?.of.as_deref()?;
        self.variants_of(of).position(|a| a.id == id).map(|at| at + 1)
    }

    /// Ids name files and key the live document, so a repeated or unusable one is refused.
    pub fn check_ids(&self) -> Result<(), ReadError> {
        let lists = [
            ("artboard", self.artboards.iter().map(|a| &a.id).collect::<Vec<_>>()),
            ("flow", self.flows.iter().map(|f| &f.id).collect()),
            ("note", self.notes.iter().map(|n| &n.id).collect()),
            ("reference", self.references.iter().map(|r| &r.id).collect()),
        ];
        for (what, ids) in lists {
            let mut seen = HashSet::new();
            for id in ids {
                if !is_plain_id(id) {
                    return Err(ReadError::Broken(format!(
                        "the {what} id `{id}` must be {ID_RULE}"
                    )));
                }
                if !seen.insert(id) {
                    return Err(ReadError::Broken(format!("two {what}s have the id `{id}`")));
                }
            }
        }
        Ok(())
    }

    /// What is wrong but does not stop the design from opening, as plain sentences.
    pub fn problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        let has = |id: &str| self.artboard(id).is_some();
        let boards = self.artboards.iter().map(|a| ("Artboard", &a.id, a.width, a.height));
        let notes = self.notes.iter().map(|n| ("Note", &n.id, n.width, n.height));
        let references = self.references.iter().map(|r| ("Reference", &r.id, r.width, r.height));
        for (what, id, w, h) in boards.chain(notes).chain(references) {
            if !SIDE.contains(&w) || !SIDE.contains(&h) {
                out.push(format!(
                    "{what} `{id}` is {w} by {h}; each side must be between 1 and 20,000 pixels."
                ));
            }
        }
        for a in &self.artboards {
            if let Some(Animation { seconds, .. }) = &a.animation
                && !RUNS.contains(seconds)
            {
                out.push(format!(
                    "Artboard `{}` runs for {seconds} seconds; an animation runs for 0.1 to 120.",
                    a.id
                ));
            }
            match &a.of {
                Some(of) if *of == a.id => {
                    out.push(format!("Artboard `{}` says it belongs to itself.", a.id));
                }
                Some(of) if !has(of) => {
                    out.push(format!(
                        "Artboard `{}` belongs to `{of}`, which is not on the canvas.",
                        a.id
                    ));
                }
                _ => {}
            }
            for cite in &a.cites {
                if self.reference(&cite.reference).is_none() {
                    out.push(format!(
                        "Artboard `{}` cites `{}`, which is not a reference of this design.",
                        a.id, cite.reference
                    ));
                }
            }
        }
        for f in &self.flows {
            if f.delay.is_some_and(|d| !(0.0..=60_000.0).contains(&d)) {
                out.push(format!("Flow `{}` must wait between 0 and 60,000 milliseconds.", f.id));
            }
            for id in [&f.from.artboard, &f.to] {
                if !has(id) {
                    out.push(format!(
                        "Flow `{}` links artboard `{id}`, which is not on the canvas.",
                        f.id
                    ));
                }
            }
        }
        for id in self.tweaks.keys().filter(|id| !has(id)) {
            out.push(format!("There are tweak values for `{id}`, which is not on the canvas."));
        }
        out
    }
}

/// What an id is, for a sentence that says why one is refused.
pub const ID_RULE: &str =
    "1 to 64 lowercase letters, digits and hyphens, starting with a letter or digit";

/// Whether `id` can name an artboard's file on every system, as [`ID_RULE`] says.
pub fn is_plain_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !id.starts_with('-')
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// What a new id is, for a sentence that says why one is refused.
pub const NEW_ID_RULE: &str = "1 to 64 lowercase letters, digits and hyphens, starting with a letter or digit, and no name that Windows keeps for itself, such as `aux`";

/// Whether something new can get this id. Windows has devices under some names, whatever ending a file
/// has. What has such an id already is still read.
pub fn is_new_id(id: &str) -> bool {
    let port = id.strip_prefix("com").or_else(|| id.strip_prefix("lpt"));
    let is_kept = matches!(id, "con" | "prn" | "aux" | "nul")
        || port.is_some_and(|n| matches!(n.as_bytes(), [b'1'..=b'9']));
    is_plain_id(id) && !is_kept
}

/// The file of an artboard, relative to the design folder.
pub fn artboard_file(id: &str) -> String {
    format!("artboards/{id}.tsx")
}
