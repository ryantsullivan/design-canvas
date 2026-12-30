//! A whole set of colours from the few that are known. The starter kit's colours are the model: each
//! role keeps its place between the others, and the hue and strength come from the brand. Then every
//! pair that has to be readable is made so, moving only what the brand did not say.

use std::collections::{BTreeMap, BTreeSet};

use canvas_engine::color::{Color, Oklch, contrast};

use super::read::Theme;

/// Where a colour is from.
#[derive(Clone, Debug, PartialEq)]
pub enum Origin {
    /// The person or Claude named it. It is never changed.
    Said,
    /// Found in the files, here. It is only changed when it could not be read otherwise.
    Read(String),
}

#[derive(Clone, Debug)]
pub struct Given {
    pub color: Color,
    pub origin: Origin,
}

pub type Roles = BTreeMap<String, Color>;

/// A pair that must be readable: foreground, background, ratio.
pub type Pair = (String, String, f64);

#[derive(Debug)]
pub struct Palette {
    pub colors: Roles,
    /// Roles whose found colour was too hard to read, with that colour.
    pub moved: Vec<(String, Color)>,
}

/// What text and marks are drawn on. These are never moved to make a pair readable.
const SURFACES: [&str; 6] =
    ["canvas", "surface", "surface-raised", "surface-sunken", "surface-hover", "surface-active"];
const NEUTRALS: [&str; 7] = [
    "border",
    "border-strong",
    "control-border",
    "text",
    "text-muted",
    "text-faint",
    "text-inverse",
];

const WHITE: Color = Color { r: 1.0, g: 1.0, b: 1.0, a: 1.0 };

/// Whether a role is only ever drawn on.
fn is_ground(role: &str) -> bool {
    const OTHERS: [&str; 6] =
        ["selection", "highlight", "comment", "comment-active", "wire-paper", "wire-fill"];
    SURFACES.contains(&role) || OTHERS.contains(&role) || role.ends_with("-soft")
}

/// How far apart two hues are, in degrees.
fn apart(a: f64, b: f64) -> f64 {
    let d = (a - b).rem_euclid(360.0);
    d.min(360.0 - d)
}

