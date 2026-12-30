//! The pictures of designs and boards on the home page, kept from one session to the next. Each has the
//! last one that was drawn of it, so the page has something to show while a newer one is made.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use canvas_engine::docs::write_atomic;
use canvas_engine::lock::ensure_gitignore;
use tokio::sync::Semaphore;

/// How long one is taken for the picture of now. A design can show the date, or a component of the app
/// that has changed, so it is drawn again after that.
pub(crate) const FRESH: Duration = Duration::from_secs(4 * 3600);

/// How many are kept. Past that the ones drawn longest ago go.
const KEPT: usize = 400;

pub(crate) struct Covers {
    state_dir: PathBuf,
    dir: PathBuf,
    /// A few are drawn at a time, on no more than half of the computer, so a page full of them leaves room
    /// for what Claude looks at.
    pub(crate) turn: Semaphore,
}

/// The start of the name of every picture of one design or board.
fn stem(path: &str, dark: bool) -> String {
    let mut hash = DefaultHasher::new();
    (path, dark).hash(&mut hash);
    format!("{:016x}-", hash.finish())
}

fn drawn_at(file: &Path) -> SystemTime {
    file.metadata().and_then(|about| about.modified()).unwrap_or(UNIX_EPOCH)
}

fn at_once() -> usize {
    std::thread::available_parallelism().map_or(1, |cores| (cores.get() / 2).clamp(1, 2))
}

impl Covers {
    pub(crate) fn new(state_dir: PathBuf) -> Self {
        Self { dir: state_dir.join("covers"), state_dir, turn: Semaphore::new(at_once()) }
    }

    fn files(&self) -> impl Iterator<Item = PathBuf> {
        std::fs::read_dir(&self.dir).into_iter().flatten().flatten().map(|entry| entry.path())
    }

    fn of(&self, stem: &str) -> impl Iterator<Item = PathBuf> {
        self.files().filter(move |file| {
            let name = file.file_name().and_then(|name| name.to_str());
            name.is_some_and(|name| name.starts_with(stem) && name.ends_with(".png"))
        })
    }

    /// The last picture that was drawn, whatever has changed since.
    pub(crate) fn last(&self, path: &str, dark: bool) -> Option<Vec<u8>> {
        std::fs::read(self.of(&stem(path, dark)).max_by_key(|file| drawn_at(file))?).ok()
    }

    /// The picture of these files, `cover` in the list, when it was drawn a short while ago.
    pub(crate) fn fresh(&self, path: &str, dark: bool, cover: &str) -> Option<Vec<u8>> {
        let file = self.dir.join(format!("{}{cover}.png", stem(path, dark)));
        // One from a time to come was drawn before the clock was set right.
        if !SystemTime::now().duration_since(drawn_at(&file)).is_ok_and(|age| age < FRESH) {
            return None;
        }
        std::fs::read(file).ok()
    }

    /// Another one may take the place of what was deleted.
    pub(crate) fn forget(&self, path: &str) {
        for file in
            [false, true].iter().flat_map(|dark| self.of(&stem(path, *dark)).collect::<Vec<_>>())
        {
            let _ = std::fs::remove_file(file);
        }
    }

    /// Keep a picture in place of the last one. Without it, it is only drawn again.
    pub(crate) fn keep(&self, path: &str, dark: bool, cover: &str, png: &[u8]) {
        let stem = stem(path, dark);
        let file = self.dir.join(format!("{stem}{cover}.png"));
        let made =
            std::fs::create_dir_all(&self.dir).and_then(|()| ensure_gitignore(&self.state_dir));
        if made.is_err() || write_atomic(&file, png).is_err() {
            return;
        }
        for old in self.of(&stem).filter(|old| *old != file) {
            let _ = std::fs::remove_file(old);
        }
        let mut all: Vec<_> = self.files().map(|file| (drawn_at(&file), file)).collect();
        if all.len() > KEPT {
            all.sort();
            for (_, old) in &all[..all.len() - KEPT] {
                let _ = std::fs::remove_file(old);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_picture_of_each_is_kept() {
        let state = tempfile::tempdir().unwrap();
        let covers = Covers::new(state.path().to_path_buf());
        assert_eq!(covers.last("a", false), None);
        covers.keep("a", false, "1", b"one");
        covers.keep("a", true, "1", b"dark");
        covers.keep("a", false, "2", b"two");
        // Another session finds them.
        let covers = Covers::new(state.path().to_path_buf());
        assert_eq!(covers.fresh("a", false, "1"), None);
        assert_eq!(covers.fresh("a", false, "2").unwrap(), b"two");
        assert_eq!(covers.last("a", false).unwrap(), b"two");
        assert_eq!(covers.last("a", true).unwrap(), b"dark");
        assert_eq!(covers.last("b", false), None);
        assert_eq!(covers.files().count(), 2);
        assert!(state.path().join(".gitignore").is_file());

        // An older one is only shown until it is drawn again.
        let file = covers.of(&stem("a", false)).next().unwrap();
        let file = std::fs::File::options().write(true).open(file).unwrap();
        file.set_modified(SystemTime::now() - FRESH).unwrap();
        drop(file);
        assert_eq!(covers.fresh("a", false, "2"), None);
        assert_eq!(covers.last("a", false).unwrap(), b"two");
        covers.forget("a");
        assert_eq!((covers.last("a", false), covers.last("a", true)), (None, None));
    }

    #[test]
    fn the_ones_drawn_longest_ago_make_room() {
        let state = tempfile::tempdir().unwrap();
        let covers = Covers::new(state.path().to_path_buf());
        std::fs::create_dir_all(&covers.dir).unwrap();
        for n in 0..KEPT + 5 {
            let file = std::fs::File::create(covers.dir.join(format!("{n}.png"))).unwrap();
            file.set_modified(UNIX_EPOCH + Duration::from_secs(n as u64)).unwrap();
        }
        covers.keep("a", false, "1", b"new");
        assert_eq!(covers.files().count(), KEPT);
        assert!(covers.last("a", false).is_some());
        assert!(!covers.dir.join("5.png").exists() && covers.dir.join("6.png").exists());
    }
}
