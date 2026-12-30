//! The libraries an artboard may import besides React and its kit: motion, and 3D. The canvas page is
//! built with one module for each, in `libs/`, and `canvas/libs/libraries.json` names them for both.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::LazyLock;

use app_code::Bundle;
use serde::Deserialize;

#[derive(Deserialize)]
struct Library {
    file: String,
    /// The libraries it imports itself.
    needs: Vec<String>,
}

static LIBRARIES: LazyLock<BTreeMap<String, Library>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../canvas/libs/libraries.json"))
        .expect("the list of libraries is part of this program")
});

/// `three` in the renderer, and what it has there in place of the parts that need a graphics card.
const THREE_WITHOUT_A_CARD: &str = include_str!("../../../canvas/libs/look/three.js");
const THREE_CARD: &str = include_str!("../../../canvas/libs/look/three-card.js");

pub(crate) fn is_library(name: &str) -> bool {
    LIBRARIES.contains_key(name)
}

/// The package a library is part of, and the version the canvas has.
pub(crate) fn package(library: &str) -> Option<(&'static str, &'static str)> {
    static MADE_WITH: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
        let mut page: serde_json::Value =
            serde_json::from_str(include_str!("../../../canvas/package.json"))
                .expect("the page's package.json is part of this program");
        serde_json::from_value(page["dependencies"].take()).expect("each package has its version")
    });
    let name = library.split('/').next()?;
    let (name, version) = MADE_WITH.get_key_value(name).filter(|_| is_library(library))?;
    Some((name, version))
}

/// The names an artboard can import, for a message.
pub(crate) fn names() -> impl Iterator<Item = &'static str> {
    LIBRARIES.keys().map(String::as_str)
}

/// The code of the libraries among `imports` and of those they need, by name. `web` is the built page.
pub(crate) fn code<'a>(
    web: Option<&Path>,
    imports: impl IntoIterator<Item = &'a str>,
) -> Result<BTreeMap<String, String>, String> {
    let mut code = BTreeMap::new();
    let mut wanted: Vec<&str> = imports.into_iter().collect();
    while let Some(name) = wanted.pop() {
        let Some((name, library)) = LIBRARIES.get_key_value(name) else { continue };
        if code.contains_key(name) {
            continue;
        }
        let file = web.map(|web| web.join("libs").join(&library.file));
        let text = file.and_then(|file| std::fs::read_to_string(file).ok());
        code.insert(name.clone(), text.ok_or(format!("This build does not have `{name}`."))?);
        wanted.extend(library.needs.iter().map(String::as_str));
    }
    Ok(code)
}

/// The same for the renderer without a browser, which has no graphics card either: a 3D scene is set
/// up as usual, and its canvas stays empty. `app` has components of the app, which can bring a `three` of
/// their own.
pub(crate) fn code_for_look<'a>(
    web: Option<&Path>,
    imports: impl IntoIterator<Item = &'a str>,
    app: Option<&Bundle>,
) -> Result<BTreeMap<String, String>, String> {
    let mut code = code(web, imports)?;
    if let Some(three) = code.remove("three") {
        code.insert("three:whole".into(), three);
        code.insert("three".into(), THREE_WITHOUT_A_CARD.into());
        code.insert(app_code::THREE_CARD.into(), THREE_CARD.into());
    }
    if let Some(app) = app {
        if app.has_three() {
            code.insert(app_code::THREE_CARD.into(), THREE_CARD.into());
        }
        code.extend(app.modules());
    }
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::{code, code_for_look, is_library};

    #[test]
    fn a_library_comes_with_what_it_needs() {
        let web = tempfile::tempdir().unwrap();
        std::fs::create_dir(web.path().join("libs")).unwrap();
        for file in ["three.js", "three-orbit-controls.js"] {
            std::fs::write(web.path().join("libs").join(file), file).unwrap();
        }
        let orbit = "three/addons/controls/OrbitControls.js";
        let got = code(Some(web.path()), ["react", orbit]).unwrap();
        assert_eq!(got.keys().collect::<Vec<_>>(), ["three", orbit]);
        assert_eq!(got["three"], "three.js");

        let look = code_for_look(Some(web.path()), [orbit], None).unwrap();
        assert_eq!(look["three:whole"], "three.js");
        assert!(look["three"].contains("three:whole"));
        assert!(look["three:card"].contains("class WebGLRenderer"));
        assert!(code_for_look(Some(web.path()), ["react"], None).unwrap().is_empty());

        assert!(code(Some(web.path()), ["motion/react"]).is_err());
        assert!(code(None, ["three"]).is_err());
        assert!(!is_library("three/addons/loaders/GLTFLoader.js"));
    }
}