/// All roles of one theme. `model` is the starter kit's theme, `shared` roles the kit does not set
/// unless one has to move to stay readable, and `other` the brand's colours in the other theme.
pub fn complete(
    theme: Theme,
    given: &BTreeMap<String, Given>,
    other: Option<&BTreeMap<String, Given>>,
    model: &Roles,
    shared: &Roles,
    pairs: &[Pair],
) -> Palette {
    let dark = theme == Theme::Dark;
    // What is seen through in the files is as it looks on its surface.
    let solid = |c: Color, under: Color| if c.a < 1.0 { c.over(under) } else { c };
    let page = given.get("surface").or(given.get("canvas")).map_or(model["surface"], |g| g.color);
    let page = solid(page, if dark { Color { r: 0.0, g: 0.0, b: 0.0, a: 1.0 } } else { WHITE });
    let said = |role: &str| {
        let given = given.get(role)?;
        let keep = given.origin == Origin::Said || role == "scrim";
        Some(if keep { given.color } else { solid(given.color, page) })
    };
    let mut out = Roles::new();

    // A colour for this theme from the same role in the other one: its hue, at this theme's light.
    let across = |role: &str| {
        let theirs = other?.get(role)?.color.oklch();
        let l = model[role].oklch().l;
        Some(Color::from_oklch(Oklch { l, c: theirs.c * if dark { 0.8 } else { 1.1 }, ..theirs }))
    };
    let accent = said("accent").or_else(|| across("accent")).unwrap_or(model["accent"]);
    let hue = accent.oklch();

    // Greys: the tint of a grey that is known, or a trace of the accent.
    let greys = ["canvas", "border", "text-muted", "surface-sunken", "text", "surface"];
    let known = |from: &BTreeMap<String, Given>| {
        let mut greys = greys.iter().filter_map(|role| from.get(*role)).map(|g| g.color.oklch());
        greys.find(|c| c.c < 0.06 && (0.02..0.995).contains(&c.l))
    };
    let tint = known(given).or_else(|| other.and_then(known));
    let grey = |l: f64, strength: f64| {
        let (c, h) = match tint {
            Some(tint) if tint.c < 0.002 => (0.0, 0.0),
            Some(tint) => (tint.c.min(0.03) * strength.clamp(0.4, 2.0), tint.h),
            None => (hue.c.min(0.008) * strength.clamp(0.4, 2.0), hue.h),
        };
        Color::from_oklch(Oklch { l: l.clamp(0.0, 1.0), c, h })
    };
    let light_of = |role: &str| model[role].oklch().l;
    // The surfaces sit around the one that is known.
    let shift = said("surface")
        .map(|c| c.oklch().l - light_of("surface"))
        .or_else(|| said("canvas").map(|c| c.oklch().l - light_of("canvas")))
        .unwrap_or(0.0);
    for role in SURFACES.iter().chain(&NEUTRALS) {
        let color = said(role).unwrap_or_else(|| {
            let from = model[*role].oklch();
            // White stays white in the light theme: a sheet of paper has no tint.
            if from.l > 0.999 && from.l + shift > 0.97 {
                return WHITE;
            }
            let text = role.starts_with("text");
            grey(if text { from.l } else { from.l + shift }, from.c / 0.012)
        });
        out.insert(role.to_string(), color);
    }

    // The accent is settled first, since so much follows from it.
    let mut moved = Vec::new();
    let mut accent = accent;
    if !matches!(given.get("accent"), Some(Given { origin: Origin::Said, .. })) {
        let on = |(over, under, wanted): &Pair| {
            (over == "accent" && SURFACES.contains(&under.as_str())).then(|| (out[under], *wanted))
        };
        for (ground, wanted) in pairs.iter().filter_map(on) {
            if contrast(accent, ground) < wanted {
                accent = moved_from(accent, ground, wanted).unwrap_or(accent);
            }
        }
        if let Some(found) = said("accent").filter(|found| *found != accent) {
            moved.push(("accent".to_string(), found));
        }
    }
    let hue = accent.oklch();
    let accent_text = said("accent-text").unwrap_or_else(|| readable_on(accent, hue.h));
    // Further from the text on it, so that the text still reads.
    let hover = |fill: Oklch, text: Color, role: &str, own: &str| {
        let step = (light_of(role) - light_of(own)).abs();
        let step = if text.oklch().l > fill.l { -step } else { step };
        Color::from_oklch(Oklch { l: (fill.l + step).clamp(0.05, 0.98), ..fill })
    };

    // What takes its hue from the accent, as strong as the accent is beside the model's.
    let base = model["accent"].oklch();
    let strength = (hue.c / base.c).min(1.2);
    let accented = |role: &str| {
        let from = model[role].oklch();
        Color::from_oklch(Oklch { l: from.l, c: from.c * strength, h: hue.h })
    };
    out.insert("accent".into(), accent);
    for role in model.keys() {
        let made = match role.as_str() {
            "accent-hover" => hover(hue, accent_text, "accent-hover", "accent"),
            "accent-text" => accent_text,
            "focus" => accent,
            "accent-soft" | "selection" | "chart-track" => accented(role),
            role if role.starts_with("chart-seq-") => accented(role),
            "chart-div-4" | "chart-div-5" => accented(role),
            _ => continue,
        };
        out.insert(role.clone(), said(role).unwrap_or(made));
    }

    for status in ["danger", "warning", "success"] {
        let color = said(status).or_else(|| across(status)).unwrap_or(model[status]);
        let own = color.oklch();
        out.insert(status.into(), color);
        for part in ["hover", "soft", "text"] {
            let role = format!("{status}-{part}");
            let Some(from) = model.get(&role) else { continue };
            let made = match part {
                "hover" => {
                    let text = said(&format!("{status}-text"));
                    hover(own, text.unwrap_or_else(|| readable_on(color, own.h)), &role, status)
                }
                "text" => readable_on(color, own.h),
                _ => Color::from_oklch(Oklch { h: own.h, ..from.oklch() }),
            };
            out.insert(role.clone(), said(&role).unwrap_or(made));
        }
    }

    // The first series is the brand's, and a series that would look like it takes the model's first.
    let first = model["chart-1"];
    let brand = Color::from_oklch(Oklch { l: first.oklch().l, ..hue });
    let mut spare = (hue.c > 0.04 && apart(hue.h, first.oklch().h) > 30.0).then_some(first);
    out.insert("chart-1".into(), said("chart-1").unwrap_or(brand));
    for n in 2..=6 {
        let role = format!("chart-{n}");
        let own = model[&role];
        let alike = hue.c > 0.04 && apart(own.oklch().h, hue.h) < 25.0;
        let made = if alike { spare.take().unwrap_or(own) } else { own };
        out.insert(role.clone(), said(&role).unwrap_or(made));
    }
    // The two ends of a diverging scale stay far apart.
    let far = |role: &str| {
        let from = model[role].oklch();
        let h = if apart(from.h, hue.h) < 60.0 { base.h } else { from.h };
        Color::from_oklch(Oklch { h, ..from })
    };
    for role in ["chart-div-1", "chart-div-2"] {
        out.insert(role.into(), said(role).unwrap_or_else(|| far(role)));
    }

    // What is left is the model's own, such as the greys of a wireframe.
    for (role, color) in model {
        out.entry(role.clone()).or_insert(said(role).unwrap_or(*color));
    }
    // And roles that the model leaves to all canvases, such as the colour of a comment.
    for role in given.keys() {
        out.entry(role.clone()).or_insert_with(|| said(role).unwrap());
    }
    // As they will be written, so that what is measured is what is seen.
    for color in out.values_mut() {
        *color = Color::parse(&color.hex()).unwrap_or(*color);
    }
    for (role, found) in make_readable(&mut out, given, shared, pairs) {
        if !moved.iter().any(|(known, _)| *known == role) {
            moved.push((role, found));
        }
    }
    Palette { colors: out, moved }
}

