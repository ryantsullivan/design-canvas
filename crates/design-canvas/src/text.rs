//! Changing an artboard's source: three-way merges, and edits to a `Y.Text` that touch only what
//! differs, so edits two people make at once both stay.

use canvas_engine::yrs::{GetString, Text, TextRef, TransactionMut};
use sha2::{Digest, Sha256};
use similar::{Algorithm, DiffOp, capture_diff_slices};

/// A short name for one state of a source.
pub fn version(source: &str) -> String {
    Sha256::digest(source.as_bytes())[..6].iter().map(|b| format!("{b:02x}")).collect()
}

/// `ours` with what `theirs` changed since `base`, or `None` when both changed the same lines
/// differently.
pub fn merge(base: &str, ours: &str, theirs: &str) -> Option<String> {
    if ours == base || ours == theirs {
        return Some(theirs.to_string());
    }
    if theirs == base {
        return Some(ours.to_string());
    }
    diffy::merge(base, ours, theirs).ok()
}

/// As [`merge`], for changes by the same hand, which often sit in lines beside each other or in one
/// line: only what both changed is in the way. The caller checks that the result is still code.
pub fn merge_near(base: &str, ours: &str, theirs: &str) -> Option<String> {
    if ours == base || ours == theirs {
        return Some(theirs.to_string());
    }
    let (ours, theirs) = (splices(base, ours), splices(base, theirs));
    let mut all: Vec<_> = ours.iter().chain(theirs.iter().filter(|t| !ours.contains(t))).collect();
    all.sort_by_key(|(at, remove, _)| (*at, *remove));
    let mut out = String::with_capacity(base.len());
    let mut done = 0;
    let mut last = None;
    for &&(at, remove, insert) in &all {
        // Two that put something in at the same place have no order.
        if at < done || last.is_some_and(|last| last == at) {
            return None;
        }
        out.push_str(&base[done..at]);
        out.push_str(insert);
        done = at + remove;
        last = Some(at);
    }
    out.push_str(&base[done..]);
    Some(out)
}

/// Between these a piece of code is one name or value.
const ENDS: &[char] = &['<', '>', '{', '}', '(', ')', '[', ']', '"', '\'', ',', ';', '`'];

/// The words of an element, the text in quotes, or the name or value that the place `at` is in.
fn part(text: &str, at: usize) -> (usize, usize) {
    let marks = &['<', '>', '{', '}'];
    let left = text[..at].rfind(marks).map_or(0, |i| i + 1);
    let right = text[at..].find(marks).map_or(text.len(), |i| at + i);
    let between = &text[left..right];
    let words = match text[..left].chars().next_back() {
        Some('>') => !text[..left].ends_with("=>"),
        Some('}') => !between.contains([';', '=', ')']),
        _ => false,
    };
    if words && text[right..].starts_with(['<', '{']) {
        return (left, right);
    }
    let mut open: Option<(usize, char)> = None;
    for (i, c) in text[left..at].char_indices() {
        match open {
            Some((_, quote)) if c == quote || (c == '\n' && quote != '`') => open = None,
            None if matches!(c, '"' | '\'' | '`') => open = Some((left + i + 1, c)),
            _ => {}
        }
    }
    // One that does not end on its line is an apostrophe, as in a comment.
    let close = open.and_then(|(_, quote)| {
        let rest = &text[at..right];
        let end = if quote == '`' { None } else { rest.find('\n') };
        rest[..end.unwrap_or(rest.len())].find(quote)
    });
    if let (Some((from, _)), Some(close)) = (open, close) {
        return (from, at + close);
    }
    let from = text[..at].rfind(ENDS).map_or(0, |i| i + 1);
    (from, text[at..].find(ENDS).map_or(text.len(), |i| at + i))
}

/// All of the words or the value that a change is in: half of it from one hand is not what either meant.
fn whole(text: &str, (at, remove, _): (usize, usize, &str)) -> (usize, usize) {
    let end = at + remove;
    let (start, stop) = (part(text, at).0, part(text, end).1);
    let (before, after) = (&text[start..at], &text[end..stop]);
    let start = start + before.len() - before.trim_start().len();
    let stop = stop - (after.len() - after.trim_end().len());
    (start, stop)
}

