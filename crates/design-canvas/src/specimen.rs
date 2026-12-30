//! The specimen of a kit: a design that shows every token and component, so that a person can judge
//! the kit and say what is off. It is made from the kit, and made again when the kit changes.

use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use canvas_engine::kits::{Kit, css_value};
use design_model::{Artboard, ArtboardKind, Extra, Fidelity, Note};
use serde_json::{Map, Value, json};

use crate::kit::DrawnKit;

/// The field of `canvas.json` that says a design is a specimen, of which kit, and what was made.
pub const MARK: &str = "specimen";

/// Kinds of colour, by how the names of their roles start. The last takes what is left.
const COLORS: [(&str, &[&str]); 7] = [
    ("Surfaces and borders", &["canvas", "surface", "border", "control-border", "scrim"]),
    ("Text", &["text"]),
    ("Accent", &["brand", "accent", "focus", "selection", "highlight"]),
    ("Status", &["danger", "warning", "success"]),
    ("Charts", &["chart"]),
    ("Wireframes", &["wire"]),
    ("Comments, documents and code", &[""]),
];
const WIDE: f64 = 1200.0;
const COMPONENT: f64 = 640.0;
const GAP: f64 = 80.0;
/// Components in a row, before the next row starts.
const ROW: usize = 5;

/// What a specimen is made of.
#[derive(Default)]
pub struct Specimen {
    pub boards: Vec<(Artboard, String)>,
    pub notes: Vec<Note>,
    /// Files for `assets/`, by name.
    pub assets: Vec<(String, Vec<u8>)>,
}

/// Lays out boards in rows.
struct Shelf {
    out: Specimen,
    x: f64,
    y: f64,
    tall: f64,
}

impl Shelf {
    fn add(&mut self, id: &str, name: &str, (width, height): (f64, f64), source: String) {
        let board = Artboard {
            id: id.into(),
            name: name.into(),
            kind: ArtboardKind::Screen,
            x: self.x,
            y: self.y,
            width,
            height,
            of: None,
            state: None,
            mixes: Vec::new(),
            fidelity: Fidelity::Full,
            cites: vec![],
            animation: None,
            extra: Extra::new(),
        };
        self.out.boards.push((board, source));
        self.x += width + GAP;
        self.tall = self.tall.max(height);
    }

    fn next_row(&mut self) {
        if self.x > 0.0 {
            (self.x, self.y, self.tall) = (0.0, self.y + self.tall + GAP, 0.0);
        }
    }
}

/// `checks` are what a person should look at, each shown as a note above the boards.
pub fn draw(drawn: &DrawnKit, checks: &[String]) -> Result<Specimen, String> {
    let tokens = drawn.tokens();
    let mut shelf = Shelf { out: Specimen::default(), x: 0.0, y: 0.0, tall: 0.0 };
    for (n, text) in checks.iter().enumerate() {
        // About 28 characters in a line.
        let height = 48.0 + 24.0 * text.chars().count().div_ceil(28) as f64;
        shelf.out.notes.push(Note {
            id: format!("check-{}", n + 1),
            x: n as f64 * 280.0,
            y: -GAP - height,
            width: 260.0,
            height,
            text: text.clone(),
            extra: Extra::new(),
        });
    }

    for (theme, colors) in [("light", &tokens.light), ("dark", &tokens.dark)] {
        let (height, source) = colors_board(theme, colors);
        let name = if theme == "light" { "Colors" } else { "Colors, dark" };
        shelf.add(&format!("colors-{theme}"), name, (WIDE, height), source);
    }
    let (height, source) = type_board(&tokens.base);
    shelf.add("type", "Type", (WIDE, height), source);
    let (height, source) = shape_board(&tokens.base);
    shelf.add("shape", "Shape, space and motion", (WIDE, height), source);
    if let Some((height, source)) = brand_board(drawn, &mut shelf.out.assets)? {
        shelf.add("brand", "Logo and icons", (WIDE, height), source);
    }
    components(drawn, &mut shelf)?;
    Ok(shelf.out)
}

