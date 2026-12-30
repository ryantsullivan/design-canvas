//! The kit a design is drawn with, as the page loads it: one module and one stylesheet that need
//! nothing else, since an artboard's frame can load nothing.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use canvas_engine::EngineConfig;
use canvas_engine::kits::{self, FoundKits, Kit, KitSearch, KitSource, Tokens, css_variables};
use design_check::{Catalog, Rules};
use serde_json::{Map, Value, json};

/// The kit that ships with the plugin, and the one a design uses until it names another.
pub const STARTER: &str = "starter";

/// Where kits are looked for.
#[derive(Clone, Debug)]
pub struct Kits {
    /// The starter kit's folder.
    pub starter: Option<PathBuf>,
    pub search: KitSearch,
}

/// A kit, and the one whose components it is drawn with: itself, or the starter kit when it has
/// only a look.
#[derive(Clone, Debug)]
pub struct DrawnKit {
    pub kit: Kit,
    pub parts: Kit,
}

impl Kits {
    /// The starter kit beside the binary (`starter-kit/kit/` in the plugin, or in the repository
    /// around a development build), and the installed ones.
    pub fn from_env(config: &EngineConfig) -> Self {
        let exe = std::env::current_exe().ok();
        let starter = exe.iter().flat_map(|exe| exe.ancestors().skip(1)).find_map(|dir| {
            let kit = dir.join("starter-kit/kit");
            kit.join("kit.json").is_file().then_some(kit)
        });
        Self { starter, search: KitSearch::from_env(config) }
    }

    /// The starter kit as it ships.
    pub fn starter(&self) -> Result<Kit, String> {
        let dir = self.starter.as_ref().ok_or("This build has no starter kit.")?;
        kits::load(dir, KitSource::Plugin).map_err(|problem| problem.errors.join(" "))
    }

    /// Whether the starter kit is there and built.
    pub fn has_starter(&self) -> bool {
        self.starter().and_then(|kit| self.drawn(kit)).is_ok()
    }

    /// Every kit a design here can use, the starter kit included, ordered by label.
    pub fn all(&self) -> FoundKits {
        let mut found = kits::discover(&self.search);
        let settings = &found.settings;
        let offered = !settings.locked || settings.kit.as_deref() == Some(STARTER);
        // A copy named by hand or installed wins, so a kit's authors can work on the starter too.
        if offered && !found.kits.iter().any(|kit| kit.id == STARTER) {
            found.kits.extend(self.starter());
            found.kits.sort_by_key(|kit| kit.label.to_lowercase());
        }
        found
    }

    /// The kit `id`, whatever the project says about it.
    pub fn find(&self, id: &str) -> Result<Kit, String> {
        find(&self.all(), id)
    }

    /// What a design that names the kit `id` is held to: the rules, catalog and tokens of what it is
    /// drawn with. Rules that are missing or wrong leave the checks every kit has. The second part
    /// says what is not as it should be.
    pub fn rules(&self, id: &str) -> (design_check::Kit, Option<String>) {
        let (mut drawn, mut problems) = self.for_design(id);
        // As in [`Kits::bundle`]: its files are there, but this one is wrong.
        let wrong = drawn.as_ref().ok().filter(|d| d.kit.id != STARTER);
        if let Some(problem) = wrong.and_then(|d| d.catalog().err()) {
            problems.push(format!("{problem} The starter kit is shown in its place."));
            drawn = self.starter().and_then(|kit| self.drawn(kit));
        }
        let held = drawn.map(|drawn| held_to(&drawn, &mut problems)).unwrap_or_else(|problem| {
            if !problems.contains(&problem) {
                problems.push(problem);
            }
            Default::default()
        });
        (held, Some(problems.join(" ")).filter(|p| !p.is_empty()))
    }