/// As [`merge`], for changes by different hands to code, line by line and inside a line: `None` when both
/// changed the same words or the same value. `merge.ts` has the same for the page's undo. The caller
/// checks that the result is still code.
pub fn merge_words(base: &str, ours: &str, theirs: &str) -> Option<String> {
    let (all, left) = merge_most(base, ours, theirs);
    (left == 0).then_some(all)
}

/// As [`merge_words`], but what both changed stays as `ours` has it. Says how many of the changes in
/// `theirs` are left out for that.
pub fn merge_most(base: &str, ours: &str, theirs: &str) -> (String, usize) {
    if ours == base || ours == theirs {
        return (theirs.to_string(), 0);
    }
    if theirs == base {
        return (ours.to_string(), 0);
    }
    let (ours, mut theirs) = (splices(base, ours), splices(base, theirs));
    theirs.retain(|t| !ours.contains(t));
    let wanted = theirs.len();
    theirs.retain(|&t| {
        let (c, d) = whole(base, t);
        let inside = |at: usize, from: usize, to: usize| from < at && at < to;
        ours.iter().map(|&m| whole(base, m)).all(|(a, b)| {
            !((a < d && c < b)
                || a == c
                || (a == b && inside(a, c, d))
                || (c == d && inside(c, a, b)))
        })
    });
    let left = wanted - theirs.len();
    let mut all: Vec<_> = ours.into_iter().chain(theirs).collect();
    all.sort_by_key(|(at, remove, _)| std::cmp::Reverse((*at, *remove)));
    let mut out = base.to_string();
    for (at, remove, insert) in all {
        out.replace_range(at..at + remove, insert);
    }
    (out, left)
}

/// Whether two pairs of texts differ by the same changes, wherever those are.
pub fn same_changes(one: (&str, &str), other: (&str, &str)) -> bool {
    let of = |(from, to): (&str, &str)| -> Vec<(String, String)> {
        let all = splices(from, to).into_iter();
        all.map(|(at, remove, insert)| (from[at..at + remove].into(), insert.into())).collect()
    };
    of(one) == of(other)
}

/// Make `text` read `to`, by removing and inserting only what differs.
pub fn set(text: &TextRef, txn: &mut TransactionMut, to: &str) {
    let from = text.get_string(txn);
    // From the last change to the first, so the places before it stay right.
    for (at, remove, insert) in splices(&from, to).into_iter().rev() {
        if remove > 0 {
            text.remove_range(txn, at as u32, remove as u32);
        }
        if !insert.is_empty() {
            text.insert(txn, at as u32, insert);
        }
    }
}

/// The changes that turn `from` into `to`, as byte place, bytes to remove and text to insert.
fn splices<'a>(from: &str, to: &'a str) -> Vec<(usize, usize, &'a str)> {
    let (a, b): (Vec<&str>, Vec<&str>) =
        (from.split_inclusive('\n').collect(), to.split_inclusive('\n').collect());
    let starts = |lines: &[&str]| {
        let mut at = vec![0];
        for line in lines {
            at.push(at[at.len() - 1] + line.len());
        }
        at
    };
    let (from_at, to_at) = (starts(&a), starts(&b));
    capture_diff_slices(Algorithm::Myers, &a, &b)
        .into_iter()
        .filter(|op| !matches!(op, DiffOp::Equal { .. }))
        .flat_map(|op| {
            let (old, new) = (op.old_range(), op.new_range());
            // Lines in place of as many others are a change each.
            if old.len() == new.len() {
                old.zip(new).map(|(o, n)| (o..o + 1, n..n + 1)).collect()
            } else {
                vec![(old, new)]
            }
        })
        .map(|(old, new)| {
            let (start, end) = (from_at[old.start], from_at[old.end]);
            trim(start, &from[start..end], &to[to_at[new.start]..to_at[new.end]])
        })
        .filter(|(_, remove, insert)| *remove > 0 || !insert.is_empty())
        .collect()
}

/// One change without the text both sides start and end with.
fn trim<'a>(at: usize, old: &str, new: &'a str) -> (usize, usize, &'a str) {
    let same = |a: &mut dyn Iterator<Item = char>, b: &mut dyn Iterator<Item = char>| {
        a.zip(b).take_while(|(x, y)| x == y).map(|(x, _)| x.len_utf8()).sum::<usize>()
    };
    let head = same(&mut old.chars(), &mut new.chars());
    let (old, new) = (&old[head..], &new[head..]);
    let tail = same(&mut old.chars().rev(), &mut new.chars().rev());
    (at + head, old.len() - tail, &new[..new.len() - tail])
}

