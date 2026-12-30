//! Tools for tuning a design and trying other directions: tweaks and variants.

use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolSpec};
use canvas_tsx::Edit;
use design_model::{ArtboardKind, GAP};
use serde_json::{Value, json};

use crate::code;
use crate::module::DesignModule;
use crate::suggest::{self, Changes, landing};
use crate::tools::{artboard_schema, check_source, err, no_artboard, path_schema};

/// The most variants one call makes.
const MAX_VARIANTS: usize = 12;

/// Styles that take a length, but in which React leaves a number as it is where it would add `px`
/// to any other.
const PLAIN: [&str; 7] = [
    "lineHeight",
    "flex",
    "columns",
    "strokeWidth",
    "strokeDasharray",
    "strokeDashoffset",
    "tabSize",
];

/// Styles in which a number is a number, and not one of pixels.
const UNITLESS: [&str; 36] = [
    "animationIterationCount",
    "aspectRatio",
    "borderImageOutset",
    "borderImageSlice",
    "borderImageWidth",
    "columnCount",
    "columns",
    "fillOpacity",
    "flex",
    "flexGrow",
    "flexShrink",
    "floodOpacity",
    "fontWeight",
    "gridArea",
    "gridColumn",
    "gridColumnEnd",
    "gridColumnStart",
    "gridRow",
    "gridRowEnd",
    "gridRowStart",
    "lineClamp",
    "lineHeight",
    "opacity",
    "order",
    "orphans",
    "scale",
    "stopOpacity",
    "strokeDasharray",
    "strokeDashoffset",
    "strokeMiterlimit",
    "strokeOpacity",
    "strokeWidth",
    "tabSize",
    "widows",
    "zIndex",
    "zoom",
];

pub fn specs() -> Vec<ToolSpec> {
    vec![
        ToolSpec::new(
            "add_tweak",
            "Give the person a control that changes an artboard live, without asking you again: a slider, a colour, a select or a toggle. Declares the tweak, makes it a prop of the artboard and wires it to the elements in `uses`. A tweak of the same name is replaced. Without `uses`, wire the prop yourself with propose_edit, for example to show or hide a part.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": artboard_schema(),
                    "name": { "type": "string", "description": "The prop's name, such as `rowGap`." },
                    "tweak": {
                        "type": "object",
                        "properties": {
                            "type": { "enum": ["slider", "color", "select", "toggle"] },
                            "label": { "type": "string", "description": "A word or two for the person." },
                            "value": { "description": "What it starts at: how the design looks now." },
                            "min": { "type": "number" },
                            "max": { "type": "number" },
                            "step": { "type": "number" },
                            "unit": { "type": "string", "description": "For a slider: `px`, `%`, `rem` and so on. `px` when missing in a style that takes a length." },
                            "options": { "type": "array", "description": "For a select: the words or numbers to choose from." }
                        },
                        "required": ["type", "value"]
                    },
                    "uses": {
                        "type": "array",
                        "description": "What follows the tweak. Each names an element, and one style property or one prop of it.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "element": { "type": "string", "description": "The element's id, from get_selection or from read_design with `elements`." },
                                "style": { "type": "string", "description": "In camelCase, such as `paddingTop`." },
                                "prop": { "type": "string" }
                            },
                            "required": ["element"]
                        }
                    }
                },
                "required": ["path", "artboard", "name", "tweak"]
            })),
        ),
        ToolSpec::new(
            "make_variants",
            "Put other directions for an artboard on the canvas, in a row beside it and numbered from 1. The artboard itself stays as it is. To mix some (\"mix 2 and 4\"), make one variant with their ids in `mixes`. The answer has the source of every artboard to start from. Then write each variant with write_artboard, so the person sees them come in one by one.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": { "type": "string", "description": "The id of the artboard to explore. For more like a variant, or a mix of some, the variant's own id." },
                    "variants": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": MAX_VARIANTS,
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string", "description": "The direction in a few words, such as `Dense table`." },
                                "source": { "type": "string", "description": "Its TSX. An empty artboard when missing." },
                                "mixes": { "type": "array", "minItems": 2, "items": { "type": "string" }, "description": "The ids of the artboards it is a mix of." }
                            },
                            "required": ["name"]
                        }
                    }
                },
                "required": ["path", "artboard", "variants"]
            })),
        ),
    ]
}

