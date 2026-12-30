//! Reading the values that code gives to CSS properties.

use serde_json::Value;

use crate::color::Color;

/// `paddingTop` as `padding-top`, and `WebkitTextFillColor` with its dash in front.
pub fn kebab(name: &str) -> String {
    if name.starts_with("--") {
        return name.into();
    }
    let mut out = String::with_capacity(name.len() + 2);
    for c in name.chars() {
        if c.is_ascii_uppercase() {
            out.push('-');
        }
        out.push(c.to_ascii_lowercase());
    }
    if out.starts_with("ms-") { format!("-{out}") } else { out }
}

/// Whether a rule about one property is about this one as well: `padding` covers `padding-top`,
/// `gap` covers `row-gap`, and `border-radius` covers each corner.
pub fn covers(rule: &str, property: &str) -> bool {
    let longer = |p: &str| p.strip_prefix(rule).is_some_and(|rest| rest.starts_with('-'));
    let corner = || {
        let (Some(first), Some(last)) = (rule.split('-').next(), rule.split_once('-')) else {
            return false;
        };
        last.1 == "radius" && property.starts_with(first) && property.ends_with("-radius")
    };
    property == rule
        || longer(property)
        || (rule == "gap" && property.ends_with("-gap"))
        || corner()
}

/// Whether a colour's name in this property's value means the colour.
pub fn takes_color(property: &str) -> bool {
    property.ends_with("color")
        || matches!(property, "fill" | "stroke" | "box-shadow" | "text-shadow" | "column-rule")
        || ["background", "border", "outline", "text-decoration"]
            .iter()
            .any(|p| property.starts_with(p))
}

/// The pieces of a value between spaces, commas and slashes that are not inside brackets or quotes.
pub fn pieces(value: &str) -> Vec<&str> {
    let (mut out, mut from, mut depth, mut quote) = (vec![], 0, 0usize, None);
    for (at, c) in value.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '(' | '{') => depth += 1,
            (None, ')' | '}') => depth = depth.saturating_sub(1),
            (None, ' ' | '\n' | '\t' | ',' | '/') if depth == 0 => {
                out.push(&value[from..at]);
                from = at + 1;
            }
            _ => {}
        }
    }
    out.push(&value[from..]);
    out.retain(|p| !p.is_empty());
    out
}

/// A value from a style object as React writes it: a bare number is in pixels, but for the properties
/// that count something.
pub fn written(property: &str, value: &Value) -> Option<String> {
    const COUNTS: [&str; 7] =
        ["font-weight", "line-height", "opacity", "z-index", "order", "zoom", "column-count"];
    match value {
        Value::String(text) => Some(text.trim().into()),
        Value::Number(n) if COUNTS.contains(&property) || property.starts_with("flex") => {
            Some(n.to_string())
        }
        Value::Number(n) => Some(format!("{n}px")),
        _ => None,
    }
}

/// A length in CSS pixels, when it does not depend on what is around it.
pub fn pixels(value: &str) -> Option<f64> {
    let value = value.trim();
    let of = |unit: &str| value.strip_suffix(unit)?.trim().parse::<f64>().ok();
    of("px")
        .or_else(|| Some(of("rem")? * 16.0))
        .or_else(|| value.parse().ok().filter(|n| *n == 0.0))
}

const COLOR_FUNCTIONS: [&str; 11] =
    ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "device-cmyk"];

/// The colours written out in a value: hex, functions such as `rgb()` and, with `names`, `red`. One
/// made from a variable is not written out.
pub fn raw_colors(value: &str, names: bool) -> Vec<&str> {
    let word = |c: char| c.is_alphanumeric() || c == '-' || c == '_';
    let mut out = vec![];
    let mut at = 0;
    while let Some(c) = value[at..].chars().next() {
        let rest = &value[at..];
        let next = at + c.len_utf8();
        at = if c == '"' || c == '\'' {
            value[next..].find(c).map_or(value.len(), |end| next + end + 1)
        } else if c == '#' {
            let end = rest[1..].find(|c| !word(c)).map_or(value.len(), |end| next + end);
            if Color::parse(&value[at..end]).is_some() {
                out.push(&value[at..end]);
            }
            end
        } else if word(c) {
            let end = rest.find(|c| !word(c)).map_or(value.len(), |end| at + end);
            let name = value[at..end].to_ascii_lowercase();
            let called = value[end..].starts_with('(');
            if called && (name == "url" || COLOR_FUNCTIONS.contains(&name.as_str())) {
                let close = value[end..].find(')').map_or(value.len(), |close| end + close + 1);
                let inside = &value[end..close];
                if name != "url" && !["var(", "${}", "calc("].iter().any(|p| inside.contains(p)) {
                    out.push(&value[at..close]);
                }
                close
            } else {
                if names && !called && name != "transparent" && Color::parse(&name).is_some() {
                    out.push(&value[at..end]);
                }
                end
            }
        } else {
            next
        };
    }
    out
}