/// Text for the middle of an element.
fn words(text: &str) -> String {
    format!("{{{}}}", json!(text))
}

/// A `style` attribute.
fn style(pairs: &[(&str, &str)]) -> String {
    let map: Map<String, Value> = pairs.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    format!("style={{{}}}", json!(map))
}

/// The literal id of an element, which holds only characters that need no escape.
fn id(name: &str) -> String {
    let plain = |c: char| if c.is_alphanumeric() || "-_.".contains(c) { c } else { '-' };
    format!("data-dc-id=\"{}\"", name.chars().map(plain).collect::<String>())
}

const SMALL: [(&str, &str); 2] =
    [("fontSize", "var(--size-xs)"), ("color", "var(--color-text-muted)")];

/// A whole board: its title, then what is on it.
fn page(theme: Option<&str>, title: &str, body: &str) -> String {
    let theme = theme.map(|theme| format!(" data-theme=\"{theme}\"")).unwrap_or_default();
    let look = style(&[
        ("minHeight", "100%"),
        ("boxSizing", "border-box"),
        ("padding", "40px"),
        ("background", "var(--color-surface)"),
        ("color", "var(--color-text)"),
        ("fontFamily", "var(--font-sans)"),
        ("fontSize", "var(--size-md)"),
    ]);
    let heading = style(&[
        ("margin", "0 0 24px"),
        ("fontSize", "var(--size-h3)"),
        ("lineHeight", "32px"),
        ("fontWeight", "var(--weight-semibold)"),
    ]);
    format!(
        "export default function Specimen() {{\n  return (\n    <div {}{theme} {look}>\n      <h1 {} {heading}>{}</h1>\n{body}    </div>\n  );\n}}\n",
        id("page"),
        id("title"),
        words(title),
    )
}

/// A titled part of a board. It is 40 pixels taller than what is in it, and has 32 below.
fn part(title: &str, inside: &str) -> String {
    let heading = style(&[
        ("margin", "0"),
        ("height", "40px"),
        ("fontSize", "var(--size-md)"),
        ("lineHeight", "20px"),
        ("fontWeight", "var(--weight-medium)"),
        ("color", "var(--color-text-muted)"),
    ]);
    let look = style(&[("marginBottom", "32px")]);
    format!(
        "      <section {look}>\n        <h2 {heading}>{}</h2>\n{inside}      </section>\n",
        words(title)
    )
}

fn grid(columns: usize, cells: &str) -> String {
    let columns = format!("repeat({columns}, minmax(0, 1fr))");
    let look = style(&[("display", "grid"), ("gap", "16px"), ("gridTemplateColumns", &columns)]);
    format!("        <div {look}>\n{cells}        </div>\n")
}

/// The tokens of a group, by the name their variable has after the group's, with their values as CSS.
fn group(tokens: &Value, name: &str) -> Vec<(String, String)> {
    fn walk(node: &Value, at: &str, out: &mut Vec<(String, String)>) {
        for (name, node) in
            node.as_object().into_iter().flatten().filter(|(n, _)| !n.starts_with('$'))
        {
            let name = if at.is_empty() { name.clone() } else { format!("{at}-{name}") };
            match &node["$value"] {
                Value::Null => walk(node, &name, out),
                value => out.push((name, css_value(value))),
            }
        }
    }
    let mut out = Vec::new();
    walk(&tokens[name], "", &mut out);
    out
}

const TOP: f64 = 80.0 + 56.0;