#[cfg(test)]
mod tests {
    use super::*;
    use canvas_engine::yrs::{Doc, Transact};

    #[test]
    fn a_source_changes_only_where_it_differs() {
        let from = "one\ntwo é\nthree\n";
        assert_eq!(splices(from, "one\ntwo éé\nthree\nfour\n"), [(10, 0, "é"), (17, 0, "four\n")]);
        assert_eq!(splices(from, from), []);
        for to in ["", "one\nthree\n", "zero\none\ntwo ü\nthree", "é", from] {
            for start in [from, "", "é\né\n"] {
                let doc = Doc::new();
                let text = doc.get_or_insert_text("t");
                let mut txn = doc.transact_mut();
                text.insert(&mut txn, 0, start);
                set(&text, &mut txn, to);
                assert_eq!(text.get_string(&txn), to, "from {start:?}");
            }
        }
    }

    #[test]
    fn changes_to_different_lines_merge() {
        let base = "a\nb\nc\nd\ne\n";
        let merged = merge(base, "A\nb\nc\nd\ne\n", "a\nb\nc\nd\nE\n");
        assert_eq!(merged.as_deref(), Some("A\nb\nc\nd\nE\n"));
        assert_eq!(merge(base, "a\nB\nc\nd\ne\n", "a\nX\nc\nd\ne\n"), None);
    }

    #[test]
    fn changes_by_two_hands_give_no_half_of_the_words() {
        let page = |style: &str, words: &str, below: &str| {
            format!("<h1 style={{{{ weight: {style}, size: 2 }}}}>{words}</h1>\n<p>{below}</p>\n")
        };
        let was = page("4", "Team offsite", "Below");
        let merged = |ours: &str, theirs: &str| merge_words(&was, ours, theirs);
        let bold = page("7", "Team offsite", "Below");
        assert_eq!(
            merged(&bold, &page("4", "Lunch", "Under")).unwrap(),
            page("7", "Lunch", "Under")
        );
        assert_eq!(
            merged(&page("4", "Team lunch", "Below"), &page("4", "Our offsite", "Below")),
            None
        );
        assert_eq!(merged(&bold, &page("3", "Team offsite", "Below")), None);
        assert_eq!(
            merge_most(&was, &bold, &page("3", "Lunch", "Under")),
            (page("7", "Team offsite", "Under"), 1)
        );
        let both = page("4", "Lunch", "Under");
        assert_eq!(merged(&both, &page("4", "Lunch", "Below")).unwrap(), both);
        // A comma or an apostrophe does not make two of a sentence, nor of a text in quotes.
        for line in ["<h1>We're open, today</h1>", "<h1 title=\"We're open, today\" />"] {
            let (ours, theirs) = (line.replace("today", "now"), line.replace("We're", "They're"));
            assert_eq!(merge_words(line, &ours, &theirs), None, "{line}");
        }
        let comment = "const a = 1; // don't\nconst b = 2;\nconst c = <p>it's</p>;\n";
        let (ours, theirs) = (comment.replace('2', "3"), comment.replace("c =", "d ="));
        assert!(merge_words(comment, &ours, &theirs).is_some());
        // What somebody wrote into something new does not go with it.
        let more = was.replace("<p>", "<p>New</p>\n<p>");
        assert_eq!(merge_words(&more, &more.replace("New", "Newer"), &was), None);
    }

    #[test]
    fn changes_by_one_hand_merge_side_by_side() {
        let near = |ours, theirs| merge_near("a one\nb two\nc\n", ours, theirs);
        assert_eq!(near("a ONE\nb two\nc\n", "a one\nb TWO\nc\n").unwrap(), "a ONE\nb TWO\nc\n");
        assert_eq!(near("A one\nb two\nc\n", "a ONE\nb two\nc\n").unwrap(), "A ONE\nb two\nc\n");
        assert_eq!(near("a ONE\nb two\nc\n", "a ONE\nb two\n").unwrap(), "a ONE\nb two\n");
        assert_eq!(near("a 1\nb two\nc\n", "a 2\nb two\nc\n"), None);
        assert_eq!(near("a one\nx\nb two\nc\n", "a one\ny\nb two\nc\n"), None);
    }
}
