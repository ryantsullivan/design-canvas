//! What an artboard's code says about colours, sizes and components.

use std::collections::{BTreeSet, HashMap};

use canvas_tsx::{Element, Literal, Reading, Setting};
use design_model::Artboard;
use serde_json::Value;

use crate::color::{Color, contrast};
use crate::kit::{Component, Kit, closest};
use crate::rules::Scale;
use crate::{Drawn, Finding, Severity, css, drawn, either};

/// What every artboard imports its kit as.
const KIT: &str = "@kit";

/// An artboard to check.
#[derive(Clone, Copy, Debug)]
pub struct Board<'a> {
    pub artboard: &'a Artboard,
    pub reading: &'a Reading,
    /// What pages measured of this same source. Without any, contrast and tap targets are judged
    /// from the code as far as it says.
    pub drawn: &'a [Drawn],
}

/// Where a component's tag comes from.
enum Tag<'k> {
    Html,
    Kit(&'k Component),
    /// Imported from the kit, which has nothing by that name.
    NotInKit(String),
    /// Neither imported nor made in the file.
    Unknown,
    Own,
}

/// What a value in the code is for.
enum Role {
    /// The value of a CSS property.
    Property(String),
    /// A stylesheet.
    Sheet,
    /// What an element shows.
    Words,
    /// One of the values that a component of the kit lists for a prop.
    Option,
    Other,
}

impl Board<'_> {
    pub fn check(&self, kit: &Kit) -> Vec<Finding> {
        let mut check =
            Check { board: self, kit, tags: HashMap::new(), own: BTreeSet::new(), out: vec![] };
        for element in &self.reading.elements {
            check.tags.insert(&element.id, check.tag(&element.name));
        }
        check.own = check.own_variables();
        self.reading.literals.iter().for_each(|literal| check.value(literal));
        self.reading.elements.iter().for_each(|element| check.element(element));
        check.limits();
        let undrawn = |dark: &bool| self.drawn.iter().all(|d| d.dark != *dark);
        check.guess_contrast(&[false, true].into_iter().filter(undrawn).collect::<Vec<_>>());
        let mut out = check.out;
        drawn::check(kit, self.artboard, self.reading, self.drawn, &mut out);
        out.sort_by_key(|f| (f.line, f.column, f.severity));
        let mut seen = BTreeSet::new();
        out.retain(|f| seen.insert((f.line, f.column, f.message.clone())));
        out.into_iter().map(|f| f.on(&self.artboard.id)).collect()
    }
}

struct Check<'a> {
    board: &'a Board<'a>,
    kit: &'a Kit,
    tags: HashMap<&'a str, Tag<'a>>,
    /// The variables this file sets, with their dashes.
    own: BTreeSet<String>,
    out: Vec<Finding>,
}

