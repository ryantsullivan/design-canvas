//! The file on disk. Several canvases, each in a process of its own, can change one model at the same time, so each
//! change reads the file again and puts the new one in its place, one after the other.

use std::io::{Error, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use canvas_metrics::Problem;

use crate::file::ModelFile;
use crate::{Changed, Edit, ResultFiles, ResultNote};

/// The ending of the file's name.
pub const ENDING: &str = "model";

#[derive(Debug)]
pub enum Failed {
    /// The change cannot be made. The file is as it was.
    Refused(Problem),
    /// The file cannot be read or written.
    Disk(Error),
}

impl std::fmt::Display for Failed {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Failed::Refused(problem) => problem.fmt(f),
            Failed::Disk(error) => write!(f, "The model could not be saved: {error}."),
        }
    }
}

impl std::error::Error for Failed {}

impl From<Error> for Failed {
    fn from(error: Error) -> Failed {
        Failed::Disk(error)
    }
}

/// Reads the model at `path` from the folder `root` of the project. `None` when there is no such file.
pub fn read(root: &Path, path: &str) -> std::io::Result<Option<ModelFile>> {
    match std::fs::read(root.join(path)) {
        Ok(bytes) => String::from_utf8(bytes)
            .map(|text| Some(ModelFile::read(&text)))
            .map_err(|_| Error::new(ErrorKind::InvalidData, "it is no text")),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Why a result cannot be used.
#[derive(Clone, Debug, PartialEq)]
pub enum NoResult {
    /// Nothing has made it yet.
    NotYet,
    /// Its note cannot be read, and so nobody knows what the rows are.
    Unread(Problem),
}

/// The note of a result. The rows are only good to use when there is one.
pub fn result(root: &Path, files: &ResultFiles) -> Result<ResultNote, NoResult> {
    if !root.join(&files.rows).is_file() {
        return Err(NoResult::NotYet);
    }
    match std::fs::read_to_string(root.join(&files.note)) {
        Ok(text) => ResultNote::read(&text).map_err(NoResult::Unread),
        Err(error) if error.kind() == ErrorKind::NotFound => Err(NoResult::NotYet),
        Err(error) => {
            let message = format!("The note beside this result cannot be read: {error}.");
            Err(NoResult::Unread(Problem::new(canvas_metrics::Code::NoData, message)))
        }
    }
}

/// Changes the model as it is on disk now, and makes the file when there is none. It takes a moment while another canvas
/// changes a model of the same project.
pub fn change(root: &Path, path: &str, edits: &[Edit]) -> Result<Changed, Failed> {
    let state = canvas_engine::hub::hub_dir(root);
    std::fs::create_dir_all(&state)?;
    canvas_engine::lock::ensure_gitignore(&state)?;
    let lock = std::fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(state.join("models.lock"))?;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(std::fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(std::fs::TryLockError::WouldBlock) => {
                let message = "another canvas is changing it for too long";
                return Err(Error::new(ErrorKind::TimedOut, message).into());
            }
            Err(std::fs::TryLockError::Error(error)) => return Err(error.into()),
        }
    }
    let own = read(root, path)?;
    let is_new = own.is_none();
    let own = own.unwrap_or_else(ModelFile::new);
    let changed = own.change(edits).map_err(Failed::Refused)?;
    let text = changed.file.text();
    if is_new || text != own.text() {
        write(&root.join(path), &text)?;
    }
    // The lock goes with the file.
    drop(lock);
    Ok(changed)
}

fn write(path: &Path, text: &str) -> std::io::Result<()> {
    // Through a link to the file itself, which stays a link.
    let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let mut beside = path.clone().into_os_string();
    beside.push(format!(".{}.tmp", std::process::id()));
    let beside = PathBuf::from(beside);
    let done = (|| {
        let mut file = std::fs::File::create(&beside)?;
        if let Ok(about) = std::fs::metadata(&path) {
            file.set_permissions(about.permissions())?;
        }
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        drop(file);
        canvas_engine::os::replace(&beside, &path)
    })();
    if done.is_err() {
        let _ = std::fs::remove_file(&beside);
    }
    done
}