/// White or a near-black of the same hue, whichever reads better.
fn readable_on(fill: Color, hue: f64) -> Color {
    let ink = Color::from_oklch(Oklch { l: 0.2, c: 0.03, h: hue });
    if contrast(WHITE, fill) >= 4.5 || contrast(WHITE, fill) >= contrast(ink, fill) {
        WHITE
    } else {
        ink
    }
}

/// Move colours lighter or darker until every pair reads: made ones first, found ones if they must,
/// and named ones never.
fn make_readable(
    out: &mut Roles,
    given: &BTreeMap<String, Given>,
    shared: &Roles,
    pairs: &[Pair],
) -> Vec<(String, Color)> {
    let rank = |role: &str| match given.get(role).map(|g| &g.origin) {
        _ if is_ground(role) => None,
        Some(Origin::Said) => None,
        Some(Origin::Read(_)) => Some(1),
        None => Some(0),
    };
    let mut before = Roles::new();
    let mut stuck = BTreeSet::new();
    for _ in 0..12 {
        let mut changed = false;
        for (over, under, wanted) in pairs {
            let get = |role: &String| out.get(role).or(shared.get(role)).copied();
            let (Some(a), Some(b)) = (get(over), get(under)) else { continue };
            if contrast(a, b) >= *wanted || stuck.contains(&(over, under)) {
                continue;
            }
            let mut sides = vec![(rank(over), over, a, b), (rank(under), under, b, a)];
            sides.retain(|(rank, ..)| rank.is_some());
            sides.sort_by_key(|(rank, ..)| *rank);
            let better = sides.into_iter().find_map(|(rank, role, from, against)| {
                Some((rank, role, from, moved_from(from, against, *wanted)?))
            });
            let Some((rank, role, from, color)) = better else {
                stuck.insert((over, under));
                continue;
            };
            if rank == Some(1) {
                before.entry(role.clone()).or_insert(from);
            }
            out.insert(role.clone(), color);
            changed = true;
        }
        if !changed {
            break;
        }
    }
    before.into_iter().collect()
}

/// The nearest lighter or darker colour of the same hue that reads against `against`.
fn moved_from(color: Color, against: Color, wanted: f64) -> Option<Color> {
    let from = color.oklch();
    // Room for rounding to whole hex values.
    let reads = |l: f64| {
        let color = Color::from_oklch(Oklch { l, ..from });
        let color = Color::parse(&color.hex())?;
        (contrast(color, against) >= wanted).then_some(color)
    };
    let away = if from.l >= against.oklch().l { 1.0 } else { -1.0 };
    let search = |way: f64| {
        (1..=200)
            .map(|n| from.l + way * f64::from(n) * 0.005)
            .take_while(|l| (0.0..=1.0).contains(l))
            .find_map(reads)
    };
    search(away).or_else(|| search(-away))
}
