//! The process that a file is read in.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::{Contents, Kind, MAX_PICTURE_BYTES, MAX_PICTURES, limit, read};

const ARG: &str = "--read-file";

/// The most that the child may hand back, in bytes: all the pictures of a document and its text, or one
/// large picture. The limit to its memory does not hold for the process that reads this.
const MAX_ANSWER: u64 = 3 * MAX_PICTURE_BYTES as u64;

/// Documents nest, and what reads them calls itself.
const STACK: usize = 64 << 20;

/// Reads files in a process of their own.
#[derive(Clone, Debug)]
pub struct Reader {
    /// A program that calls [`run_if_child`]. The running one, unless set.
    pub program: PathBuf,
    pub timeout: Duration,
    /// The most memory it may ask for, in bytes.
    pub memory: u64,
}

impl Default for Reader {
    fn default() -> Self {
        Self {
            program: std::env::current_exe().unwrap_or_default(),
            timeout: Duration::from_secs(60),
            memory: 2 << 30,
        }
    }
}

impl Reader {
    /// Read `bytes`, or say why they cannot be read.
    pub fn read(&self, kind: Kind, bytes: &[u8]) -> Result<Contents, String> {
        // Nothing in these is read, so there is nothing to guard against.
        if matches!(kind, Kind::Avif | Kind::Mp4 | Kind::Webm | Kind::Mp3 | Kind::Wav | Kind::Text)
        {
            return read(kind, bytes.to_vec());
        }
        let broken = |e: std::io::Error| format!("The file could not be read: {e}.");
        let folder = tempfile::tempdir().map_err(broken)?;
        std::fs::write(folder.path().join("in"), bytes).map_err(broken)?;
        let mut command = Command::new(&self.program);
        // It gets no console window.
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
        let mut child = command
            .arg(ARG)
            .arg(serde_json::to_string(&kind).unwrap_or_default())
            .arg(self.memory.to_string())
            .arg(folder.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(broken)?;
        let limits = limit::on_child(&child, self.memory);
        if limits.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _limits = limits.map_err(broken)?;
        // The child waits for this to close, so it reads nothing before it has its limits.
        drop(child.stdin.take());
        let start = Instant::now();
        let mut wait = Duration::from_millis(2);
        while child.try_wait().map_err(broken)?.is_none() {
            if start.elapsed() > self.timeout {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The file took too long to read. Try a smaller one.".into());
            }
            std::thread::sleep(wait);
            wait = (wait * 2).min(Duration::from_millis(50));
        }
        take(folder.path()).unwrap_or_else(|| {
            Err("The file is damaged or too large, and could not be read.".into())
        })
    }
}

/// What the child left in the folder, or nothing when it ended before it was done.
fn take(folder: &Path) -> Option<Result<Contents, String>> {
    let sizes = std::fs::read_dir(folder).ok()?.flatten();
    let sizes =
        sizes.filter(|e| e.file_name() != "in").filter_map(|e| Some(e.metadata().ok()?.len()));
    if sizes.sum::<u64>() > MAX_ANSWER {
        return None;
    }
    let answer = std::fs::read(folder.join("answer.json")).ok()?;
    let (contents, names): (Contents, Vec<String>) = match serde_json::from_slice(&answer).ok()? {
        Ok(read) => read,
        Err(why) => return Some(Err(why)),
    };
    if names.len() > MAX_PICTURES {
        return None;
    }
    let pictures: Option<Vec<_>> = names
        .into_iter()
        .enumerate()
        .map(|(at, name)| Some((name, std::fs::read(folder.join(format!("picture-{at}"))).ok()?)))
        .collect();
    let file = std::fs::read(folder.join("file")).ok();
    let text = std::fs::read_to_string(folder.join("text")).ok();
    Some(Ok(Contents { file, text, pictures: pictures?, ..contents }))
}

/// Read a file and exit, if this process was started to do that. Call it first in `main`, before starting
/// threads or reading arguments.
pub fn run_if_child() {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() != Some(ARG) {
        return;
    }
    let done = answer(args.next(), args.next(), args.next());
    std::process::exit(i32::from(done.is_none()));
}

fn answer(kind: Option<String>, memory: Option<String>, folder: Option<String>) -> Option<()> {
    limit::in_child(memory?.parse().ok()).ok()?;
    std::io::stdin().read_to_end(&mut Vec::new()).ok()?;
    let kind: Kind = serde_json::from_str(&kind?).ok()?;
    let folder = PathBuf::from(folder?);
    let bytes = std::fs::read(folder.join("in")).ok()?;
    let work = std::thread::Builder::new().stack_size(STACK).spawn(move || read(kind, bytes));
    let answer = match work.ok()?.join().ok()? {
        Err(why) => Err(why),
        Ok(contents) => {
            if let Some(file) = &contents.file {
                std::fs::write(folder.join("file"), file).ok()?;
            }
            if let Some(text) = &contents.text {
                std::fs::write(folder.join("text"), text).ok()?;
            }
            for (at, (_, bytes)) in contents.pictures.iter().enumerate() {
                std::fs::write(folder.join(format!("picture-{at}")), bytes).ok()?;
            }
            let names: Vec<String> = contents.pictures.iter().map(|(n, _)| n.clone()).collect();
            Ok((contents, names))
        }
    };
    // Last, since it says that all the rest is there.
    std::fs::write(folder.join("answer.json"), serde_json::to_vec(&answer).ok()?).ok()
}