    /// The kit with the components it is drawn with.
    pub fn drawn(&self, kit: Kit) -> Result<DrawnKit, String> {
        let parts = if kit.components.is_some() {
            kit.clone()
        } else if let Some(slip) = kit.warnings.iter().find(|w| w.starts_with("components")) {
            return Err(format!("The kit `{}` cannot be used. {slip}", kit.id));
        } else {
            self.starter()?
        };
        if let Some(own) = &parts.components {
            let plain = plain_styles(&own.styles);
            for path in [&own.module, &own.catalog]
                .into_iter()
                .chain([if kit.components.is_some() { &own.styles } else { &plain }])
            {
                parts.file(path).ok_or_else(|| missing(&parts, path))?;
            }
        }
        Ok(DrawnKit { kit, parts })
    }

    /// What a design that names the kit `id` is drawn with, and what there is to say about that:
    /// the project's kit when it is locked to one, and the starter kit when the kit cannot draw.
    pub fn for_design(&self, id: &str) -> (Result<DrawnKit, String>, Vec<String>) {
        let found = self.all();
        let mut problems = found.settings.problems.clone();
        let (kit, locked) = found.settings.choose(Some(id));
        let kit = kit.unwrap_or_else(|| id.to_string());
        problems.extend(locked.map(|why| format!("{why} It is shown in place of `{id}`.")));
        match find(&found, &kit).and_then(|kit| self.drawn(kit)) {
            Ok(drawn) => {
                problems.extend(found.settings.version_problem(&kit, &drawn.kit.version));
                (Ok(drawn), problems)
            }
            Err(problem) if kit != STARTER => {
                problems.push(format!("{problem} The starter kit is shown in its place."));
                (self.starter().and_then(|kit| self.drawn(kit)).map_err(|_| problem), problems)
            }
            Err(problem) => (Err(problem), problems),
        }
    }

    /// The catalog of the kit a design is drawn with, the starter kit's when that kit cannot draw.
    pub fn pieces_of(&self, id: &str) -> Map<String, Value> {
        let own = self.for_design(id).0.and_then(|drawn| drawn.bundle().and(drawn.catalog()));
        let starter = |_| self.starter().and_then(|kit| self.drawn(kit)?.catalog());
        own.or_else(starter).unwrap_or_default()
    }

    /// The kit of a design, ready for a frame, with a `problem` when it is not what was asked for.
    pub fn bundle(&self, id: &str) -> Result<Value, String> {
        let (drawn, mut problems) = self.for_design(id);
        let drawn = drawn?;
        let mut out = match drawn.bundle() {
            // Its files are there, but something in one of them is wrong.
            Err(problem) if drawn.kit.id != STARTER => {
                problems.push(format!("{problem} The starter kit is shown in its place."));
                self.starter().and_then(|kit| self.drawn(kit)?.bundle()).map_err(|_| problem)?
            }
            bundle => bundle?,
        };
        out["states"] = json!(self.rules(id).0.rules.states);
        if !problems.is_empty() {
            out["problem"] = json!(problems.join(" "));
        }
        Ok(out)
    }
}

/// The rules, catalog and tokens of a kit. One with only a look follows the rules of the kit whose
/// components it borrows, unless it has its own.
fn held_to(drawn: &DrawnKit, problems: &mut Vec<String>) -> design_check::Kit {
    let DrawnKit { kit, parts } = drawn;
    // The engine leaves out a part of kit.json with a mistake in it, and says so here.
    let wrong =
        |kit: &Kit| kit.warnings.iter().filter(|w| w.starts_with("rules")).cloned().collect();
    let own: Vec<String> = wrong(kit);
    let borrows = kit.rules.is_none() && own.is_empty();
    problems.extend(if borrows { wrong(parts) } else { own });
    problems.extend(kit.read_tokens().1);
    let from = if borrows { parts } else { kit };
    let rules = from.rules.as_ref().map(|path| {
        let json = read_json(from, path).map_err(|e| vec![e])?;
        Rules::read(&json)
    });
    let rules = rules.transpose().unwrap_or_else(|wrong| {
        let wrong = wrong.join(" ");
        problems.push(format!("The rules of the kit `{}` are not used. {wrong}", from.id));
        None
    });
    let catalog = parts.components.as_ref().map(|c| Catalog::read(&read_json(parts, &c.catalog)?));
    let catalog = catalog.transpose().unwrap_or_else(|wrong| {
        problems.push(wrong);
        None
    });
    let tokens = drawn.tokens();
    let styles = parts.components.as_ref().and_then(|own| read(parts, &own.styles).ok());
    design_check::Kit {
        label: kit.label.clone(),
        rules: rules.unwrap_or_default(),
        catalog: catalog.unwrap_or_default(),
        tokens: design_check::Tokens::read(&tokens.light, &tokens.dark, &tokens.base),
        variables: styles.map(|css| design_check::variables_in(&css)).unwrap_or_default(),
    }
}