impl<'a> Check<'a> {
    fn tag(&self, name: &str) -> Tag<'a> {
        let (root, part) = name.split_once('.').map_or((name, None), |(r, p)| (r, Some(p)));
        if part.is_none() && !name.starts_with(|c: char| c.is_uppercase()) {
            return Tag::Html;
        }
        let taken = self
            .board
            .reading
            .imports
            .iter()
            .filter(|i| i.from.as_deref() == Some(KIT))
            .flat_map(|i| &i.names)
            .find(|n| n.local == root);
        match taken {
            Some(taken) => {
                let name = if taken.name == "*" { part.unwrap_or(root) } else { &taken.name };
                match self.kit.catalog.component(name) {
                    Some(component) => Tag::Kit(component),
                    // Without a catalog there is nothing to go by.
                    None if self.kit.catalog.components.is_empty() => Tag::Own,
                    None => Tag::NotInKit(name.into()),
                }
            }
            None if self.board.reading.names.contains(root) => Tag::Own,
            None => Tag::Unknown,
        }
    }

    fn add(&mut self, finding: Finding, element: Option<&str>, line: usize, column: usize) {
        let element = element.map(String::from);
        self.out.push(Finding { element, line: Some(line), column: Some(column), ..finding });
    }

    fn at(&mut self, literal: &Literal, rule: &str, severity: Severity, message: String) {
        let finding = Finding::new(rule, severity, message);
        self.add(finding, literal.element.as_deref(), literal.line, literal.column);
    }

    fn on(&mut self, element: &Element, rule: &str, severity: Severity, message: String) {
        let finding = Finding::new(rule, severity, message);
        self.add(finding, Some(&element.id), element.line, element.column);
    }

    fn own_variables(&self) -> BTreeSet<String> {
        let Reading { elements, literals, .. } = self.board.reading;
        let styles = elements.iter().flat_map(|e| e.style.keys().cloned());
        let named = literals.iter().filter_map(|l| l.path.last().cloned());
        let sheets = literals
            .iter()
            .filter(|l| matches!(self.role(l), Role::Sheet))
            .filter_map(|l| l.value.as_str())
            .flat_map(|text| css::declarations(text).into_iter().map(|(name, _)| name));
        // `setProperty('--progress', …)` and `@property --angle` name one as well.
        let texts = || literals.iter().filter_map(|l| l.value.as_str());
        let told = texts().map(str::trim).filter(|text| !text.contains(char::is_whitespace));
        let kinds = texts()
            .flat_map(|text| text.split("@property").skip(1))
            .filter_map(|rest| rest.split([' ', '\n', '\t', '{']).find(|word| !word.is_empty()));
        let told = told.chain(kinds).map(String::from);
        let all = styles.chain(named).chain(sheets).chain(told);
        all.filter(|name| name.starts_with("--")).collect()
    }

    /// The property that a value under these names in a style object is for. Below a property can
    /// come what a lookup goes by, as in `color: { danger: … }[tone]`, and above it the name of one
    /// look among more.
    fn property(&self, literal: &Literal, names: &[String]) -> String {
        let rules = &self.kit.rules;
        let known = |name: &String| {
            let property = css::kebab(name);
            css::takes_color(&property)
                || rules
                    .scales
                    .values()
                    .flat_map(|s| &s.properties)
                    .any(|p| css::covers(p, &property))
                || rules
                    .banned
                    .iter()
                    .flat_map(|b| &b.properties)
                    .any(|p| css::covers(p, &property))
        };
        // Among the file's own objects, `gap` can as well be what somebody calls a look.
        let inline = literal.element.is_some();
        let name = names.iter().rfind(|n| inline && known(n)).or(names.last());
        name.map(|name| css::kebab(name)).unwrap_or_default()
    }

    // Values.

    fn role(&self, literal: &Literal) -> Role {
        let is_sheet = |text: &str| text.contains(':') && text.contains([';', '{']);
        let text = literal.value.as_str().unwrap_or_default();
        let Some((last, around)) = literal.path.split_last() else {
            let Some(id) = &literal.element else {
                return if is_sheet(text) { Role::Sheet } else { Role::Other };
            };
            let style =
                self.board.reading.elements.iter().any(|e| e.id == *id && e.name == "style");
            return if style { Role::Sheet } else { Role::Words };
        };
        let style = |(i, name): (usize, &String)| {
            name.to_lowercase().contains("style")
                || (i == 0 && self.board.reading.styles.contains(name))
        };
        if let Some(at) = around.iter().enumerate().position(style) {
            return Role::Property(self.property(literal, &literal.path[at + 1..]));
        }
        if matches!(last.as_str(), "__html" | "css") && is_sheet(text) {
            return Role::Sheet;
        }
        // What a component takes is for its catalog to say.
        if around.is_empty() && self.options(literal, last).is_some_and(|o| !o.is_empty()) {
            return Role::Option;
        }
        let drawing = ["fill", "stroke", "stopColor", "floodColor", "color", "bgcolor"];
        if literal.element.is_some() && around.is_empty() && drawing.contains(&last.as_str()) {
            return Role::Property(css::kebab(last));
        }
        // A stylesheet kept under a name of its own. What starts with a brace is data.
        let blocks = text.contains('{') && text.contains('}') && text.contains(':');
        if blocks && !text.trim_start().starts_with('{') {
            return Role::Sheet;
        }
        Role::Other
    }

    /// What the catalog lists for a prop of the kit's component that this is given to.
    fn options(&self, literal: &Literal, prop: &str) -> Option<&'a [Value]> {
        match self.tags.get(literal.element.as_deref()?)? {
            Tag::Kit(component) => Some(&component.props.get(prop)?.options),
            _ => None,
        }
    }

    fn value(&mut self, literal: &Literal) {
        match self.role(literal) {
            Role::Words => {}
            Role::Option => self.option(literal),
            Role::Property(property) => self.declaration(literal, &property, &literal.value),
            Role::Sheet => {
                for (property, value) in
                    css::declarations(literal.value.as_str().unwrap_or_default())
                {
                    self.declaration(literal, &property, &Value::String(value));
                }
            }
            Role::Other => {
                self.option(literal);
                let Some(text) = literal.value.as_str() else { return };
                self.unknown_tokens(literal, text);
                if self.kit.rules.palette.locked {
                    for raw in loose_colors(literal, text) {
                        if !self.allowed(raw) {
                            self.raw_color(literal, raw, "");
                        }
                    }
                }
            }
        }
    }

    fn allowed(&self, raw: &str) -> bool {
        self.kit.rules.palette.allow.iter().any(|allow| allow.eq_ignore_ascii_case(raw))
    }

    fn declaration(&mut self, literal: &Literal, property: &str, value: &Value) {
        let rules = &self.kit.rules;
        let Some(text) = css::written(property, value) else { return };
        let text = text.as_str();
        // Otherwise it may be a word the code compares with or looks something up by, such as `red`
        // in `tone === 'red'`, or one part of a sum.
        let sheet = literal.value != *value;
        let given = literal.whole || sheet || text.contains("${}");
        self.unknown_tokens(literal, text);
        if rules.palette.locked {
            for raw in css::raw_colors(text, given && css::takes_color(property)) {
                if !self.allowed(raw) {
                    self.raw_color(literal, raw, property);
                }
            }
        }
        if given {
            for banned in &rules.banned {
                if banned.properties.iter().any(|p| css::covers(p, property))
                    && banned.pattern.is_match(text)
                {
                    self.at(literal, &banned.id, banned.severity, banned.message.clone());
                }
            }
        }
        if given {
            for scale in rules.scales.values() {
                if scale.properties.iter().any(|p| css::covers(p, property)) {
                    self.scale(literal, scale, text);
                }
            }
        }
    }

    fn raw_color(&mut self, literal: &Literal, raw: &str, property: &str) {
        let hint = match self.nearest_color(raw, property) {
            Some((name, true)) => format!("Use `var(--{name})`, which is the same color."),
            Some((name, false)) => {
                format!("Use one of the kit's. The closest is `var(--{name})`.")
            }
            None => "Use one of the kit's.".into(),
        };
        let message = format!("`{raw}` is written out, not a color of the kit. {hint}");
        self.at(literal, "raw-color", Severity::Error, message);
    }

    /// The kit's colour closest to one written out, among those meant for such a property, and
    /// whether it is the same.
    fn nearest_color(&self, raw: &str, property: &str) -> Option<(&'a str, bool)> {
        let color = Color::parse(raw)?;
        let kinds: &[&str] = match property {
            "color" | "fill" | "caret-color" => &["text", "accent", "danger", "warning", "success"],
            p if p.starts_with("background") => &[
                "canvas", "surface", "border", "control", "accent", "danger", "warning", "success",
                "text",
            ],
            p if p.starts_with("border") || p.starts_with("outline") || p == "stroke" => {
                &["border", "control", "accent", "danger", "warning", "success", "text"]
            }
            _ => &["canvas", "surface", "border", "text", "accent", "danger", "warning", "success"],
        };
        let (name, distance) = self
            .kit
            .tokens
            .light
            .iter()
            .filter_map(|(name, value)| {
                let role = name.strip_prefix("color-")?;
                let kind = kinds.iter().position(|k| role.split('-').next() == Some(k))?;
                // `accent-text` is for words on the accent, and would turn dark behind anything.
                let fits = property == "color" || !role.ends_with("-text");
                fits.then_some((name, Color::parse(value)?.distance(color), kind))
            })
            // Of two that are the same in this theme, the one whose role comes first.
            .min_by(|a, b| a.1.total_cmp(&b.1).then(a.2.cmp(&b.2)))
            .map(|(name, distance, _)| (name, distance))?;
        Some((name, distance < 0.002))
    }

    /// Whether the file is drawn with styles that are not the kit's, such as the app's.
    fn brings_styles(&self) -> bool {
        self.board.reading.imports.iter().any(|import| {
            import.from.as_deref().is_none_or(|from| from != KIT && !from.starts_with("react"))
        })
    }

    /// A variable that the kit does not have draws nothing at all.
    fn unknown_tokens(&mut self, literal: &Literal, text: &str) {
        let tokens = &self.kit.tokens;
        for name in css::variables(text) {
            let group = name.split('-').next().unwrap_or(name);
            let own = self.own.contains(&format!("--{name}"));
            // A template that goes on after the name (`var(--space-${n})`) names no token yet.
            // Neither does one that is put together with `+`.
            let cut = text.contains(&format!("--{name}${{}}"))
                || name.is_empty()
                || text.trim_end().ends_with(&format!("--{name}"));
            if tokens.has(name) || cut || own {
                continue;
            }
            // One in no group of the kit's may be set by its styles or the app's, or have a value for when
            // it is not there.
            let grouped = tokens.group(group).next().is_some();
            let elsewhere = self.kit.variables.is_empty()
                || self.kit.variables.contains(name)
                || name.starts_with("radix-")
                || self.brings_styles()
                || css::has_fallback(text, name);
            if !grouped && elsewhere {
                continue;
            }
            let all = || tokens.light.keys().map(String::as_str);
            let close = if grouped {
                closest(name, all().filter(|n| n.starts_with(group)))
            } else {
                // `--accent` is `--color-accent` with a part left out.
                all().find(|n| n.ends_with(&format!("-{name}"))).or_else(|| closest(name, all()))
            };
            let hint = match close {
                Some(close) => format!("Did you mean `var(--{close})`?"),
                None if !grouped => "Use one of the kit's tokens.".into(),
                None => {
                    let some: Vec<String> = tokens
                        .group(group)
                        .take(8)
                        .map(|(n, _)| format!("--{group}-{n}"))
                        .collect();
                    format!("It has {}, for example.", either(&some).replace(" or ", " and "))
                }
            };
            let message = format!("The kit has no `--{name}`, so this has no effect. {hint}");
            self.at(literal, "unknown-token", Severity::Error, message);
        }
    }

    fn scale(&mut self, literal: &Literal, scale: &Scale, text: &str) {
        let tokens: Vec<(&str, &str)> = self.kit.tokens.group(&scale.tokens).collect();
        if tokens.is_empty() {
            return;
        }
        // A font or a shadow is one value with spaces and commas in it.
        let whole = tokens.iter().any(|(_, v)| css::pieces(v).len() > 1);
        let parts = if whole { vec![text] } else { css::pieces(text) };
        const ANY: [&str; 6] = ["inherit", "initial", "unset", "revert", "revert-layer", "normal"];
        for part in parts {
            let fine = part.is_empty()
                || part.contains("var(")
                || part.contains("${}")
                || css::pixels(part) == Some(0.0)
                || ANY.iter().any(|a| a.eq_ignore_ascii_case(part))
                || scale.allow.iter().any(|a| a.eq_ignore_ascii_case(part));
            if fine {
                continue;
            }
            let size = |v: &str| css::pixels(v).or_else(|| v.parse().ok()).map(f64::abs);
            let closest = size(part).and_then(|wanted| {
                tokens
                    .iter()
                    .filter_map(|(name, v)| Some((name, v, (size(v)? - wanted).abs())))
                    .min_by(|a, b| a.2.total_cmp(&b.2))
            });
            let group = &scale.tokens;
            let token = |name: &str| match part.starts_with('-') {
                true => format!("`calc(-1 * var(--{group}-{name}))`"),
                false => format!("`var(--{group}-{name})`"),
            };
            let hint = match closest {
                Some((name, _, difference)) if difference < 0.01 => {
                    format!("Use {}, which is the same.", token(name))
                }
                Some((name, v, _)) => {
                    let sign = if part.starts_with('-') { "-" } else { "" };
                    format!("The closest is {}, {sign}{v}.", token(name))
                }
                None => {
                    let names: Vec<String> =
                        tokens.iter().map(|(n, _)| format!("var(--{group}-{n})")).collect();
                    format!("Use {}.", either(&names))
                }
            };
            let message = format!("`{part}` is not on the kit's {group} scale. {hint}");
            self.at(literal, "off-scale", Severity::Warning, message);
        }
    }

    /// The value of a prop that takes one of a few.
    fn option(&mut self, literal: &Literal) {
        let ([name], Some(id), true) = (&literal.path[..], &literal.element, literal.whole) else {
            return;
        };
        let Some(Tag::Kit(component)) = self.tags.get(id.as_str()) else { return };
        let Some(prop) = component.props.get(name) else { return };
        let given = plain(&literal.value);
        let (known, options): (bool, Vec<String>) = match prop.kind.as_str() {
            "icon" if !self.kit.catalog.icons.is_empty() => {
                let icons = &self.kit.catalog.icons;
                let close = closest(&given, icons.iter().map(String::as_str));
                (icons.contains(&given), close.into_iter().map(String::from).collect())
            }
            _ if !prop.options.is_empty() => {
                let options: Vec<String> = prop.options.iter().map(plain).collect();
                (options.contains(&given), options)
            }
            _ => return,
        };
        if known {
            return;
        }
        let message = match (prop.kind.as_str(), options.is_empty()) {
            ("icon", true) => {
                format!("The kit has no icon called \"{given}\". Choose one that it has.")
            }
            ("icon", false) => {
                format!("The kit has no icon called \"{given}\". Use {}.", either(&options))
            }
            _ => {
                let use_one = either(&options);
                format!("`{name}` of `{}` cannot be `{given}`. Use {use_one}.", component.name)
            }
        };
        self.at(literal, "unknown-value", Severity::Error, message);
    }

    // Elements.

    fn element(&mut self, element: &Element) {
        let Some(tag) = self.tags.get(element.id.as_str()) else { return };
        match tag {
            Tag::Html => self.html(element),
            Tag::Kit(component) => {
                let component = *component;
                self.series(element, component);
                if self.board.drawn.is_empty() {
                    self.guess_tap(element, component);
                }
            }
            Tag::NotInKit(name) => {
                let hint = match self.kit.catalog.like(name) {
                    Some(close) => format!("Did you mean `{close}`?"),
                    None => "The kit's catalog lists what there is.".into(),
                };
                let message = format!("The kit has no component `{name}`. {hint}");
                self.on(element, "unknown-component", Severity::Error, message);
            }
            Tag::Unknown => {
                let root = element.name.split('.').next().unwrap_or(&element.name);
                let hint = match self.kit.catalog.component(root) {
                    Some(_) => format!("Import it from `{KIT}`."),
                    None => match self.kit.catalog.like(root) {
                        Some(close) => format!("The kit has a `{close}`."),
                        None => "Import it, or make it in this file.".into(),
                    },
                };
                let message = format!("`{root}` is not there when this runs. {hint}");
                self.on(element, "unknown-component", Severity::Error, message);
            }
            Tag::Own => {}
        }
    }

    /// A plain element that the kit has a component for.
    fn html(&mut self, element: &Element) {
        let mut prefer = self.kit.rules.components.prefer.iter();
        let Some(prefer) = prefer.find(|p| p.element == element.name) else { return };
        let there: Vec<&String> =
            prefer.instead.iter().filter(|n| self.kit.catalog.component(n).is_some()).collect();
        // A kit's component puts its own look on the one child of `asChild`, and what a form sends
        // along unseen has no look.
        let dressed = element.parent.as_ref().is_some_and(|parent| {
            matches!(self.tags.get(parent.as_str()), Some(Tag::Kit(_)))
                && self.board.reading.elements.iter().any(|e| {
                    e.id == *parent
                        && e.props
                            .get("asChild")
                            .is_some_and(|v| *v != Setting::Value(false.into()))
                })
        });
        let hidden = element.props.get("type") == Some(&Setting::Value("hidden".into()));
        if there.is_empty() || dressed || hidden {
            return;
        }
        // People read this as well, who know it by what it is.
        let what = match element.name.as_str() {
            "a" => "link",
            "button" => "button",
            "input" => "field",
            "select" => "list of choices",
            "textarea" => "text field",
            "table" => "table",
            "img" => "picture",
            "hr" => "line",
            _ => "element",
        };
        let message = format!("This {what} does not have the kit's look. Use {}.", either(&there));
        self.on(element, "off-kit", Severity::Error, message);
    }

    fn series(&mut self, element: &Element, component: &Component) {
        let Some(max) = self.kit.rules.charts.max_series else { return };
        let Some(Setting::Value(Value::Array(series))) = element.props.get("series") else {
            return;
        };
        if component.props.get("series").is_some_and(|p| p.kind == "list") && series.len() > max {
            let message = format!(
                "This chart has {} series, and the kit has colors for {max}. Fold the smallest into one called \"Other\".",
                series.len()
            );
            self.on(element, "chart-series", Severity::Warning, message);
        }
    }

    /// The one value the code gives a prop, or its default.
    fn prop(&self, element: &Element, component: &Component, name: &str) -> Option<Value> {
        match element.props.get(name) {
            Some(Setting::Value(value)) => Some(value.clone()),
            Some(Setting::Code(_)) => None,
            None if element.spread => None,
            None => component.props.get(name)?.default.clone(),
        }
    }

    /// The height of a control by the size it is given, until a page has measured it.
    fn guess_tap(&mut self, element: &Element, component: &Component) {
        let sized = component.props.iter().find(|(_, p)| p.token.as_deref() == Some("control"));
        let Some((name, _)) = sized else { return };
        let Some(size) = self.prop(element, component, name) else { return };
        let token = format!("control-{}", plain(&size));
        let Some(height) = self.kit.tokens.pixels(&token) else { return };
        let artboard = self.board.artboard;
        let Some(mut finding) = drawn::tap_finding(self.kit, artboard, f64::INFINITY, height)
        else {
            return;
        };
        let least = drawn::tap_size(self.kit, artboard);
        let enough = component.props[name].options.iter().map(plain).find(|option| {
            self.kit.tokens.pixels(&format!("control-{option}")).is_some_and(|h| h >= least)
        });
        if let Some(enough) = enough {
            finding.message += &format!(" Give it `{name}=\"{enough}\"`.");
        }
        self.add(finding, Some(&element.id), element.line, element.column);
    }

    /// Too many of one component on the screen. What opens over the page is a view of its own, and so
    /// is what only shows under a condition: two branches are never there together.
    fn limits(&mut self) {
        let elements = &self.board.reading.elements;
        let by_id: HashMap<&str, &Element> = elements.iter().map(|e| (&*e.id, e)).collect();
        let kit = |id: &str| match self.tags.get(id) {
            Some(Tag::Kit(component)) => Some(*component),
            _ => None,
        };
        // Props come before children, so of the elements with this name that do not sit straight in
        // the parent, the first ones are those that its props start with.
        let in_prop = |parent: &Element, element: &Element| {
            let starts = |setting: &&Setting| match setting {
                Setting::Code(code) => code
                    .strip_prefix('<')
                    .and_then(|code| code.strip_prefix(element.name.as_str()))
                    .is_some_and(|rest| rest.starts_with([' ', '\n', '\t', '\r', '/', '>'])),
                Setting::Value(_) => false,
            };
            elements
                .iter()
                .filter(|e| e.parent.as_ref() == Some(&parent.id) && e.name == element.name)
                .filter(|e| !e.direct && !e.repeated)
                .take(parent.props.values().filter(starts).count())
                .any(|e| e.id == element.id)
        };
        let view = |mut element: &'a Element| loop {
            let parent = element.parent.as_deref().and_then(|id| by_id.get(id));
            // What a prop holds is there with the rest.
            if !element.direct && !element.repeated && !parent.is_some_and(|p| in_prop(p, element))
            {
                return element.id.as_str();
            }
            let Some(parent) = parent else { return "" };
            // What opens a dialog is still on the page.
            let opens = kit(&element.id).is_some_and(|c| c.name.ends_with("Trigger"));
            if !opens && kit(&parent.id).is_some_and(|c| c.element == Some(false)) {
                return parent.id.as_str();
            }
            element = parent;
        };
        let mut found = vec![];
        for limit in &self.kit.rules.components.limits {
            let mut views: HashMap<&str, usize> = HashMap::new();
            for element in elements {
                let Some(Tag::Kit(component)) = self.tags.get(element.id.as_str()) else {
                    continue;
                };
                let counts = component.name == limit.component
                    && limit
                        .when
                        .iter()
                        .all(|(k, v)| self.prop(element, component, k).as_ref() == Some(v));
                if !counts {
                    continue;
                }
                let seen = views.entry(view(element)).or_default();
                // One in a loop is there as often as the loop goes round.
                let before = *seen;
                *seen += if element.repeated { 2 } else { 1 };
                if *seen > limit.per_screen && before <= limit.per_screen {
                    found.push((element, limit));
                }
            }
        }
        for (element, limit) in found {
            self.on(element, "limit", limit.severity, limit.message.clone());
        }
    }

    /// Contrast where one element sets both its text and its background.
    /// Contrast in the themes that no page has drawn.
    fn guess_contrast(&mut self, themes: &[bool]) {
        let of = |element: &Element, names: &[&str]| {
            let mut given = names.iter().filter_map(|name| element.style.get(*name));
            match (given.next(), given.next()) {
                (Some(Setting::Value(Value::String(value))), None) => Some(value.clone()),
                _ => None,
            }
        };
        let rule = &self.kit.rules.contrast;
        let tokens = &self.kit.tokens;
        for element in &self.board.reading.elements {
            let (Some(front), Some(back)) =
                (of(element, &["color"]), of(element, &["background", "backgroundColor"]))
            else {
                continue;
            };
            let worst = themes
                .iter()
                .filter_map(|&dark| {
                    let back = tokens.color(&back, dark).filter(|c| c.a == 1.0)?;
                    Some((contrast(tokens.color(&front, dark)?, back), dark))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0));
            let Some((ratio, dark)) = worst.filter(|(ratio, _)| ratio + 0.005 < rule.text) else {
                continue;
            };
            let mut finding = drawn::contrast_finding(ratio, rule.text, dark);
            // Large text may do with less, and only a page can tell how large it is.
            if ratio >= rule.large_text {
                finding.severity = Severity::Warning;
            }
            self.add(finding, Some(&element.id), element.line, element.column);
        }
    }
}

