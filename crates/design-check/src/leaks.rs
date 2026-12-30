//! What should not leave the project with an export: credentials, and paths of somebody's machine.

use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;

/// Something in a text that is probably not meant for the people an export goes to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Leak {
    /// What it looks like: "an access key".
    pub what: &'static str,
    /// Whether it gives access to something. The rest only says something about a machine.
    pub secret: bool,
    /// Its start, and never all of a secret.
    pub shown: String,
    /// From 1.
    pub line: usize,
}

struct Kind {
    what: &'static str,
    secret: bool,
    /// What to look for. The group `it`, when there is one, is the part that counts.
    find: Regex,
}

static KINDS: LazyLock<Vec<Kind>> = LazyLock::new(|| {
    let kind = |what, secret, find: &str| Kind {
        what,
        secret,
        find: Regex::new(find).expect("the patterns are tested"),
    };
    vec![
        kind("a private key", true, r"-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----"),
        kind("an access key", true, r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
        kind("an access token", true, r"\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_\w{30,}"),
        kind("an access token", true, r"\bglpat-[\w-]{20,}|\bxox[abeoprs]-[\w-]{10,}"),
        kind("an API key", true, r"\bsk-[A-Za-z0-9_-]{20,}|\b[rs]k_live_[A-Za-z0-9]{16,}"),
        kind("an API key", true, r"\bAIza[\w-]{35}\b"),
        kind("a signed token", true, r"\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}"),
        kind(
            "a password in an address",
            true,
            r"\b[a-z][a-z0-9+.-]*://[^\s/:@'\x22`]*:(?P<it>[^\s/@'\x22`]{3,})@",
        ),
        kind(
            "a secret",
            true,
            // A name that ends in one of these, given a long value that is no name itself.
            r#"(?i)(?:api[_-]?key|secret|token|passw(?:or)?d)['"]?\s*[:=]\s*['"`]?(?P<it>[A-Za-z0-9+/=_.-]{16,})"#,
        ),
        kind(
            "a path on a computer",
            false,
            r"(?:^|[^\w./])(?P<it>/(?:home|Users)/[\w.-]+/[\w./-]*)",
        ),
        kind("a path on a computer", false, r"(?i)\b(?P<it>[a-z]:\\{1,2}Users\\{1,2}[\w.-]+)"),
        kind("a file address", false, r"\bfile:///?[\w./-]+"),
        kind(
            "an address on this machine",
            false,
            r"\bhttps?://(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?",
        ),
    ]
});

/// The most of one thing that is shown.
const SHOWN: usize = 48;

/// Whether a value reads as a name, such as `color-accent-600` or `theme.chart2`: words, short numbers,
/// and words that end in one.
fn is_name(value: &str) -> bool {
    value.split(['-', '_', '.', '/']).all(|part| {
        let word = part.trim_end_matches(|c: char| c.is_ascii_digit());
        let digits = part.len() - word.len();
        digits <= if word.is_empty() { 4 } else { 3 }
            && word.bytes().all(|b| b.is_ascii_alphabetic())
    })
}

/// Everything of that kind in `text`, in its order, one for each place.
pub fn leaks(text: &str) -> Vec<Leak> {
    let mut found: Vec<(usize, usize, Leak)> = Vec::new();
    for Kind { what, secret, find } in KINDS.iter() {
        for caught in find.captures_iter(text) {
            let it = caught.name("it").or(caught.get(0)).expect("a match has a whole");
            if *what == "a secret" && is_name(it.as_str()) {
                continue;
            }
            if found.iter().any(|(from, to, _)| it.start() < *to && it.end() > *from) {
                continue;
            }
            let most = if *secret { 6.min(it.as_str().chars().count() / 2) } else { SHOWN };
            let mut shown: String = it.as_str().chars().take(most).collect();
            if shown.len() < it.as_str().len() {
                shown.push('…');
            }
            let line = text[..it.start()].matches('\n').count() + 1;
            found.push((it.start(), it.end(), Leak { what, secret: *secret, shown, line }));
        }
    }
    found.sort_by_key(|(from, ..)| *from);
    found.into_iter().map(|(.., leak)| leak).collect()
}

#[cfg(test)]
mod tests {
    use super::leaks;

    /// Put together here, so that no scanner takes this file for one that leaks.
    fn token() -> String {
        format!("gh{}_{}", "p", "a1".repeat(18))
    }

    #[test]
    fn secrets_are_found_and_not_repeated_in_full() {
        let texts = [
            token(),
            format!("AK{}ABCDEFGHIJKLMNOP", "IA"),
            format!("-----BEGIN RSA {} KEY-----", "PRIVATE"),
            format!("-----BEGIN PGP {} KEY BLOCK-----", "PRIVATE"),
            format!("const apiKey = '{}';", "q7Rt".repeat(5)),
            format!("API_KEY={}", "q7Rt".repeat(5)),
            format!("https://sam:{}@db.example/x", "hunter22"),
            format!("redis://:{}@cache.example:6379", "hunter22"),
        ];
        for text in texts {
            let found = leaks(&format!("one\n{text}"));
            assert_eq!(found.len(), 1, "{text}: {found:?}");
            assert!(found[0].secret && found[0].line == 2, "{found:?}");
            assert!(found[0].shown.ends_with('…'), "{found:?}");
            assert!(!found[0].shown.contains(&text), "{found:?}");
        }
    }

    #[test]
    fn paths_and_addresses_of_a_machine_are_found() {
        for (text, shown) in [
            ("src='/home/sam/work/team.png'", "/home/sam/work/team.png"),
            (r"C:\Users\sam\notes", r"C:\Users\sam"),
            ("see http://localhost:4420/x", "http://localhost:4420"),
            ("file:///tmp/a.png", "file:///tmp/a.png"),
        ] {
            let found = leaks(text);
            assert_eq!((found.len(), found[0].secret), (1, false), "{text}: {found:?}");
            assert_eq!(found[0].shown, shown);
        }
    }

    #[test]
    fn what_a_design_says_about_itself_is_left_alone() {
        for text in [
            "<a href=\"/home/overview\">Home</a>",
            "style={{ color: 'var(--color-accent)' }}",
            "const token = 'color-accent-strong-hover';",
            "{ token: 'color-neutral-500', next: 1 }",
            "const token = 'color-accent-600-hover';",
            "const token = theme.colors.chart2.strong;",
            "<Text>Reset your password: open the link we sent.</Text>",
            "https://company.example/Users/sam/profile",
            "import photo from '../assets/home/sam/x.png'",
        ] {
            assert_eq!(leaks(text), [], "{text}");
        }
    }
}