fn colors_board(theme: &str, tokens: &Value) -> (f64, String) {
    let mut kinds: Vec<String> = vec![String::new(); COLORS.len()];
    let mut counts = [0usize; COLORS.len()];
    // In the order of the kinds, and a role such as `danger` with its own shades.
    let place = |role: &str| {
        let fits = |starts: &str| {
            role.strip_prefix(starts)
                .is_some_and(|rest| starts.is_empty() || rest.is_empty() || rest.starts_with('-'))
        };
        let mut all = COLORS.iter().enumerate();
        all.find_map(|(kind, (_, starts))| Some((kind, starts.iter().position(|s| fits(s))?)))
            .unwrap_or((COLORS.len() - 1, 0))
    };
    let mut roles: Vec<_> = group(tokens, "color")
        .into_iter()
        .map(|(role, value)| (place(&role), role, value))
        .collect();
    roles.sort_by_key(|(place, ..)| *place);
    for ((kind, _), role, value) in roles {
        counts[kind] += 1;
        let background = format!("var(--color-{role})");
        let chip = style(&[
            ("height", "56px"),
            ("boxSizing", "border-box"),
            ("background", &background),
            ("border", "1px solid var(--color-border)"),
            ("borderRadius", "var(--radius-md)"),
        ]);
        let name =
            style(&[("marginTop", "8px"), ("lineHeight", "20px"), ("fontSize", "var(--size-sm)")]);
        let small = style(
            &[&SMALL[..], &[("lineHeight", "20px"), ("fontFamily", "var(--font-mono)")]].concat(),
        );
        kinds[kind] += &format!(
            "          <div {}>\n            <div {chip} />\n            <div {name}>{}</div>\n            <div {small}>{}</div>\n          </div>\n",
            id(&role),
            words(&role),
            words(&value),
        );
    }
    let (mut height, mut body) = (TOP, String::new());
    for ((title, _), (cells, count)) in COLORS.iter().zip(kinds.iter().zip(counts)) {
        if count > 0 {
            height += 56.0 + 120.0 * count.div_ceil(7) as f64;
            body += &part(title, &grid(7, cells));
        }
    }
    // Such as shadows that the theme has of its own.
    let (more, others) = shapes(tokens, &["color"]);
    (height, body) = (height + more, body + &others);
    let title = if theme == "dark" { "Colors in the dark theme" } else { "Colors" };
    (height, page(Some(theme), title, &body))
}

fn type_board(base: &Value) -> (f64, String) {
    let (mut height, mut body) = (TOP, String::new());
    let mut cells = String::new();
    for (role, stack) in group(base, "font") {
        let family = format!("var(--font-{role})");
        let large = style(&[("fontFamily", &family), ("fontSize", "56px"), ("lineHeight", "64px")]);
        let line =
            style(&[("fontFamily", &family), ("lineHeight", "24px"), ("overflowWrap", "anywhere")]);
        let small = style(&[&SMALL[..], &[("marginTop", "8px"), ("lineHeight", "20px")]].concat());
        cells += &format!(
            "          <div {}>\n            <div {large}>Aa</div>\n            <div {line}>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789</div>\n            <div {small}>{}</div>\n          </div>\n",
            id(&format!("font-{role}")),
            words(&format!("{role}: {stack}")),
        );
    }
    height += 72.0 + 200.0 * group(base, "font").len().div_ceil(3) as f64;
    body += &part("Families", &grid(3, &cells));

    // The largest first, as on a page.
    let mut sizes: Vec<_> = group(base, "size")
        .into_iter()
        .map(|(name, value)| (pixels(&value), name, value))
        .collect();
    sizes.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut rows = String::new();
    for (size, name, value) in &sizes {
        let tall = (size * 1.3).max(24.0).ceil() + 16.0;
        height += tall;
        rows += &row(
            &format!("size-{name}"),
            name,
            value,
            tall,
            &[("fontSize", &format!("var(--size-{name})")), ("lineHeight", "1.3")],
            "Twelve orders wait for approval",
        );
    }
    height += 72.0;
    body += &part("Sizes", &rows);

    for (kind, title, property) in [
        ("weight", "Weights", "fontWeight"),
        ("tracking", "Letter spacing", "letterSpacing"),
        ("leading", "Line height", "lineHeight"),
    ] {
        let mut rows = String::new();
        let text = "Twelve orders wait for approval. The oldest has waited for three days, and two of them are for the same customer. Approve them together, or open one to see what it is for and who asked for it.";
        let text = if kind == "leading" { text } else { "Twelve orders wait for approval" };
        for (name, value) in group(base, kind) {
            let tall = if kind == "leading" { 96.0 } else { 40.0 };
            height += tall;
            let look = [
                ("fontSize", "var(--size-body)"),
                (property, &format!("var(--{kind}-{name})") as &str),
            ];
            rows += &row(&format!("{kind}-{name}"), &name, &value, tall, &look, text);
        }
        if !rows.is_empty() {
            height += 72.0;
            body += &part(title, &rows);
        }
    }
    (height, page(None, "Type", &body))
}

