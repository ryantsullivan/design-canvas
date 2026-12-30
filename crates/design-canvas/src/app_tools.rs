//! The components of the app that a design is for: Claude's tool to find them, and the module that a
//! frame loads them from. `crates/app-code` reads the app.

use canvas_engine::tools::arg_opt_str;
use canvas_engine::{ToolError, ToolSpec};
use serde_json::{Value, json};

use crate::module::DesignModule;
use crate::store::inside;
use crate::tools::{blocking, err};

/// The most components in one answer.
const MOST: usize = 40;

pub fn specs() -> Vec<ToolSpec> {
    vec![
        ToolSpec::new(
            "find_components",
            "Find the React components that the project's own app has, to use them in a design as they are instead of drawing them again. Answers with the best matches first: the `import` line for an artboard, the props, and the `problem` of one that cannot be drawn. `stylesheets` are those of the whole app: when a component looks bare, import the right one in the artboard too, as `import '@repo/src/app.css';`. A component is used, never copied or changed.",
            json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Words from the name, the file or the comment of a component, such as `status badge`. All of them when missing." },
                    "folder": { "type": "string", "description": "Where to look, relative to the project, such as `apps/web/src`. The whole project when missing." }
                }
            }),
        )
        .read_only(),
    ]
}

impl DesignModule {
    pub(crate) async fn find_components(&self, args: &Value) -> Result<Value, ToolError> {
        let query = arg_opt_str(args, "query").unwrap_or_default().to_string();
        let given = arg_opt_str(args, "folder").unwrap_or(".").trim_start_matches("./").to_string();
        let root = self.root.clone();
        let folder = if matches!(&*given, "" | ".") { root.clone() } else { root.join(&given) };
        blocking(move || {
            if !inside(&root, &folder) {
                return err(format!("`{given}` leads outside the project."));
            }
            if !folder.is_dir() {
                return err(format!("There is no folder `{given}` in this project."));
            }
            let found = app_code::find(&root, &folder, &query, MOST);
            let mut out =
                serde_json::to_value(&found).map_err(|e| ToolError::new(e.to_string()))?;
            if found.total > found.components.len() {
                out["more"] = json!(format!(
                    "{} of {} are listed. Give a `query` or a `folder` to see others.",
                    found.components.len(),
                    found.total
                ));
            }
            Ok(out)
        })
        .await?
    }
}