/// The names of the variables a value takes, without their dashes.
pub fn variables(value: &str) -> impl Iterator<Item = &str> {
    value.split("var(").skip(1).filter_map(|rest| {
        let name = rest.trim_start().strip_prefix("--")?;
        let end = name.find(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_'));
        Some(&name[..end.unwrap_or(name.len())])
    })
}

/// The variables that a stylesheet sets or knows, without their dashes.
pub fn set_in(sheet: &str) -> std::collections::BTreeSet<String> {
    let set = declarations(sheet).into_iter().map(|(name, _)| name);
    let set = set.filter_map(|name| name.strip_prefix("--").map(String::from));
    // What a component takes from whoever uses it is not the kit's to set.
    set.chain(variables(sheet).map(String::from)).collect()
}

/// Whether `value` says what stands in for a variable that is not there.
pub fn has_fallback(value: &str, name: &str) -> bool {
    value.split(&format!("--{name}")).skip(1).any(|rest| rest.trim_start().starts_with(','))
}

/// The declarations in a stylesheet, whatever they are nested in.
pub fn declarations(sheet: &str) -> Vec<(String, String)> {
    let mut text = String::with_capacity(sheet.len());
    let mut rest = sheet;
    while let Some(start) = rest.find("/*") {
        text.push_str(&rest[..start]);
        rest = rest[start..].find("*/").map_or("", |end| &rest[start + end + 2..]);
    }
    text.push_str(rest);
    // `${}` is something the code works out, not a block.
    let text = text.replace("${}", "\u{0}");
    let mut out = vec![];
    let mut from = 0;
    for (at, c) in text.char_indices().chain([(text.len(), ';')]) {
        match c {
            // What stands before a brace is a selector, even with a colon in it.
            '{' => from = at + 1,
            ';' | '}' => {
                if let Some((name, value)) = text[from..at].split_once(':') {
                    // A variable is another one in capitals, and a property is not.
                    let name = match name.trim() {
                        name if name.starts_with("--") => name.to_string(),
                        name => name.to_ascii_lowercase(),
                    };
                    let value = value.trim().trim_end_matches("!important").trim_end();
                    out.push((name, value.replace('\u{0}', "${}")));
                }
                from = (at + 1).min(text.len());
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn properties_cover_their_longer_forms() {
        assert_eq!(kebab("WebkitBackgroundClip"), "-webkit-background-clip");
        assert_eq!(kebab("paddingInlineStart"), "padding-inline-start");
        for (rule, property) in [
            ("padding", "padding-inline"),
            ("gap", "column-gap"),
            ("border-radius", "border-top-left-radius"),
            ("border-left", "border-left-width"),
        ] {
            assert!(covers(rule, property), "{rule} {property}");
        }
        for (rule, property) in
            [("font-size", "font-size-adjusted"), ("margin", "margins"), ("gap", "gaps")]
        {
            assert_eq!(covers(rule, property), rule == "font-size", "{rule} {property}");
        }
        assert!(!covers("border-radius", "border-top-width"));
    }

    #[test]
    fn colours_written_out_are_found_and_variables_are_not() {
        for (value, expected) in [
            ("1px solid #abc", vec!["#abc"]),
            ("linear-gradient(90deg, RED, rgb(0 0 0 / 0.5) 20%)", vec!["RED", "rgb(0 0 0 / 0.5)"]),
            ("color-mix(in srgb, var(--color-red) 20%, transparent)", vec![]),
            ("rgb(var(--x) / 0.2) url(#fff) url('a red.png') \"red\"", vec![]),
            ("var(--color-text, #111)", vec!["#111"]),
            ("bg-[#ff0000]", vec!["#ff0000"]),
            ("#12345 #é red-ish", vec![]),
        ] {
            assert_eq!(raw_colors(value, true), expected, "{value}");
        }
        assert_eq!(raw_colors("red #f00", false), ["#f00"]);
    }

    #[test]
    fn values_and_sheets_come_apart() {
        assert_eq!(
            pieces("0 calc(1px + 2px)/var(--a, b), 'c d'"),
            ["0", "calc(1px + 2px)", "var(--a, b)", "'c d'"]
        );
        assert_eq!(pixels("0.75rem"), Some(12.0));
        assert_eq!(pixels("50%"), None);
        assert_eq!(
            variables("var(--a) var( --b-1, var(--c))").collect::<Vec<_>>(),
            ["a", "b-1", "c"]
        );
        let sheet = "/* x: y */ a:hover { color: #fff !important; @media (min-width: 1px) { b { gap: ${}px } } }";
        let expected = [("color", "#fff"), ("gap", "${}px")];
        let names = declarations("COLOR: x; --rowTint: y").into_iter().map(|(name, _)| name);
        assert_eq!(names.collect::<Vec<_>>(), ["color", "--rowTint"]);
        assert_eq!(declarations(sheet), expected.map(|(a, b)| (a.to_string(), b.to_string())));
        assert_eq!(declarations("color: red"), [("color".to_string(), "red".to_string())]);
    }
}