/// A length in pixels, to put sizes in order and find how tall a row is.
fn pixels(value: &str) -> f64 {
    let n = |unit: &str| value.strip_suffix(unit).and_then(|n| n.trim().parse::<f64>().ok());
    n("rem").map(|n| n * 16.0).or_else(|| n("px")).unwrap_or(16.0).clamp(0.0, 400.0)
}

/// A name, a value and an example beside each other.
fn row(key: &str, name: &str, value: &str, tall: f64, look: &[(&str, &str)], text: &str) -> String {
    let tall = format!("{tall}px");
    let line = style(&[
        ("display", "grid"),
        ("gridTemplateColumns", "120px 200px minmax(0, 1fr)"),
        ("alignItems", "center"),
        ("minHeight", &tall),
    ]);
    let small = style(&[&SMALL[..], &[("fontFamily", "var(--font-mono)")]].concat());
    let inside = if text.is_empty() { String::new() } else { words(text) };
    format!(
        "        <div {} {line}>\n          <div {}>{}</div>\n          <div {small}>{}</div>\n          <div {}>{inside}</div>\n        </div>\n",
        id(key),
        style(&[("fontSize", "var(--size-sm)")]),
        words(name),
        words(value),
        style(look),
    )
}

/// Corners and shadows as boxes, lengths as bars, and every other token by its value.
fn shape_board(base: &Value) -> (f64, String) {
    let (height, body) = shapes(base, &["font", "size", "weight", "tracking", "leading"]);
    (TOP + height, page(None, "Shape, space and motion", &body))
}

/// The parts for every group but `others`, and how tall they are.
fn shapes(base: &Value, others: &[&str]) -> (f64, String) {
    let (mut height, mut body) = (0.0, String::new());
    let groups: Vec<&str> =
        base.as_object().into_iter().flatten().map(|(name, _)| name.as_str()).collect();
    let shown = groups.into_iter().filter(|name| !name.starts_with('$') && !others.contains(name));
    for name in shown {
        let title = match name {
            "radius" => "Corners",
            "shadow" => "Shadows",
            "space" => "Space",
            "control" => "Height of controls",
            "container" => "Widths of content",
            "breakpoint" => "Widths of screens",
            "measure" => "Widths of a page",
            other => &{
                let mut letters = other.chars();
                letters
                    .next()
                    .map(|c| c.to_uppercase().chain(letters).collect::<String>())
                    .unwrap_or_default()
            },
        };
        let all = group(base, name);
        if all.is_empty() {
            continue;
        }
        if matches!(name, "radius" | "shadow") {
            let mut cells = String::new();
            for (token, value) in &all {
                let set = format!("var(--{name}-{token})");
                let property = if name == "radius" { "borderRadius" } else { "boxShadow" };
                let mut look = vec![
                    ("height", "96px"),
                    ("boxSizing", "border-box"),
                    ("background", "var(--color-surface-raised)"),
                    ("border", "1px solid var(--color-border-strong)"),
                    (property, &set as &str),
                ];
                if name == "shadow" {
                    look[3].1 = "1px solid var(--color-border)";
                    look.push(("borderRadius", "var(--radius-md)"));
                }
                let label = style(&[
                    ("marginTop", "12px"),
                    ("lineHeight", "20px"),
                    ("fontSize", "var(--size-sm)"),
                ]);
                let small = style(
                    &[
                        &SMALL[..],
                        &[
                            ("lineHeight", "20px"),
                            ("height", "60px"),
                            ("overflow", "hidden"),
                            ("fontFamily", "var(--font-mono)"),
                        ],
                    ]
                    .concat(),
                );
                cells += &format!(
                    "          <div {}>\n            <div {} />\n            <div {label}>{}</div>\n            <div {small}>{}</div>\n          </div>\n",
                    id(&format!("{name}-{token}")),
                    style(&look),
                    words(token),
                    words(value),
                );
            }
            height += 72.0 + 204.0 * all.len().div_ceil(4) as f64;
            body += &part(title, &grid(4, &cells));
        } else {
            let mut rows = String::new();
            for (token, value) in &all {
                height += 32.0;
                let set = format!("var(--{name}-{token})");
                let bar = [
                    ("width", &set as &str),
                    ("maxWidth", "100%"),
                    ("height", "12px"),
                    ("background", "var(--color-accent)"),
                ];
                let look: &[_] = if matches!(name, "space" | "control") { &bar } else { &[] };
                rows += &row(&format!("{name}-{token}"), token, value, 32.0, look, "");
            }
            height += 72.0;
            body += &part(title, &rows);
        }
    }
    (height, body)
}

