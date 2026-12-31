//! The words with which a file on disk says where its data is, what its columns hold and how they are
//! grouped. They are parts of files, so they are written in JSON as they are here.
//!
//! Every type keeps the fields it does not know in `other`, and writes them back.

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Map, Value};

type Other = Map<String, Value>;

/// A whole number, also when it is written as `1.0`.
#[derive(Deserialize)]
#[serde(try_from = "f64")]
struct Whole(u32);

impl TryFrom<f64> for Whole {
    type Error = String;

    fn try_from(n: f64) -> Result<Self, String> {
        let whole = n.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&n);
        whole.then_some(Self(n as u32)).ok_or_else(|| format!("{n} is not a whole number"))
    }
}

fn whole_or_none<'de, D: Deserializer<'de>>(from: D) -> Result<Option<u32>, D::Error> {
    Ok(Option::<Whole>::deserialize(from)?.map(|n| n.0))
}

/// JSON has no way to write a number that is not finite, and would quietly leave it empty.
fn finite_or_none<S: Serializer>(n: &Option<f64>, out: S) -> Result<S::Ok, S::Error> {
    match n {
        Some(n) if !n.is_finite() => {
            Err(serde::ser::Error::custom(format!("{n} cannot be written")))
        }
        n => n.serialize(out),
    }
}

fn is_false(b: &bool) -> bool {
    !b
}

/// Declares a file type or a part of one. Optional fields are left out of the file when empty.
macro_rules! record {
    ($(#[$meta:meta])* $name:ident { $($(#[$field_meta:meta])* $field:ident : $type:ty),* $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub struct $name {
            $($(#[$field_meta])* pub $field: $type,)*
            /// Fields this version does not know, written back as they were read.
            #[serde(flatten)]
            pub other: Other,
        }
    };
}

/// Declares a choice between words, written in kebab case unless a word is given.
macro_rules! words {
    ($(#[$meta:meta])* $name:ident { $($(#[$word_meta:meta])* $word:ident),* $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(rename_all = "kebab-case")]
        pub enum $name { $($(#[$word_meta])* $word),* }
    };
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Op {
    Between,
    NotBetween,
    Equal,
    NotEqual,
    Greater,
    Less,
    GreaterOrEqual,
    LessOrEqual,
}

record!(SourceFile {
    /// From the root of the project.
    path: String,
    format: SourceFormat,
    /// Between the values of a CSV file. Without one, a comma, or a tab in a TSV file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delimiter: Option<char>,
    /// The decimal mark of the numbers in a CSV file. Without one, a point.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    decimal: Option<char>,
    /// The rows above the header that are not data.
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "whole_or_none")]
    skip: Option<u32>,
    /// The sheet of an Excel workbook, or without one the first. In a JSON file the path of the list with the
    /// rows, such as `data.orders`, when the file is not a list itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sheet: Option<String>,
});

words!(SourceFormat { Csv, Tsv, Parquet, Xlsx, Json });

record!(DataColumn {
    name: String,
    /// Its name in the file, when that is another one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    from: Option<String>,
    #[serde(rename = "type")]
    kind: DataType,
    /// What comes first in a date such as 03/04/2027.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    order: Option<DateOrder>,
    /// The decimal mark of its numbers, when it is not the one of the file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    decimal: Option<char>,
    /// Texts that stand for nothing in this column alone, such as `n/a`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    empty: Vec<String>,
    /// A number format's name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    format: Option<String>,
});

words!(DataType { Number, Text, Boolean, Date });
words!(DateOrder { Dmy, Mdy });

words!(Period { Day, Week, Month, Quarter, Year });
words!(Aggregate {
    Sum,
    Count,
    /// How many different values there are.
    Distinct,
    Average,
    Min,
    Max,
    /// The sum as a part of the sum of everything.
    Share
});

// ---- Charts

words!(ChartKind {
    Column,
    ColumnStacked,
    #[serde(rename = "column-stacked-100")]
    ColumnStacked100,
    Bar,
    BarStacked,
    #[serde(rename = "bar-stacked-100")]
    BarStacked100,
    Line,
    Area,
    AreaStacked,
    #[serde(rename = "area-stacked-100")]
    AreaStacked100,
    Combo,
    Scatter,
    Pie,
    Doughnut,
    Waterfall,
    Funnel,
    Bubble
});

words!(SeriesKind { Column, Line, Area });
words!(AxisSide { Primary, Secondary });
words!(Way { Up, Down });
words!(Legend { None, Top, Right, Bottom });

record!(Axes {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    category: Option<Axis>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    value: Option<Axis>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    secondary: Option<Axis>,
});

record!(Axis {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    /// A number format's name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    format: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "finite_or_none")]
    min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "finite_or_none")]
    max: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    hidden: bool,
});
