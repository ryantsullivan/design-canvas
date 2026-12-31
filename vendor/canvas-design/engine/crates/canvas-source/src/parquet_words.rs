//! The texts of a Parquet column by their numbers. Most files write each text of a column once, in a list, and for every
//! row only its number there. Taking those numbers as they are is far faster than having every text handed over again.

use parquet::basic::Encoding;
use parquet::column::page::{Page, PageMetadata, PageReader};
use parquet::data_type::ByteArray;
use parquet::errors::Result;

/// What a page says: one text of the list, or no value.
pub type Word = Option<usize>;

/// What is left of a column once a page of it holds the texts themselves.
pub struct Rest {
    first: std::vec::IntoIter<Page>,
    pages: Box<dyn PageReader>,
}

impl Iterator for Rest {
    type Item = Result<Page>;

    fn next(&mut self) -> Option<Self::Item> {
        self.get_next_page().transpose()
    }
}

impl PageReader for Rest {
    fn get_next_page(&mut self) -> Result<Option<Page>> {
        match self.first.next() {
            Some(page) => Ok(Some(page)),
            None => self.pages.get_next_page(),
        }
    }

    fn peek_next_page(&mut self) -> Result<Option<PageMetadata>> {
        match self.first.as_slice().first() {
            Some(page) => {
                let rows = match page {
                    Page::DataPageV2 { num_rows, .. } => Some(*num_rows as usize),
                    _ => None,
                };
                let is_dict = matches!(page, Page::DictionaryPage { .. });
                let num_levels = (!is_dict).then(|| page.num_values() as usize);
                Ok(Some(PageMetadata { num_rows: rows, num_levels, is_dict }))
            }
            None => self.pages.peek_next_page(),
        }
    }

    fn skip_next_page(&mut self) -> Result<()> {
        match self.first.next() {
            Some(_) => Ok(()),
            None => self.pages.skip_next_page(),
        }
    }
}

/// Goes through the values of a column whose rows have one value or none (`has_blanks`). `take` gets the list and the
/// place of each value in it. Gives what is left for the usual reading: all from the first page on that holds the texts
/// themselves. Nothing when something in the pages is not as expected.
pub fn words(
    mut pages: Box<dyn PageReader>,
    has_blanks: bool,
    mut take: impl FnMut(&[ByteArray], Word),
) -> Option<Rest> {
    let (mut list, mut words) = (None, Vec::new());
    let (mut levels, mut numbers) = (Vec::new(), Vec::new());
    while let Some(page) = pages.get_next_page().ok()? {
        let (count, by_number) = match &page {
            Page::DictionaryPage { buf, num_values, .. } if list.is_none() => {
                words = texts(&ByteArray::from(buf.clone()), *num_values as usize)?;
                list = Some(page);
                continue;
            }
            Page::DataPage { num_values, encoding, .. }
            | Page::DataPageV2 { num_values, encoding, .. } => {
                (*num_values as usize, is_by_number(*encoding))
            }
            Page::DictionaryPage { .. } => return None,
        };
        if !by_number {
            let first: Vec<Page> = list.into_iter().chain([page]).collect();
            return Some(Rest { first: first.into_iter(), pages });
        }
        let (held, own) = match &page {
            Page::DataPage { buf, def_level_encoding, .. } if has_blanks => {
                let (length, rest) = buf.split_first_chunk::<4>()?;
                (*def_level_encoding == Encoding::RLE).then_some(())?;
                rest.split_at_checked(u32::from_le_bytes(*length) as usize)?
            }
            Page::DataPageV2 { buf, def_levels_byte_len, rep_levels_byte_len: 0, .. } => {
                buf.split_at_checked(*def_levels_byte_len as usize)?
            }
            Page::DataPage { buf, .. } => (&[][..], &buf[..]),
            _ => return None,
        };
        levels.clear();
        if has_blanks {
            runs(held, 1, count, &mut levels)?;
        }
        let blanks = levels.iter().filter(|level| **level == 0).count();
        numbers.clear();
        if count > blanks {
            let (width, own) = own.split_first()?;
            runs(own, *width, count - blanks, &mut numbers)?;
        }
        if numbers.iter().any(|number| *number as usize >= words.len()) {
            return None;
        }
        let mut each = numbers.iter().map(|number| *number as usize);
        if blanks == 0 {
            each.for_each(|number| take(&words, Some(number)));
        } else {
            for level in &levels {
                take(&words, if *level == 0 { None } else { each.next() });
            }
        }
    }
    Some(Rest { first: Vec::new().into_iter(), pages })
}