fn brand_board(
    drawn: &DrawnKit,
    assets: &mut Vec<(String, Vec<u8>)>,
) -> Result<Option<(f64, String)>, String> {
    let kit = &drawn.kit;
    let (mut height, mut body, mut imports) = (TOP, String::new(), String::new());
    if let Some(file) = kit.logo.as_deref().and_then(|path| kit.file(path)) {
        assets.push(("logo.svg".into(), std::fs::read(file).map_err(|e| e.to_string())?));
        imports += "import logo from '../assets/logo.svg';\n";
        let on = |theme: &str| {
            let look = style(&[
                ("display", "grid"),
                ("placeItems", "center"),
                ("height", "200px"),
                ("background", "var(--color-surface)"),
                ("border", "1px solid var(--color-border)"),
                ("borderRadius", "var(--radius-md)"),
            ]);
            let size = style(&[("maxWidth", "60%"), ("maxHeight", "96px"), ("minHeight", "48px")]);
            format!(
                "          <div {} data-theme=\"{theme}\" {look}>\n            <img src={{logo}} alt={{{}}} {size} />\n          </div>\n",
                id(&format!("logo-{theme}")),
                json!(format!("The logo of {}", kit.label))
            )
        };
        height += 72.0 + 200.0;
        body += &part("Logo, on light and on dark", &grid(2, &(on("light") + &on("dark"))));
    }
    let icons = icons(kit);
    if !icons.is_empty() {
        const COLUMNS: usize = 10;
        let rows = icons.len().div_ceil(COLUMNS) as f64;
        height += 72.0 + 88.0 * rows;
        let own = !drawn.borrows() && drawn.catalog()?.contains_key("Icon");
        let inside = if own {
            imports += "import { Icon } from '@kit';\n";
            let cell =
                style(&[("height", "72px"), ("textAlign", "center"), ("overflow", "hidden")]);
            let small = style(&[&SMALL[..], &[("marginTop", "8px")]].concat());
            let cells: String = icons.iter().map(|(name, _)| format!("          <div {} {cell}>\n            <Icon name={{{}}} size=\"lg\" />\n            <div {small}>{}</div>\n          </div>\n", id(&format!("icon-{name}")), json!(name), words(name))).collect();
            grid(COLUMNS, &cells)
        } else {
            assets.push(("icons.svg".into(), sheet(&icons, COLUMNS).into_bytes()));
            imports += "import icons from '../assets/icons.svg';\n";
            // The drawing is black on nothing, so it is on white in every theme.
            let look = style(&[("display", "block"), ("width", "100%"), ("background", "white")]);
            format!(
                "        <img {} src={{icons}} alt=\"The icons of the kit, each with its name\" {look} />\n",
                id("icons")
            )
        };
        body += &part(&format!("{} icons", icons.len()), &inside);
    }
    let source = format!("{imports}\n{}", page(None, "Logo and icons", &body));
    Ok((!body.is_empty()).then_some((height, source)))
}