impl DesignModule {
    pub(crate) fn add_tweak(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let (id, name) = (arg_str(args, "artboard")?, arg_str(args, "name")?);
        let Some(tweak) = args.get("tweak").and_then(Value::as_object) else {
            return err("`tweak` is an object with a `type` and a `value`.");
        };
        if let Some(why) = code::tweak_problem(name, &json!(tweak)) {
            return err(format!("The canvas cannot make a control of this tweak: {why}."));
        }
        let mut tweak = tweak.clone();
        let uses: Vec<&Value> =
            args.get("uses").and_then(Value::as_array).into_iter().flatten().collect();
        // A number in such a style is one of pixels, and the field says so.
        let long = |used: &&Value| {
            arg_opt_str(used, "style")
                .is_some_and(|s| !UNITLESS.contains(&s) && !s.starts_with("--"))
        };
        if tweak["type"] == "slider" && !uses.is_empty() && uses.iter().all(long) {
            tweak.entry("unit").or_insert_with(|| json!("px"));
        }
        let unit = tweak.get("unit").and_then(Value::as_str);
        let mut edits = vec![Edit::AddTweak { name: name.into(), tweak: tweak.clone() }];
        for used in uses {
            let style = arg_opt_str(used, "style").map(String::from);
            let pixels =
                style.as_deref().is_some_and(|s| !s.starts_with("--") && !PLAIN.contains(&s));
            edits.push(Edit::UseTweak {
                id: arg_str(used, "element")?.into(),
                tweak: name.into(),
                unit: unit.filter(|u| style.is_some() && !(pixels && *u == "px")).map(String::from),
                style,
                prop: arg_opt_str(used, "prop").map(String::from),
            });
        }
        self.land(live, args, Changes::Code(id), |design, _| {
            if design.manifest.artboard(id).is_none() {
                return Err(no_artboard(&design.manifest, id));
            }
            let now = &design.sources.get(id).cloned().unwrap_or_default();
            let edited = code::edit(id, now, &edits).map_err(|why| {
                let message = why["message"].as_str().unwrap_or_default();
                ToolError::new(format!("Nothing changed. {message}"))
            })?;
            check_source(&edited.source)?;
            design.sources.insert(id.into(), edited.source.clone());
            Ok(self.changed(id, now, &edited.source))
        })
    }

    pub(crate) fn make_variants(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let id = arg_str(args, "artboard")?;
        let variants = args.get("variants").and_then(Value::as_array);
        let Some(variants) = variants.filter(|v| (1..=MAX_VARIANTS).contains(&v.len())) else {
            return err(format!(
                "`variants` is a list of 1 to {MAX_VARIANTS} directions, each with a `name`."
            ));
        };
        // A variant can also be of one that is only suggested.
        let (design, _) = suggest::with_own(&self.design(live)?);
        let Some(from) = design.manifest.artboard(id) else {
            return Err(no_artboard(&design.manifest, id));
        };
        // One row for each artboard: a variant of a variant is one more direction for the first.
        let of = match (&from.kind, &from.of) {
            (ArtboardKind::Variant, Some(of)) => of.clone(),
            _ => id.to_string(),
        };
        // Placed as one block, so they all end up in the same row.
        let count = variants.len() as f64;
        let (x, y) = design.manifest.free_place(
            &ArtboardKind::Variant,
            Some(&of),
            count * from.width + (count - 1.0) * GAP,
            from.height,
        );
        let mut start = vec![id];
        let mut artboards = Vec::new();
        for variant in variants {
            let mut board = json!({
                "name": arg_str(variant, "name")?, "kind": "variant", "of": of,
                "x": x + artboards.len() as f64 * (from.width + GAP), "y": y,
                "width": from.width, "height": from.height, "fidelity": from.fidelity,
            });
            if let Some(source) = arg_opt_str(variant, "source") {
                board["source"] = json!(source);
            }
            if let Some(mixes) = variant.get("mixes") {
                let mixes: Vec<&str> =
                    mixes.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
                if let Some(id) = mixes.iter().find(|id| design.manifest.artboard(id).is_none()) {
                    return Err(no_artboard(&design.manifest, id));
                }
                start.extend(&mixes);
                board["mixes"] = json!(mixes);
            }
            artboards.push(board);
        }
        let mut adding = args.clone();
        adding["artboards"] = json!(artboards);
        let mut out = self.add(path, live, &adding)?;
        let mut sources = serde_json::Map::new();
        for id in start {
            if let Some(source) = design.sources.get(id) {
                sources.insert(id.into(), json!({ "version": self.saw(source), "source": source }));
            }
        }
        out["start_from"] = json!(sources);
        let after = suggest::with_own(&self.design(live)?).0.manifest;
        for added in out["added"].as_array_mut().into_iter().flatten() {
            let number = added["id"].as_str().and_then(|id| after.variant_number(id));
            added["number"] = json!(number);
        }
        Ok(out)
    }
}
