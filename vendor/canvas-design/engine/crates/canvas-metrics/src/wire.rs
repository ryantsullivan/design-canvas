//! The JSON that a page speaks to the WebAssembly build. One [`Session`] holds one model and its tables.
//!
//! A request is `{ "op": …, … }`; the answer is `{ "ok": … }` or `{ "error": … }` with a [`Problem`].
//!
//! | `op`       | Request                 | Answer                                                       |
//! | ---------- | ----------------------- | ------------------------------------------------------------ |
//! | `model`    | `text`, or `model`      | how each link fits: [`LinkReport`]s                          |
//! | `table`    | `table`: a [`TableData`] | the same                                                    |
//! | `drop`     | `name`                  | the same                                                     |
//! | `dates`    |                         | the date that each table goes by: `{ "Sales": "Sales[Date]" }` |
//! | `ask`      | `question`              | [`Answer`]                                                   |
//! | `check`    |                         | [`Checked`] for each check of the model                      |
//! | `behind`   | `behind`                | [`Rows`]: the rows that a number was added up from           |
//! | `seek`     | `question`, `input`, `goal`: a [`Seek`] | [`Sought`]: the value of an input that reaches a goal        |
//! | `describe` | `metric`: a name, or a line | [`Described`]                                            |
//! | `read`     | `line`                  | the [`Line`] in parts, for menus                             |
//! | `write`    | `parts`                 | the line as text                                             |
//!
//! A large table goes in faster as bytes: see [`Session::load`].

use std::fmt::Display;
use std::sync::Arc;

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::json::from_json;

#[allow(unused_imports)] // Named in the documentation above.
use crate::{Answer, Behind, Checked, Described, LinkReport, Question, Rows, Seek, Sought};
use crate::{
    Code, ColumnData, Engine, Expr, Kind, Line, Metric, Model, Problem, Raw, RawValues, Result,
    TableData, Values,
};

/// The parts of a request beside its `op`.
struct Parts(serde_json::Map<String, Value>);

impl Parts {
    /// A part that may be left out.
    fn maybe<T: DeserializeOwned>(&mut self, name: &str) -> Result<Option<T>> {
        match self.0.remove(name) {
            Some(value) => Option::deserialize(value).map_err(unreadable),
            None => Ok(None),
        }
    }

    fn part<T: DeserializeOwned>(&mut self, name: &str) -> Result<T> {
        match self.0.remove(name) {
            Some(value) => T::deserialize(value).map_err(unreadable),
            None => Err(unreadable(format_args!("missing field `{name}`"))),
        }
    }
}

fn unreadable(why: impl Display) -> Problem {
    Problem::new(Code::Unsupported, format!("The request cannot be read: {why}."))
}

/// What stands before the bytes of a table.
#[derive(Deserialize)]
struct Head {
    name: String,
    rows: usize,
    columns: Vec<HeadColumn>,
}

#[derive(Deserialize)]
struct HeadColumn {
    name: String,
    kind: Kind,
    places: Option<u8>,
    values: Bytes,
    /// For `text`: what the numbers stand for.
    #[serde(default)]
    words: Vec<String>,
    /// After the values comes one byte for each row, 1 where there is nothing.
    #[serde(default)]
    blank: bool,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Bytes {
    F64,
    I64,
    I32,
    Bool,
    Text,
}

/// One model with its tables, spoken to in JSON.
#[derive(Default)]
pub struct Session {
    pub engine: Engine,
}

impl Session {
    /// Answer one request.
    pub fn answer(&mut self, request: &str) -> String {
        written(self.run(request))
    }

    /// Take a table as bytes, so that numbers need not become text on the way.
    ///
    /// First the length of a JSON text in four bytes, the lowest first, and the text:
    /// `{ "name", "rows", "columns": [{ "name", "kind", "places", "values", "words", "blank" }] }`, where
    /// `values` is `f64`, `i64`, `i32`, `bool` or `text`. Then the values of one column after the other, the
    /// lowest byte first and nothing between them: whole numbers for decimals without their point, days since
    /// 1970 or seconds since then, and for a text the four bytes of its place in `words`.
    pub fn load(&mut self, bytes: &[u8]) -> String {
        written(self.take(bytes).and_then(|()| json(&self.engine.links())))
    }