/// A value as a prop's options are written: `4` and `"4"` are the same.
fn plain(value: &Value) -> String {
    value.as_str().map_or_else(|| value.to_string(), String::from)
}

/// Colours in a value whose name does not make it a CSS one, such as `const brand = '#0b5d4b'`. A hex
/// is only taken for a colour where it cannot well be anything else: `#1042` numbers an order.
fn loose_colors<'t>(literal: &Literal, text: &'t str) -> Vec<&'t str> {
    const COLOURED: [&str; 11] = [
        "color",
        "colour",
        "fill",
        "stroke",
        "background",
        "tint",
        "gradient",
        "shadow",
        "palette",
        "accent",
        "brand",
    ];
    const NOT: [&str; 8] = ["href", "id", "key", "to", "src", "number", "label", "title"];
    // A component's own name says nothing about the values inside it.
    let names = || literal.path.iter().filter(|n| !n.starts_with(|c: char| c.is_uppercase()));
    let last = literal.path.last().map(|n| n.to_lowercase()).unwrap_or_default();
    let coloured = names().any(|n| {
        let n = n.to_lowercase();
        COLOURED.iter().any(|c| n.contains(c))
    });
    let bracketed = last == "classname";
    css::raw_colors(text, false)
        .into_iter()
        .filter(|raw| {
            let Some(hex) = raw.strip_prefix('#') else { return true };
            if NOT.contains(&last.as_str()) {
                return false;
            }
            let looks = *raw == text.trim()
                && matches!(hex.len(), 3 | 6 | 8)
                && hex.contains(|c: char| c.is_ascii_alphabetic());
            coloured || bracketed || looks
        })
        .collect()
}
