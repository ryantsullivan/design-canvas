//! Answers one request for each line on stdin, as the page would get it. `scripts/metrics-parity.mjs`
//! compares this with the WebAssembly build.

use std::io::{BufRead, Write};

fn main() -> std::io::Result<()> {
    let mut session = canvas_metrics::wire::Session::default();
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        writeln!(out, "{}", session.answer(&line?))?;
    }
    Ok(())
}