    fn take(&mut self, bytes: &[u8]) -> Result<()> {
        let short = || Problem::new(Code::NoData, "The table ends too early.");
        let (length, rest) = bytes.split_first_chunk::<4>().ok_or_else(short)?;
        let (head, mut rest) =
            rest.split_at_checked(u32::from_le_bytes(*length) as usize).ok_or_else(short)?;
        let head: Head = std::str::from_utf8(head)
            .map_err(|e| e.to_string())
            .and_then(|head| from_json(head).map_err(|e| e.to_string()))
            .map_err(|e| Problem::new(Code::NoData, format!("The table cannot be read: {e}.")))?;
        let mut next = |width: usize| -> Result<&[u8]> {
            let length = head.rows.checked_mul(width).ok_or_else(short)?;
            let (own, after) = rest.split_at_checked(length).ok_or_else(short)?;
            rest = after;
            Ok(own)
        };
        let mut columns = Vec::new();
        for column in head.columns {
            let values = match column.values {
                Bytes::F64 => RawValues::F64(
                    next(8)?.as_chunks().0.iter().map(|b| f64::from_le_bytes(*b)).collect(),
                ),
                Bytes::I64 => RawValues::I64(
                    next(8)?.as_chunks().0.iter().map(|b| i64::from_le_bytes(*b)).collect(),
                ),
                Bytes::I32 => RawValues::I32(
                    next(4)?.as_chunks().0.iter().map(|b| i32::from_le_bytes(*b)).collect(),
                ),
                Bytes::Bool => RawValues::Bool(next(1)?.iter().map(|b| *b != 0).collect()),
                Bytes::Text => {
                    let codes =
                        next(4)?.as_chunks().0.iter().map(|b| u32::from_le_bytes(*b)).collect();
                    RawValues::Text(codes, column.words.into_iter().map(Arc::from).collect())
                }
            };
            let blank =
                if column.blank { next(1)?.iter().map(|b| *b != 0).collect() } else { Vec::new() };
            columns.push(ColumnData {
                name: column.name,
                kind: column.kind,
                places: column.places,
                values: Values::Raw(Raw { values, blank }),
            });
        }
        self.engine.set_table(TableData { name: head.name, columns })
    }

    fn run(&mut self, request: &str) -> Result<String> {
        let mut request = Parts(from_json(request).map_err(unreadable)?);
        let op: String = request.part("op")?;
        let engine = &mut self.engine;
        match &*op {
            "model" => {
                let text: Option<String> = request.maybe("text")?;
                let model = request.maybe("model")?;
                engine.set_model(match text {
                    Some(text) => Model::read(&text)?,
                    None => model.unwrap_or_default(),
                })?;
                json(&engine.links())
            }
            "table" => {
                engine.set_table(request.part("table")?)?;
                json(&engine.links())
            }
            "drop" => {
                engine.drop_table(&request.part::<String>("name")?);
                json(&engine.links())
            }
            "dates" => json(&engine.dates()),
            "wrong_dates" => json(&engine.wrong_dates()),
            "wrong_fields" => json(&engine.wrong_fields()),
            "ask" => json(&engine.ask(&request.part("question")?)?),
            "check" => json(&engine.check()),
            "behind" => json(&engine.behind(&request.part("behind")?)?),
            "seek" => {
                let question = request.part("question")?;
                let (input, goal) = (request.part("input")?, request.part("goal")?);
                json(&engine.seek(&crate::Seek { question, input, goal })?)
            }
            "describe" => {
                let metric: String = request.part("metric")?;
                let name = metric.trim();
                let own = engine.model().metrics.iter().find(|m| m.name.eq_ignore_ascii_case(name));
                let metric = match own {
                    Some(own) => own.clone(),
                    None if engine.model().inputs.iter().any(|own| own.name == name) => {
                        let is = Expr::Name(name.to_string());
                        let name = name.to_string();
                        Metric { name, is, label: None, format: None, good: None, note: None }
                    }
                    None => match Line::read(&metric)? {
                        Line::Metric(metric) => metric,
                        _ => {
                            return Err(Problem::new(Code::Syntax, "This line is no metric."));
                        }
                    },
                };
                json(&engine.describe(&metric))
            }
            "read" => json(&Line::read(&request.part::<String>("line")?)?),
            "write" => json(&request.part::<Line>("parts")?.to_string()),
            _ => Err(unreadable(format_args!(
                "unknown variant `{op}`, expected one of {}",
                OPS.map(|op| format!("`{op}`")).join(", ")
            ))),
        }
    }
}

/// In the order of the table above, for the message about a request that is none of them.
const OPS: [&str; 13] = [
    "model",
    "table",
    "drop",
    "dates",
    "wrong_dates",
    "wrong_fields",
    "ask",
    "check",
    "behind",
    "seek",
    "describe",
    "read",
    "write",
];

fn written(answer: Result<String>) -> String {
    match answer {
        Ok(ok) => format!("{{\"ok\":{ok}}}"),
        // A problem is a word, a text and a place, so it can always be written.
        Err(problem) => format!("{{\"error\":{}}}", json(&problem).unwrap_or_default()),
    }
}

fn json(value: &impl Serialize) -> Result<String> {
    serde_json::to_string(value)
        .map_err(|e| Problem::new(Code::Unsupported, format!("The answer cannot be written: {e}.")))
}