/// The kit's own icons by name.
pub(crate) fn icons(kit: &Kit) -> Vec<(String, String)> {
    let Some(folder) = kit.icons.as_deref().map(|path| kit.dir.join(path)) else { return vec![] };
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut all: Vec<_> = files
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.strip_suffix(".svg")?.to_string();
            let svg = std::fs::read_to_string(entry.path()).ok()?;
            canvas_engine::kits::is_plain_svg(&svg).then_some((name, svg))
        })
        .collect();
    all.sort();
    all
}

/// All icons in one drawing, so that a specimen adds one file and not hundreds.
fn sheet(icons: &[(String, String)], columns: usize) -> String {
    let (cell, tall) = (112, 88);
    let (width, height) = (cell * columns, tall * icons.len().div_ceil(columns));
    let mut out = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" font-family=\"sans-serif\" font-size=\"10\" text-anchor=\"middle\">\n"
    );
    for (n, (name, svg)) in icons.iter().enumerate() {
        let (x, y) = (n % columns * cell, n / columns * tall);
        let name: String =
            name.chars().filter(|c| c.is_alphanumeric() || "-_ ".contains(*c)).collect();
        // Each is a picture of its own, since two icons can use one id or class for two things.
        let data = STANDARD.encode(with_view_box(svg));
        out += &format!(
            "<image x=\"{}\" y=\"{}\" width=\"24\" height=\"24\" href=\"data:image/svg+xml;base64,{data}\"/><text x=\"{}\" y=\"{}\">{name}</text>\n",
            x + 44,
            y + 20,
            x + 56,
            y + 66,
        );
    }
    out + "</svg>\n"
}

/// An icon that says how large it is but not what of it is seen would be cut off at another size.
fn with_view_box(svg: &str) -> String {
    let Some(at) = svg.find("<svg") else { return svg.into() };
    let tag = svg[at..].split('>').next().unwrap_or_default();
    let side = |name: &str| {
        let value = tag.split(&format!(" {name}=")).nth(1)?;
        let value = value.trim_start().get(1..)?.split(['"', '\'']).next()?;
        value.trim_end_matches("px").parse::<f64>().ok()
    };
    match (tag.contains("viewBox="), side("width"), side("height")) {
        (false, Some(w), Some(h)) => {
            format!("{}<svg viewBox=\"0 0 {w} {h}\"{}", &svg[..at], &svg[at + 4..])
        }
        _ => svg.into(),
    }
}

