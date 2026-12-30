//! What a new board can start with. Each is a `board.jsonl` in `templates/`, built into the binary.

use design_model::Board;

pub(super) struct Template {
    pub(super) name: &'static str,
    /// What it is for, for Claude to choose by.
    pub(super) what: &'static str,
    file: &'static str,
}

pub(super) const TEMPLATES: [Template; 6] = [
    Template { name: "blank", what: "nothing on it", file: "" },
    Template {
        name: "retro",
        what: "what went well, what could go better and what we do next",
        file: include_str!("../../templates/retro.jsonl"),
    },
    Template {
        name: "brainstorm",
        what: "a question, room for many ideas and a place for the best",
        file: include_str!("../../templates/brainstorm.jsonl"),
    },
    Template {
        name: "journey-map",
        what: "the stages somebody goes through, with what they do, think and feel",
        file: include_str!("../../templates/journey-map.jsonl"),
    },
    Template {
        name: "roadmap",
        what: "now, next and later",
        file: include_str!("../../templates/roadmap.jsonl"),
    },
    Template {
        name: "priorities",
        what: "value against effort, in four parts",
        file: include_str!("../../templates/priorities.jsonl"),
    },
];

impl Template {
    pub(super) fn find(name: &str) -> Option<&'static Self> {
        TEMPLATES.iter().find(|template| template.name == name)
    }

    /// Put what the template has on a new board.
    pub(super) fn fill(&self, board: &mut Board) {
        if !self.file.is_empty() {
            let from = Board::read(self.file.as_bytes()).expect("the tests read each template");
            board.items = from.items;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_template_is_whole_tidy_and_claudes_to_change() {
        for template in TEMPLATES.iter().filter(|template| !template.file.is_empty()) {
            let (name, file) = (template.name, template.file);
            let board = Board::read(file.as_bytes()).unwrap();
            assert_eq!(String::from_utf8(board.to_file()).unwrap(), file, "{name}");
            assert_eq!(board.problems(), Vec::<String>::new(), "{name}");
            assert!(board.items.values().all(|i| i.by.as_deref() == Some("claude")), "{name}");
            let boxes: Vec<_> = board.items.values().filter(|i| !i.is_arrow()).collect();
            for (n, a) in boxes.iter().enumerate() {
                for b in &boxes[n + 1..] {
                    let (one, other) = (a.rect().unwrap(), b.rect().unwrap());
                    let around = (a.is_section() && one.holds(&other))
                        || (b.is_section() && other.holds(&one));
                    assert!(around || !one.meets(&other), "{name}: `{}` on `{}`", a.id, b.id);
                }
                // The words fit as they are.
                let mut fitted = (*a).clone();
                board_layout::fit_text(&mut fitted);
                assert_eq!(fitted.rect(), a.rect(), "{name}: `{}`", a.id);
            }
        }
    }
}