/// The stylesheet of a kit's components without its fonts and tokens, beside the whole one.
pub(crate) fn plain_styles(styles: &str) -> String {
    let folder = styles.rfind('/').map_or("", |at| &styles[..=at]);
    format!("{folder}components.css")
}

fn find(found: &FoundKits, id: &str) -> Result<Kit, String> {
    if let Some(kit) = found.kits.iter().find(|kit| kit.id == id) {
        return Ok(kit.clone());
    }
    match found.problems.iter().find(|p| p.id.as_deref() == Some(id)) {
        Some(broken) => Err(format!("The kit `{id}` cannot be used. {}", broken.errors.join(" "))),
        None => Err(format!("The kit `{id}` is not installed.")),
    }
}

fn read(kit: &Kit, path: &str) -> Result<String, String> {
    let file = kit.file(path).ok_or_else(|| missing(kit, path))?;
    std::fs::read_to_string(&file).map_err(|e| format!("Could not read `{path}`: {e}"))
}

fn read_json(kit: &Kit, path: &str) -> Result<Value, String> {
    serde_json::from_str(&read(kit, path)?).map_err(|e| format!("`{path}` is not valid JSON: {e}"))
}

fn missing(kit: &Kit, path: &str) -> String {
    format!("The kit `{}` has no file `{path}`. Build the kit first.", kit.id)
}

impl DrawnKit {
    /// Whether the components are another kit's.
    pub fn borrows(&self) -> bool {
        self.kit.components.is_none()
    }

    /// The kit's tokens. What a kit with only a look leaves out is as in the kit whose components it
    /// borrows, since the two are seen together.
    pub fn tokens(&self) -> Tokens {
        let own = self.kit.read_tokens().0;
        if !self.borrows() {
            return own;
        }
        let mut tokens = self.parts.read_tokens().0;
        for (theme, path) in &self.kit.tokens {
            let (to, from) = match theme.as_str() {
                "light" => (&mut tokens.light, &own.light),
                "dark" => (&mut tokens.dark, &own.dark),
                _ => (&mut tokens.base, &own.base),
            };
            let set = read(&self.kit, path).ok().and_then(|text| serde_json::from_str(&text).ok());
            lay_over(to, from, &set.unwrap_or_default());
        }
        tokens
    }

    /// Fonts that the kit's text uses and only the kit it borrows from has.
    fn lent_fonts(&self, tokens: &Tokens) -> String {
        let stacks: Vec<String> = css_variables(&tokens.base)
            .into_iter()
            .filter(|(name, _)| name.starts_with("--font-"))
            .map(|(_, stack)| stack)
            .collect();
        let uses = |family: &str| {
            let names = stacks.iter().flat_map(|stack| stack.split(','));
            names.map(|name| name.trim().trim_matches(['"', '\''])).any(|name| name == family)
        };
        let has = |family: &str| self.kit.fonts.iter().any(|font| font.family == family);
        let lent = self.parts.fonts.iter().filter(|f| uses(&f.family) && !has(&f.family));
        lent.filter_map(|font| {
            let url = data_url(&self.parts, Path::new(""), &font.file)?;
            let style = if font.italic { "italic" } else { "normal" };
            Some(format!(
                "@font-face{{font-family:\"{}\";src:url(\"{url}\") format('woff2');font-weight:{};font-style:{style};font-display:swap}}\n",
                font.family, font.weight
            ))
        })
        .collect()
    }

