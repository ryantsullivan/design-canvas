//! The review state of a design and its decision log, for Claude's tool. The person sets both in the
//! canvas, which writes them into the live design itself.

use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolSpec};
use design_model::{AI, Decision, EditMode, Extra, Review, ReviewState, now_past};
use serde_json::{Value, json};

use crate::live::Design;
use crate::module::DesignModule;
use crate::tools::{err, path_schema};

/// The most characters of a decision.
const LONGEST: usize = 2000;

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "set_review_state",
        "Move a design between draft, in-review and approved, or record a decision about it, or both. Only when the person asks for it: a review is theirs to begin and to end. Each change is in the decision log with the day and who made it. Once a design has left draft, your changes to it are suggestions unless its mode is `direct`.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "state": { "enum": ["draft", "in-review", "approved"] },
                "decision": { "type": "string", "description": "What was decided, in a sentence, such as `Ship the calm list first`." }
            },
            "required": ["path"]
        }),
    )]
}

/// What the log says of a new state when nothing else was said.
pub(crate) fn says(state: &ReviewState) -> &'static str {
    match state {
        ReviewState::InReview => "Sent for review",
        ReviewState::Approved => "Approved",
        _ => "Back to draft",
    }
}

/// The review for the outline: its state, and the latest decisions.
pub(crate) fn outline(review: &Review) -> Value {
    const SHOWN: usize = 20;
    let skip = review.decisions.len().saturating_sub(SHOWN);
    let mut out = json!({ "state": review.state, "decisions": review.decisions[skip..] });
    if skip > 0 {
        out["earlier_decisions"] = json!(skip);
    }
    out
}

impl Design {
    /// Whether nothing Claude changes may land at once.
    pub(crate) fn only_suggests(&self) -> bool {
        match self.manifest.mode {
            EditMode::Direct => false,
            EditMode::Auto => self.review.state != ReviewState::Draft,
            EditMode::Suggest | EditMode::Other(_) => true,
        }
    }
}

impl DesignModule {
    pub(crate) fn set_review_state(
        &self,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let state = match args.get("state") {
            None | Some(Value::Null) => None,
            Some(_) => match arg_str(args, "state")? {
                "draft" => Some(ReviewState::Draft),
                "in-review" => Some(ReviewState::InReview),
                "approved" => Some(ReviewState::Approved),
                _ => return err("`state` is `draft`, `in-review` or `approved`."),
            },
        };
        let said = arg_opt_str(args, "decision").map(str::trim).filter(|d| !d.is_empty());
        if state.is_none() && said.is_none() {
            return err("Give a `state`, a `decision` or both.");
        }
        if said.is_some_and(|d| d.chars().count() > LONGEST) {
            return err("Keep a decision under 2,000 characters.");
        }
        self.change(live, |design| {
            let review = &mut design.review;
            let state = state.filter(|state| *state != review.state);
            let Some(decision) = said.or_else(|| state.as_ref().map(says)) else {
                return Ok(json!({ "review": outline(review), "note": "It was in that state already, so nothing changed." }));
            };
            review.decisions.push(Decision {
                date: now_past(review.decisions.last().map(|d| d.date.as_str())),
                decision: decision.into(),
                by: AI.into(),
                state: state.clone(),
                extra: Extra::new(),
            });
            if let Some(state) = state {
                review.state = state;
            }
            Ok(json!({ "review": outline(review) }))
        })
    }
}