fn is_by_number(encoding: Encoding) -> bool {
    matches!(encoding, Encoding::RLE_DICTIONARY | Encoding::PLAIN_DICTIONARY)
}

/// The list of texts: of each its length in four bytes, and then its own.
fn texts(all: &ByteArray, count: usize) -> Option<Vec<ByteArray>> {
    let mut out = Vec::new();
    let mut at = 0;
    for _ in 0..count {
        let length = all.data().get(at..)?.first_chunk::<4>()?;
        let length = u32::from_le_bytes(*length) as usize;
        at += 4;
        all.data().get(at..at.checked_add(length)?)?;
        out.push(all.slice(at, length));
        at += length;
    }
    Some(out)
}

/// Parquet's short way to write whole numbers of up to `width` bits: a run is either one number that comes many times, or
/// eight or more numbers with their bits packed together.
fn runs(mut bytes: &[u8], width: u8, count: usize, out: &mut Vec<u32>) -> Option<()> {
    if width > 32 {
        return None;
    }
    let bits = usize::from(width);
    let mask = (1u64 << width) - 1;
    while out.len() < count {
        let mut head = 0u64;
        for shift in (0..).step_by(7) {
            let (byte, rest) = bytes.split_first()?;
            bytes = rest;
            head |= u64::from(byte & 0x7f).checked_shl(shift).filter(|_| shift < 35)?;
            if byte & 0x80 == 0 {
                break;
            }
        }
        let (many, left) = ((head >> 1) as usize, count - out.len());
        if head & 1 == 0 {
            let (own, rest) = bytes.split_at_checked(bits.div_ceil(8))?;
            bytes = rest;
            let number = own.iter().rev().fold(0, |n, byte| (n << 8) | u32::from(*byte));
            if many == 0 {
                return None;
            }
            out.resize(out.len() + many.min(left), number);
        } else {
            let (own, rest) = bytes.split_at_checked(many.checked_mul(bits)?)?;
            bytes = rest;
            out.extend((0..(many * 8).min(left)).map(|at| {
                let (byte, bit) = (at * bits / 8, at * bits % 8);
                let near = match own.get(byte..).and_then(|own| own.first_chunk::<8>()) {
                    Some(near) => u64::from_le_bytes(*near),
                    None => {
                        let mut near = [0; 8];
                        let end = own.get(byte..).unwrap_or_default();
                        near[..end.len()].copy_from_slice(end);
                        u64::from_le_bytes(near)
                    }
                };
                ((near >> bit) & mask) as u32
            }));
            if many == 0 {
                return None;
            }
        }
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_of_one_number_and_packed_ones() {
        let read = |bytes: &[u8], width, count| {
            let mut out = Vec::new();
            runs(bytes, width, count, &mut out).map(|()| out)
        };
        // The example of the format's own description: 0 to 7 in three bits each.
        assert_eq!(read(&[3, 0b1000_1000, 0b1100_0110, 0b1111_1010], 3, 8), Some((0..8).collect()));
        // Five times 300, and then the first two of eight.
        let mixed = [10, 0x2c, 0x01, 3, 1, 4, 0, 0, 0, 0, 0, 0, 0];
        assert_eq!(read(&mixed, 9, 7), Some(vec![300, 300, 300, 300, 300, 1, 2]));
        // A list with one text needs no bits.
        assert_eq!(read(&[8], 0, 4), Some(vec![0; 4]));
        for wrong in [&[][..], &[10], &[10, 1], &[3, 1], &[0, 0, 0], &[1, 0, 0], &[0xff; 9]] {
            assert_eq!(read(wrong, 9, 7), None, "{wrong:?}");
        }
    }
}