    /// Every component by name, with its props.
    pub fn catalog(&self) -> Result<Map<String, Value>, String> {
        let path = self.parts.components.as_ref().map_or("", |c| &c.catalog);
        let json = read_json(&self.parts, path)?;
        let list = json["components"].as_array().into_iter().flatten();
        Ok(list.filter_map(|c| Some((c["name"].as_str()?.to_string(), c.clone()))).collect())
    }

    /// The icons that its components draw by name. One whose drawing is not in the kit is null.
    fn icons(&self) -> Result<Map<String, Value>, String> {
        let path = self.parts.components.as_ref().map_or("", |c| &c.catalog);
        let json = read_json(&self.parts, path)?;
        let listed = json["icons"].as_array().into_iter().flatten().filter_map(Value::as_str);
        let drawings: BTreeMap<_, _> = crate::specimen::icons(&self.parts).into_iter().collect();
        Ok(listed.map(|name| (name.to_string(), json!(drawings.get(name)))).collect())
    }

    pub(crate) fn bundle(&self) -> Result<Value, String> {
        let (kit, parts) = (&self.kit, &self.parts);
        let Some(built) = &parts.components else { return Err(missing(parts, "dist/kit.js")) };
        let tokens = self.tokens();
        let inlined = |kit: &Kit, path: &str| {
            let folder = Path::new(path).parent().unwrap_or(Path::new(""));
            read(kit, path).map(|css| inline_urls(&css, |url| data_url(kit, folder, url)))
        };
        let plain = plain_styles(&built.styles);
        // One stylesheet may have that name and hold the tokens too.
        let apart = plain != built.styles && kit.file(&plain).is_some();
        // A kit that is being made shows its tokens as they are now, not as they were last built.
        let live = kit.source == KitSource::Local;
        let css = if self.borrows() || (live && apart) {
            // The kit's own fonts and tokens, then the components without the look they came with.
            let own = kit.stylesheet(&tokens, |path| path.to_string());
            let own = inline_urls(&own, |url| data_url(kit, Path::new(""), url));
            let plain = inlined(parts, &plain)?;
            let lent = if self.borrows() { self.lent_fonts(&tokens) } else { String::new() };
            format!("{lent}{own}\n{plain}")
        } else {
            let mut css = inlined(parts, &built.styles)?;
            if live {
                // Its styles hold the tokens they were built with, so the ones of now come after.
                let look = Kit { fonts: vec![], ..kit.clone() };
                css = format!("{css}\n{}", look.stylesheet(&tokens, |path| path.to_string()));
            }
            css
        };
        Ok(json!({
            "id": kit.id,
            "name": kit.label,
            "version": kit.version,
            "module": read(parts, &built.module)?,
            "css": themed_parts(&tokens) + &css,
            "tokens": { "light": tokens.light, "dark": tokens.dark, "base": tokens.base },
            "components": self.catalog()?,
            "icons": self.icons()?,
        }))
    }
}

/// Rules that give a part of an artboard the other theme: `data-theme` on an element inside it. They
/// come first and in a layer of their own, so what a component says about itself wins. A wireframe is
/// grey in either theme.
fn themed_parts(tokens: &Tokens) -> String {
    let (light, dark) = (css_variables(&tokens.light), css_variables(&tokens.dark));
    // A shadow, say, that only the dark theme changes goes back to what both themes share.
    let shared = css_variables(&tokens.base);
    let shared = shared.iter().filter(|(name, _)| dark.iter().any(|(changed, _)| changed == name));
    let rule = |theme: &str, variables: Vec<&(String, String)>| {
        let lines: String =
            variables.iter().map(|(name, value)| format!("{name}:{value};")).collect();
        format!(
            ":root:not([data-fidelity='wireframe']) [data-theme=\"{theme}\"]:not([data-fidelity='wireframe'],[data-fidelity='wireframe'] *){{{lines}color-scheme:{theme};color:var(--color-text)}}\n"
        )
    };
    format!(
        "@layer part-theme{{\n{}{}}}\n",
        rule("light", shared.chain(&light).collect()),
        rule("dark", dark.iter().collect())
    )
}

