//! Reading JSON through one way in.
//!
//! What serde writes for reading a type is written again for each form that it is read from, and `tag` and `untagged`
//! add two forms of their own. In the module of a page that was more than a quarter of all its bytes. So the wire
//! first reads a text into a [`Value`], every type is read from that alone, and the types that have several forms say
//! below which one a value is.

use serde::Deserialize;
use serde::de::{DeserializeOwned, Deserializer, Error};
use serde_json::Value;

use crate::number::Number;
use crate::question::{Asked, Filter, Group};
use crate::ranges::Ranges;
use crate::table::Values;

/// Reads a type from a text by way of a [`Value`], so that a page has only one copy of the code for each type.
/// Whoever links this crate for a page should read with it too.
pub fn from_json<T: DeserializeOwned>(text: &str) -> serde_json::Result<T> {
    T::deserialize(serde_json::from_str::<Value>(text)?)
}

/// `Deserialize` for a type with several forms: the one that fits, or what was expected.
macro_rules! forms {
    ($type:ty, $expected:literal, $form:expr) => {
        impl<'de> Deserialize<'de> for $type {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                let form: fn(Value) -> serde_json::Result<$type> = $form;
                form(Value::deserialize(d)?).map_err(|_| D::Error::custom($expected))
            }
        }
    };
}

forms!(
    Asked,
    "a metric is its name, or { \"name\": \"net\", \"is\": \"SUM(Sales[Revenue])\" }",
    |value| match value {
        Value::String(name) => Ok(Asked::Named(name)),
        own => Deserialize::deserialize(own).map(Asked::Own),
    }
);

forms!(
    Group,
    "a group in “by” is a field such as \"Shops[Region]\" or \"Calendar[Month]\", { \"field\": \"Shops[Opened]\", \"each\": \"month\" }, or { \"field\": \"Orders[Value]\", \"ranges\": 50 }",
    |value| match value {
        Value::String(_) => Deserialize::deserialize(value).map(Group::Field),
        with => Deserialize::deserialize(with).map(Group::With),
    }
);

forms!(
    Filter,
    "a filter is text such as \"Calendar[Year] = 2026\", or { \"field\": \"Shops[Shop]\", \"is\": [\"Harbor\"] }",
    |value| match value {
        Value::String(text) => Ok(Filter::Text(text)),
        // A part of a formula has one key alone, such as `{ "field": … }`.
        Value::Object(ref parts) if parts.len() == 1 => {
            Deserialize::deserialize(value).map(Filter::Parts)
        }
        picked => Deserialize::deserialize(picked).map(Filter::Picked),
    }
);

forms!(Values, "data did not match any variant of untagged enum Values", |value| match value {
    Value::Array(values) => Ok(Values::Json(values)),
    _ => Err(Error::custom("")),
});

/// An object of these numbers and nothing else, at least one of them.
pub(crate) fn numbers<const N: usize>(
    object: &serde_json::Map<String, Value>,
    names: [&str; N],
) -> Option<[Option<Number>; N]> {
    let own = names.map(|name| object.get(name).and_then(Value::as_f64).map(Number::from_f64));
    let count = own.iter().flatten().count();
    (count > 0 && count == object.len()).then_some(own)
}

forms!(
    Ranges,
    "“ranges” is how wide each range is, such as 50, or { \"width\": 50, \"to\": 500 }, or \"auto\"",
    |value| {
        let own = match &value {
            Value::Number(width) => {
                width.as_f64().map(|width| [Some(Number::from_f64(width)), None, None])
            }
            Value::String(auto) if auto == "auto" => Some([None; 3]),
            Value::Object(object) => numbers(object, ["width", "from", "to"]),
            _ => None,
        };
        let [width, from, to] = own.ok_or_else(|| Error::custom(""))?;
        Ok(Ranges { width, from, to })
    }
);