/// One board for each example of the kit whose components are used, grouped as in its catalog.
fn components(drawn: &DrawnKit, shelf: &mut Shelf) -> Result<(), String> {
    let parts = &drawn.parts;
    let mut groups: Vec<(String, Vec<String>)> = Vec::new();
    let mut seen = HashSet::new();
    let catalog = drawn.catalog()?;
    for component in catalog.values() {
        let Some(example) = component["example"].as_str() else { continue };
        if !seen.insert(example) {
            continue;
        }
        let group = component["group"].as_str().unwrap_or("Components");
        match groups.iter_mut().find(|(name, _)| name == group) {
            Some((_, examples)) => examples.push(example.into()),
            None => groups.push((group.into(), vec![example.into()])),
        }
    }
    let mut dark = None;
    for (_, examples) in &groups {
        shelf.next_row();
        for (n, example) in examples.iter().enumerate() {
            if n > 0 && n % ROW == 0 {
                shelf.next_row();
            }
            let file = parts.file(example).ok_or_else(|| {
                format!("The kit `{}` has no file `{example}`, which its catalog names.", parts.id)
            })?;
            let source = std::fs::read_to_string(&file)
                .map_err(|e| format!("Could not read {example}: {e}"))?;
            let folder = file.parent().unwrap_or(Path::new(""));
            let name = file.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            let heights = std::fs::read(folder.join("heights.json")).ok();
            let heights: BTreeMap<String, f64> =
                heights.and_then(|h| serde_json::from_slice(&h).ok()).unwrap_or_default();
            let source = with_assets(&source, folder, &name, &mut shelf.out.assets);
            let whole = name.starts_with("screen") && !name.starts_with("screenshot");
            let width = if whole { 1280.0 } else { COMPONENT };
            let height = heights.get(&name).copied().unwrap_or(480.0).clamp(80.0, 4000.0);
            let mut id = format!(
                "component-{}",
                name.to_lowercase().replace(|c: char| !c.is_ascii_alphanumeric(), "-")
            );
            id.truncate(56);
            let first = id.clone();
            let used = |id: &str| shelf.out.boards.iter().any(|(board, _)| board.id == id);
            if let Some(n) = used(&id).then(|| (2..).find(|n| !used(&format!("{first}-{n}")))) {
                id = format!("{first}-{}", n.unwrap_or(2));
            }
            let mut title = name.replace(['-', '_'], " ");
            if let Some(first) = title.get(..1) {
                title = first.to_uppercase() + &title[1..];
            }
            if name == "screen" {
                dark = Some((source.clone(), height));
            }
            let source = if whole { source } else { framed(&source, None) };
            shelf.add(&id, &title, (width, height), source);
        }
    }
    if let Some((source, height)) = dark {
        shelf.next_row();
        shelf.add("screen-dark", "Screen, dark", (1280.0, height), framed(&source, Some("dark")));
    }
    Ok(())
}

/// Files beside an example go to the design's assets, the one place an artboard can import from.
fn with_assets(
    source: &str,
    folder: &Path,
    example: &str,
    assets: &mut Vec<(String, Vec<u8>)>,
) -> String {
    let mut out = source.to_string();
    for quote in ['\'', '"'] {
        for part in source.split(&format!("from {quote}./")).skip(1) {
            let Some(path) = part.split(quote).next().filter(|path| !path.contains("..")) else {
                continue;
            };
            let Ok(bytes) = std::fs::read(folder.join(path)) else { continue };
            // A name that another file has already, such as the kit's own `logo.svg`, is not taken.
            let mut name = path.replace('/', "-");
            if assets.iter().any(|(known, other)| *known == name && *other != bytes) {
                name = format!("{example}-{name}");
            }
            out = out.replace(
                &format!("from {quote}./{path}{quote}"),
                &format!("from {quote}../assets/{name}{quote}"),
            );
            if !assets.iter().any(|(known, _)| *known == name) {
                assets.push((name, bytes));
            }
        }
    }
    out
}

/// An example with room around it, or in the other theme. One that is written in another way than
/// `export default function` stays as it is.
fn framed(source: &str, theme: Option<&str>) -> String {
    const START: &str = "export default function ";
    let Some((before, after)) = source.split_once(START) else { return source.into() };
    let name: String = after.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
    if name.is_empty() {
        return source.into();
    }
    let mut look = vec![("minHeight", "100%"), ("boxSizing", "border-box")];
    match theme {
        Some(_) => {
            look.extend([("background", "var(--color-canvas)"), ("color", "var(--color-text)")])
        }
        None => look.push(("padding", "24px")),
    }
    let theme = theme.map(|theme| format!(" data-theme=\"{theme}\"")).unwrap_or_default();
    let mut board = "Specimen".to_string();
    while source.contains(&board) {
        board += "Board";
    }
    format!(
        "{before}function {after}\nexport default function {board}() {{\n  return (\n    <div {}{theme} {}>\n      <{name} />\n    </div>\n  );\n}}\n",
        id("frame"),
        style(&look),
    )
}