/// Take from `from` each token that `set`, a kit's own file, has a value for.
fn lay_over(to: &mut Value, from: &Value, set: &Value) {
    let (Value::Object(to), Value::Object(set)) = (to, set) else { return };
    for (key, node) in set.iter().filter(|(key, _)| !key.starts_with('$')) {
        let Some(from) = from.get(key) else { continue };
        if node.get("$value").is_some() {
            to.insert(key.clone(), from.clone());
        } else {
            lay_over(to.entry(key.clone()).or_insert_with(|| json!({})), from, node);
        }
    }
}

/// A file of the kit named in its stylesheet, as a `data:` URL.
fn data_url(kit: &Kit, folder: &Path, url: &str) -> Option<String> {
    let url = url.split(['?', '#']).next()?;
    // `../fonts/a.woff2` beside `dist/kit.css` is `fonts/a.woff2` in the kit.
    let mut parts: Vec<&str> = folder.to_str()?.split('/').filter(|p| !p.is_empty()).collect();
    for part in url.split('/') {
        match part {
            "." | "" => {}
            ".." => drop(parts.pop()?),
            part => parts.push(part),
        }
    }
    let file = kit.file(&parts.join("/"))?;
    let bytes = std::fs::read(&file).ok()?;
    Some(format!("data:{};base64,{}", media_type(&file)?, STANDARD.encode(bytes)))
}

/// Replace what each `url(…)` names with what `find` gives for it. One it gives nothing for, or
/// that is a `data:` URL already, stays as it is.
fn inline_urls(css: &str, find: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(at) = rest.find("url(") {
        let (before, after) = rest.split_at(at + 4);
        out.push_str(before);
        let inner = after.trim_start();
        let quote = inner.chars().next().filter(|c| matches!(c, '"' | '\''));
        let start = after.len() - inner.len() + quote.map_or(0, char::len_utf8);
        let Some(length) = after[start..].find(quote.unwrap_or(')')) else {
            rest = after;
            continue;
        };
        let url = after[start..start + length].trim();
        let there = (!url.starts_with("data:") && !url.starts_with('#')).then(|| find(url));
        match there.flatten() {
            Some(data) => {
                out.push('"');
                out.push_str(&data);
                out.push('"');
            }
            None => out.push_str(&after[..start + length + quote.map_or(0, char::len_utf8)]),
        }
        rest = &after[start + length + quote.map_or(0, char::len_utf8)..];
    }
    out.push_str(rest);
    out
}

/// The type of a picture, font, sound or film by its name.
pub fn media_type(file: &Path) -> Option<&'static str> {
    Some(match file.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::inline_urls;

    #[test]
    fn urls_in_a_stylesheet_are_replaced_where_the_file_is_there() {
        let css = r#"a{src:url("f/a.woff2") format("woff2"),url( 'f/b.woff2' )}b{mask:url(#m)}c{x:url(data:a;b)}d{y:url(gone.png)}"#;
        let out = inline_urls(css, |url| url.starts_with("f/").then(|| format!("data:{url}")));
        assert_eq!(
            out,
            r#"a{src:url("data:f/a.woff2") format("woff2"),url("data:f/b.woff2" )}b{mask:url(#m)}c{x:url(data:a;b)}d{y:url(gone.png)}"#
        );
        assert_eq!(inline_urls("a{b:url(", |_| None), "a{b:url(");
    }
}
