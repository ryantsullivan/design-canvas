//! Which file an import of the app means: as its `tsconfig.json`, its packages and the usual build
//! tools say, and never one outside the project.

use std::path::{Path, PathBuf};

use oxc_resolver::{ResolveError, ResolveOptions, TsconfigDiscovery};

use super::{As, standins};

/// Where an import leads.
#[derive(Debug, PartialEq, Eq)]
pub enum To {
    File(PathBuf, As),
    /// The package says there is nothing here in a browser.
    Nothing,
    /// A part of Node.js, which a browser has not. Most code that asks for one never uses it there.
    Node(String),
}

pub struct Resolver {
    /// The project, with every link followed.
    root: PathBuf,
    /// In the order they are tried: as `require` finds packages, which are most often one file then,
    /// and as `import` does. Then the same without `tsconfig.json`, in case that cannot be read.
    ways: Vec<oxc_resolver::Resolver>,
    /// The same for stylesheets, which packages have fields of their own for.
    styles: Vec<oxc_resolver::Resolver>,
}

impl Resolver {
    pub fn new(root: &Path) -> Self {
        let words = |list: &[&str]| list.iter().map(ToString::to_string).collect::<Vec<_>>();
        let options = |condition: &str, tsconfig| ResolveOptions {
            tsconfig,
            alias_fields: vec![words(&["browser"])],
            condition_names: words(&["browser", "production", condition, "default"]),
            extensions: words(&[
                ".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".mts", ".cts", ".json",
            ]),
            extension_alias: vec![
                (".js".into(), words(&[".ts", ".tsx", ".js"])),
                (".jsx".into(), words(&[".tsx", ".jsx"])),
                (".mjs".into(), words(&[".mts", ".mjs"])),
                (".cjs".into(), words(&[".cts", ".cjs"])),
            ],
            main_fields: words(&["browser", "main", "module"]),
            builtin_modules: true,
            ..Default::default()
        };
        let first = oxc_resolver::Resolver::new(options("require", Some(TsconfigDiscovery::Auto)));
        let rest = [
            options("import", Some(TsconfigDiscovery::Auto)),
            options("require", None),
            options("import", None),
        ];
        let mut ways: Vec<_> = rest.into_iter().map(|o| first.clone_with_options(o)).collect();
        ways.insert(0, first);
        let style = |tsconfig| ResolveOptions {
            condition_names: words(&["style", "sass", "browser", "production", "default"]),
            extensions: words(&[".css", ".pcss", ".scss", ".sass"]),
            main_fields: words(&["style", "sass", "main"]),
            tsconfig,
            ..Default::default()
        };
        let styles = [Some(TsconfigDiscovery::Auto), None];
        let styles = styles.map(|tsconfig| ways[0].clone_with_options(style(tsconfig))).into();
        Self { root: root.to_path_buf(), ways, styles }
    }

    /// The stylesheet that `name` means in `from`: one beside it, or one of a package or an alias.
    pub fn style(&self, from: &Path, name: &str) -> Option<PathBuf> {
        let name = name.trim_start_matches('~');
        // Aliases count only for code that `tsconfig.json` is about, so ask as code beside it would.
        let from = &from.with_extension("ts");
        let beside = format!("./{}", name.trim_start_matches("./"));
        let names = if name.starts_with("../") { vec![name] } else { vec![&*beside, name] };
        let mut tries =
            names.iter().flat_map(|name| self.styles.iter().map(move |way| (way, *name)));
        let found = tries.find_map(|(way, name)| {
            let found = way.resolve_file(from, name).ok()?;
            super::style::is_sheet(found.path()).then(|| found.path().to_path_buf())
        });
        let found = found.or_else(|| self.path(from, name).filter(|path| path.is_file()));
        found.and_then(|file| self.inside(&file)).filter(|file| super::style::is_sheet(file))
    }

    /// Where `name` is, a file or a folder: from the source of the app, or in an installed package.
    pub fn path(&self, from: &Path, name: &str) -> Option<PathBuf> {
        let folders = || from.ancestors().skip(1).take_while(|f| f.starts_with(&self.root));
        if let Some(rest) = name.strip_prefix("@/").or_else(|| name.strip_prefix("~/")) {
            let starts = |f: &Path| ["src", "app", "."].map(|start| f.join(start).join(rest));
            return folders().flat_map(starts).find(|path| path.exists());
        }
        let name = name.trim_start_matches('~');
        folders().map(|f| f.join("node_modules").join(name)).find(|path| path.exists())
    }

