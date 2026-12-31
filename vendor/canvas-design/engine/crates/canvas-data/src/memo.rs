//! What was worked out for a text before. The columns of a data file mostly hold the same texts again and again, and
//! looking one up takes far less time than reading it.

use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hash, Hasher};

/// A quick hash for the texts of a file.
#[derive(Clone, Default)]
pub struct Quick(u64);

impl Hasher for Quick {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        let (words, rest) = bytes.as_chunks::<8>();
        for word in words {
            self.write_u64(u64::from_le_bytes(*word));
        }
        if !rest.is_empty() {
            let mut word = [0; 8];
            word[..rest.len()].copy_from_slice(rest);
            self.write_u64(u64::from_le_bytes(word));
        }
    }
    fn write_u8(&mut self, n: u8) {
        self.write_u64(n.into());
    }
    fn write_usize(&mut self, n: usize) {
        self.write_u64(n as u64);
    }
    fn write_u64(&mut self, n: u64) {
        // Both halves of the product, so that every letter counts in every bit.
        let product = u128::from(self.0 ^ n ^ 0x243f_6a88_85a3_08d3) * 0x9e37_79b9_7f4a_7c15;
        self.0 = product as u64 ^ (product >> 64) as u64;
    }
}

/// A map from texts that is quick to ask.
pub type Texts<K, V> = HashMap<K, V, BuildHasherDefault<Quick>>;

/// The most texts that are remembered.
const MOST: usize = 1 << 16;
/// After so many texts it is clear whether they come again.
const TRIED: u32 = 1 << 16;
/// Longer ones seldom come again.
const LETTERS: usize = 60;

/// A text of up to 15 bytes, and how many it has. It lies in the map itself: with tens of thousands of texts, going elsewhere
/// for each takes longer than everything else.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Short([u8; 16]);

impl Short {
    fn of(text: &str) -> Option<Self> {
        let mut own = [0; 16];
        own[..15].get_mut(..text.len())?.copy_from_slice(text.as_bytes());
        own[15] = text.len() as u8;
        Some(Self(own))
    }
}

impl Hash for Short {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.0
            .as_chunks::<8>()
            .0
            .iter()
            .for_each(|half| state.write_u64(u64::from_le_bytes(*half)));
    }
}

/// Remembers what a text gave, unless hardly any comes twice.
#[derive(Clone, Debug)]
pub struct Memo<V> {
    short: Texts<Short, V>,
    long: Texts<Box<str>, V>,
    asked: u32,
    found: u32,
}

impl<V> Default for Memo<V> {
    fn default() -> Self {
        Self {
            short: Texts::with_hasher(Default::default()),
            long: Texts::with_hasher(Default::default()),
            asked: 0,
            found: 0,
        }
    }
}

impl<V: Copy> Memo<V> {
    fn is_idle(&self) -> bool {
        self.asked >= TRIED && self.found < self.asked / 4
    }

    pub fn get(&mut self, text: &str) -> Option<V> {
        if text.len() > LETTERS {
            return None;
        }
        if self.is_idle() {
            return None;
        }
        if self.asked >= 2 * TRIED {
            (self.asked, self.found) = (self.asked / 2, self.found / 2);
        }
        self.asked += 1;
        let value = match Short::of(text) {
            Some(short) => *self.short.get(&short)?,
            None => *self.long.get(text)?,
        };
        self.found += 1;
        Some(value)
    }

    /// Says whether there was room for it.
    pub fn put(&mut self, text: &str, value: V) -> bool {
        if text.len() > LETTERS || self.is_idle() || self.short.len() + self.long.len() >= MOST {
            return false;
        }
        match Short::of(text) {
            Some(short) => self.short.insert(short, value),
            None => self.long.insert(text.into(), value),
        };
        true
    }
}
