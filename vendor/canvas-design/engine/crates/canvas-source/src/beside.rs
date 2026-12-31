//! Work on the parts of a file on all processors at once.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

/// A file has at least so many bytes in each of its parts. A small one is read faster from start to end.
pub const LEAST: u64 = 4_000_000;

pub fn threads() -> usize {
    std::thread::available_parallelism().map_or(1, usize::from).min(16)
}

/// What `run` makes of each job, in their order. Nothing when it makes nothing of one of them.
pub fn side_by_side<J: Sync, T: Send>(
    jobs: &[J],
    run: impl Fn(&J) -> Option<T> + Sync,
) -> Option<Vec<T>> {
    let (next, failed) = (AtomicUsize::new(0), AtomicBool::new(false));
    let work = || {
        let mut made = Vec::new();
        while !failed.load(Ordering::Relaxed) {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(job) = jobs.get(at) else { break };
            match run(job) {
                Some(one) => made.push((at, one)),
                None => failed.store(true, Ordering::Relaxed),
            }
        }
        made
    };
    let mut all: Vec<(usize, T)> = std::thread::scope(|scope| {
        let threads: Vec<_> = (0..threads().min(jobs.len())).map(|_| scope.spawn(work)).collect();
        let done = threads.into_iter().map(|thread| match thread.join() {
            Ok(made) => made,
            Err(why) => std::panic::resume_unwind(why),
        });
        done.collect::<Vec<_>>().into_iter().flatten().collect()
    });
    all.sort_by_key(|(at, _)| *at);
    (all.len() == jobs.len()).then(|| all.into_iter().map(|(_, one)| one).collect())
}
