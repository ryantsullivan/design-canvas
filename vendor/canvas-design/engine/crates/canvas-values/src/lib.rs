//! What the readers of data and the charts share: values, dates, addresses in a sheet, number formats, colours, and
//! the words with which a file says where its data is, what it holds and how it is drawn. No I/O and no async, so the same code runs in the engine and,
//! as WebAssembly, in a page.

pub mod address;
pub mod color;
pub mod date;
pub mod files;
pub mod numfmt;
pub mod style;
pub mod value;

pub use address::{AddressError, CellPos, CellRange, MAX_COLS, MAX_ROWS};
pub use date::Date;
pub use style::{BUILTIN_FORMATS, Color, Rgb};
pub use value::{CellValue, ErrorCode};