    /// The file that `@repo/<path>` names.
    pub fn entry(&self, path: &str) -> Result<PathBuf, String> {
        let from = self.root.join("artboard.tsx");
        match self.find(&from, &format!("./{path}")) {
            Ok(To::File(file, _)) => Ok(file),
            Ok(_) => Err(format!("There is nothing for a browser in `{path}`.")),
            Err(_) if !self.root.join(path).exists() => {
                Err(format!("There is no file `{path}` in this project."))
            }
            Err(why) => Err(why),
        }
    }

    /// The file that `name` means in `from`.
    pub fn resolve(&self, from: &Path, name: &str) -> Result<To, String> {
        if let Some(file) = standins::path(name) {
            return Ok(To::File(file, As::Itself));
        }
        let (plain, how) = match name.split_once('?') {
            Some((plain, "url")) => (plain, As::Address),
            Some((plain, "raw")) => (plain, As::Text),
            Some((plain, "inline")) if super::style::is_sheet(Path::new(plain)) => {
                (plain, As::Styles)
            }
            Some((plain, "react" | "component")) => (plain, As::Drawing),
            Some((plain, _)) => (plain, As::Itself),
            None => (name, As::Itself),
        };
        match self.find(from, plain)? {
            To::File(file, _) => Ok(To::File(file, how)),
            other => Ok(other),
        }
    }

    fn find(&self, from: &Path, name: &str) -> Result<To, String> {
        let mut last = None;
        for way in &self.ways {
            match way.resolve_file(from, name) {
                Ok(found) => return self.found(found.path()),
                Err(ResolveError::Ignored(_)) => return Ok(To::Nothing),
                Err(ResolveError::Builtin { resolved, .. }) => {
                    let plain = resolved.trim_start_matches("node:");
                    // A package can have the same name, such as `events`.
                    let package = way.resolve_file(from, &format!("{plain}/"));
                    return match package {
                        Ok(found) if !name.starts_with("node:") => self.found(found.path()),
                        _ => Ok(To::Node(plain.to_string())),
                    };
                }
                Err(error) => last = Some(error),
            }
        }
        // `@/x` and `~/x`, which a build can be told of in its own settings.
        if let Some(rest) = name.strip_prefix("@/").or_else(|| name.strip_prefix("~/")) {
            let folders = from.ancestors().skip(1).take_while(|f| f.starts_with(&self.root));
            for folder in folders.filter(|f| f.join("package.json").is_file()) {
                for start in ["src", "app", "."] {
                    let path = folder.join(start).join(rest);
                    let way = &self.ways[self.ways.len() - 1];
                    if let Ok(found) = way.resolve_file(from, &path.to_string_lossy()) {
                        return self.found(found.path());
                    }
                }
            }
        }
        let installed = !name.starts_with(['.', '/', '#']) && !name.starts_with("@/");
        Err(match last {
            Some(ResolveError::PackagePathNotExported { .. }) => {
                format!("Its package does not export `{name}`.")
            }
            _ if installed => format!(
                "It needs `{name}`, which is not there. Install the project's packages if they are not."
            ),
            _ => format!("It needs `{name}`, which is not there."),
        })
    }

    fn found(&self, file: &Path) -> Result<To, String> {
        let outside = || "It needs a file that is outside this project.".to_string();
        self.inside(file).map(|real| To::File(real, As::Itself)).ok_or_else(outside)
    }

    /// The other files with settings that a `tsconfig.json` names, to extend them or as its parts. Any
    /// words in it that are the name of such a file count, so its comments and commas do not matter.
    pub fn settings_named_in(&self, file: &Path) -> Vec<PathBuf> {
        let (Ok(text), Some(folder)) = (std::fs::read_to_string(file), file.parent()) else {
            return vec![];
        };
        let named = |name: &str| {
            let beside = name.starts_with('.').then(|| folder.join(name));
            let path = beside.or_else(|| self.path(file, name))?;
            let with_ending = PathBuf::from(format!("{}.json", path.display()));
            let tries = [path.join("tsconfig.json"), with_ending, path];
            let found = tries.into_iter().find(|path| path.is_file())?;
            self.inside(&found).filter(|path| path.extension().is_some_and(|e| e == "json"))
        };
        text.split('"')
            .filter(|name| !name.is_empty() && !name.contains('\n'))
            .filter_map(named)
            .collect()
    }

    /// Where a file really is, if that is in the project, wherever a link leads.
    pub fn inside(&self, file: &Path) -> Option<PathBuf> {
        super::real_path(file).ok().filter(|real| real.starts_with(&self.root))
    }
}
