//! The components of a kit that a person can insert by hand, and the code that is put in. The page has the
//! same rules (`canvas/src/insertable.ts`), and draws their pictures.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

/// A component as it is put on an artboard.
#[derive(Clone, Debug)]
pub struct Piece {
    /// One element, as JSX.
    code: String,
    /// Whether it draws an element of its own.
    element: bool,
}

/// Those of a catalog that can be inserted, by name. One without `insert` can be when it stands on its own
/// and needs nothing said. A kit says `false` for one that is not for that.
pub fn pieces(catalog: &Map<String, Value>) -> BTreeMap<String, Piece> {
    let one = |(name, listed): (&String, &Value)| {
        let insert = &listed["insert"];
        if insert == false {
            return None;
        }
        let mut props = listed["props"].as_object().into_iter().flat_map(Map::values);
        let alone = listed["partOf"].is_null()
            && listed["element"] != false
            && !props.any(|prop| prop["required"] == true);
        let code = match insert["code"].as_str() {
            Some(code) => code.to_string(),
            None if alone => format!("<{name} />"),
            None => return None,
        };
        let piece = Piece { code, element: listed["element"] != false };
        Some((name.clone(), piece))
    };
    catalog.iter().filter_map(one).collect()
}

impl Piece {
    /// Its code cut up at the names of components: what is before each, and the name.
    fn cut(&self) -> (Vec<(&str, &str)>, &str) {
        let (mut out, mut rest) = (Vec::new(), self.code.as_str());
        let mut from = 0;
        while let Some(at) = rest[from..].find('<').map(|at| from + at + 1) {
            let start = at + usize::from(rest[at..].starts_with('/'));
            let name = rest[start..].split(|c: char| !c.is_ascii_alphanumeric()).next();
            let name = name.unwrap_or_default();
            if name.starts_with(|c: char| c.is_ascii_uppercase()) {
                out.push((&rest[..start], name));
                rest = &rest[start + name.len()..];
                from = 0;
            } else {
                from = start;
            }
        }
        (out, rest)
    }

    /// The components it is made of, each once.
    pub fn parts(&self) -> Vec<String> {
        let mut parts: Vec<String> = Vec::new();
        for (_, name) in self.cut().0 {
            if !parts.iter().any(|part| part == name) {
                parts.push(name.into());
            }
        }
        parts
    }

    /// Its code, with the components under the names they have there. One that draws no element of its
    /// own is in a box, so that there is something to pick and to move.
    pub fn jsx(&self, called: &BTreeMap<String, String>) -> String {
        let (cut, rest) = self.cut();
        let mut code = String::new();
        for (before, name) in cut {
            code += before;
            code += called.get(name).map_or(name, String::as_str);
        }
        code += rest;
        match self.element {
            true => code,
            false => format!("<div>\n  {}\n</div>", code.replace('\n', "\n  ")),
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn only_what_stands_on_its_own_can_be_inserted() {
        let catalog = json!({
            "Tag": { "props": { "tone": { "type": "string" } } },
            "Chart": { "props": { "data": { "type": "any", "required": true } } },
            "Menu": { "element": false },
            "MenuItem": { "partOf": "Menu" },
            "Screen": { "insert": false },
            "Bar": { "insert": { "code": "<Bar>\n  <b>1 < 2</b>\n  <Tag />\n</Bar>" } },
        });
        let all = pieces(catalog.as_object().unwrap());
        assert_eq!(all.keys().collect::<Vec<_>>(), ["Bar", "Tag"]);
        assert_eq!(all["Tag"].jsx(&BTreeMap::new()), "<Tag />");
        assert_eq!(all["Bar"].parts(), ["Bar", "Tag"]);
        let called = BTreeMap::from([("Tag".to_string(), "Tag2".to_string())]);
        assert_eq!(all["Bar"].jsx(&called), "<Bar>\n  <b>1 < 2</b>\n  <Tag2 />\n</Bar>");
    }
}
