//! The machine's own Chromium, Chrome or Edge, with no window. It is spoken to over pipes, and every request of a page is
//! answered by whoever opened it, so there is no port and nothing goes to the network.
//!
//! [`see`] takes pictures of a page of a canvas that nobody has open, and uses it. [`Tab`] is what is under it, on which
//! `canvas-motion` draws its scenes.

use std::{
    ffi::OsString,
    fmt,
    io::{BufRead, BufReader, ErrorKind, PipeReader, PipeWriter, Write, pipe},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicU32, Ordering},
        mpsc::{Receiver, RecvTimeoutError, channel},
    },
    thread,
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

/// Where Chromium is, besides under the names below on the `PATH`. Chrome comes first, because some
/// systems let only a browser that was installed as a package start its sandbox.
const ADDRESS: &str = "CANVAS_CHROMIUM";
const NAMES: [&str; 6] =
    ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"];

/// Where Windows has them, which does not put them on the `PATH`. Edge comes with Windows.
const PLACES: [&str; 3] = [
    "Google/Chrome/Application/chrome.exe",
    "Chromium/Application/chrome.exe",
    "Microsoft/Edge/Application/msedge.exe",
];

/// Starts a program that speaks on the third and fourth file it is given, and has it speak on our
/// pipes. That keeps the browser off every port.
#[cfg(unix)]
const START: &str = r#"exec "$0" "$@" 3<&0 4>&1 0</dev/null 1>/dev/null"#;

/// Where the page of a canvas seems to be. No such host can exist, and the engine answers for it.
const HOST: &str = "https://canvas.invalid";
/// How many times a page can ask to be used, so that a mistake in it comes to an end.
const MOST_ACTS: usize = 200;
/// The keys that a page can ask for, with the numbers that Windows has for them.
const KEYS: [(&str, u32); 14] = [
    ("Backspace", 8),
    ("Tab", 9),
    ("Enter", 13),
    ("Escape", 27),
    ("Space", 32),
    ("PageUp", 33),
    ("PageDown", 34),
    ("End", 35),
    ("Home", 36),
    ("ArrowLeft", 37),
    ("ArrowUp", 38),
    ("ArrowRight", 39),
    ("ArrowDown", 40),
    ("Delete", 46),
];

/// Why a page could not be drawn or used.
#[derive(Clone, Debug, PartialEq)]
pub enum Failed {
    /// The browser did not start, stopped or refused, in its own words.
    Browser(String),
    /// The page itself failed.
    Page(String),
    /// The page ended by itself, as when it needs too much memory.
    Crashed,
    TimedOut(Duration),
}

impl fmt::Display for Failed {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Browser(why) => {
                write!(f, "The browser could not be used: {}.", why.trim_end_matches('.'))
            }
            Self::Page(why) => write!(f, "The page failed: {}.", why.trim_end_matches('.')),
            Self::Crashed => write!(f, "The page crashed."),
            Self::TimedOut(after) => {
                write!(f, "The page took longer than {} seconds.", after.as_secs())
            }
        }
    }
}

impl std::error::Error for Failed {}

fn broken(error: impl fmt::Display) -> Failed {
    Failed::Browser(error.to_string())
}

/// A page of a canvas to take pictures of, though none is open. It has no way out: whoever asks for the pictures
/// answers every request that it makes, so it needs neither a port nor the network.
#[derive(Clone, Debug)]
pub struct Sight {
    /// Where it is, such as `/k/dashboard/?dashboard=shops.dash`. Its requests are answered by such addresses too.
    pub address: String,
    /// The size of the window.
    pub width: u32,
    pub height: u32,
    pub dark: bool,
    /// An expression whose promise settles once the page is as it will stay. It gives an object, in which `clips` are
    /// the parts of the page to take a picture of: `{ x, y, width, height, scale }` each.
    ///
    /// With `act` in it, the page is used as by a person, with the mouse and the keys, and the expression is asked again
    /// afterwards. Each act is one of `{ press: { x, y, ctrl } }`, `{ move: { x, y } }`, both in the window,
    /// `{ key: "Escape" }` and `{ type: "some words" }`.
    pub ready: String,
}

/// An answer to a request of the page.
#[derive(Clone, Debug)]
pub struct Reply {
    pub status: u16,
    /// Its media type.
    pub kind: String,
    /// One message to the browser holds less than 100 MB, and this is a third larger in it. Serve more in parts.
    pub body: Vec<u8>,
}

/// What came of a [`Sight`].
#[derive(Clone, Debug)]
pub struct Seen {
    /// PNG files, one for each clip, in the order in which they were asked for.
    pub pictures: Vec<Vec<u8>>,
    /// What `ready` gave each time. The last one had nothing more to do.
    pub says: Vec<Value>,
}

/// Who answers the requests of a page, by their method and whole address. What gets nothing fails.
pub type Answers = Box<dyn FnMut(&str, &str) -> Option<Reply>>;

/// Where the browser of this machine is: the one that `CANVAS_CHROMIUM` names, the first on the `PATH`, one that is
/// installed on Windows, or the newest that Playwright has fetched. Only looks at files, and starts nothing.
pub fn find() -> Option<PathBuf> {
    let named = std::env::var_os(ADDRESS).map(PathBuf::from);
    let path = std::env::var_os("PATH").unwrap_or_default();
    let folders: Vec<_> = std::env::split_paths(&path).collect();
    let names = NAMES.map(|name| format!("{name}{}", std::env::consts::EXE_SUFFIX));
    let known = names.iter().flat_map(|name| folders.iter().map(move |it| it.join(name)));
    let homes = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"];
    let homes = homes.into_iter().filter(|_| cfg!(windows)).filter_map(std::env::var_os);
    let homes: Vec<_> = homes.map(PathBuf::from).collect();
    let places = PLACES.iter().flat_map(|place| homes.iter().map(move |it| it.join(place)));
    named
        .into_iter()
        .chain(known)
        .chain(places)
        .chain(playwright())
        .find(|program| program.is_file())
}

/// Opens a page of a canvas, waits until it is ready, and takes its pictures. `answer` gets the address of each
/// request, without its host. Only what is read is asked for: anything but a GET fails.
pub fn see(
    program: &Path,
    timeout: Duration,
    sight: &Sight,
    mut answer: impl FnMut(&str) -> Reply + 'static,
) -> Result<Seen, Failed> {
    let answers = move |method: &str, address: &str| {
        let path = address.strip_prefix(HOST).filter(|path| path.starts_with('/'))?;
        (method == "GET").then(|| answer(path))
    };
    let mut page = Tab::open(program, timeout, Box::new(answers))?;
    let screen = json!({
        "width": sight.width, "height": sight.height, "deviceScaleFactor": 1, "mobile": false,
    });
    page.ask("Emulation.setDeviceMetricsOverride", screen)?;
    let scheme = if sight.dark { "dark" } else { "light" };
    let media = json!({ "features": [
        { "name": "prefers-color-scheme", "value": scheme },
        { "name": "prefers-reduced-motion", "value": "reduce" },
    ] });
    page.ask("Emulation.setEmulatedMedia", media)?;
    let opened = page.ask("Page.navigate", json!({ "url": format!("{HOST}{}", sight.address) }))?;
    if let Some(why) = opened["errorText"].as_str() {
        return Err(Failed::Browser(format!("the page did not open: {why}")));
    }
    let (mut pictures, mut says) = (Vec::new(), Vec::new());
    loop {
        let now = page.run(sight.ready.clone())?;
        for clip in now["clips"].as_array().into_iter().flatten() {
            let mut clip = clip.clone();
            if clip["scale"].is_null() {
                clip["scale"] = json!(1);
            }
            pictures.push(page.shot(json!({ "clip": clip, "captureBeyondViewport": true }))?);
        }
        let acts = now["act"].as_array().cloned().unwrap_or_default();
        says.push(now);
        if acts.is_empty() {
            break;
        }
        if says.len() > MOST_ACTS {
            return Err(Failed::Browser("the page never came to an end".into()));
        }
        for act in &acts {
            page.act(act)?;
        }
    }
    Ok(Seen { pictures, says })
}

/// A page in a browser of its own, which ends with it.
pub struct Tab {
    child: Child,
    stdin: PipeWriter,
    heard: Receiver<Value>,
    /// Why it gave up, in its own words.
    why: Receiver<String>,
    session: Option<String>,
    timeout: Duration,
    next: u64,
    answers: Answers,
    /// The browser's own folder, which goes with it.
    folder: PathBuf,
}

impl Tab {
    /// Starts a browser with an empty page. `timeout` is for each thing that it is asked.
    pub fn open(program: &Path, timeout: Duration, answers: Answers) -> Result<Self, Failed> {
        let mut tab = Self::start(program, timeout, answers)?;
        tab.attach()?;
        Ok(tab)
    }

    fn attach(&mut self) -> Result<(), Failed> {
        let target = self.ask("Target.createTarget", json!({ "url": "about:blank" }))?;
        let attach = json!({ "targetId": target["targetId"], "flatten": true });
        let attached = self.ask("Target.attachToTarget", attach)?;
        self.session = attached["sessionId"].as_str().map(str::to_owned);
        self.ask("Fetch.enable", json!({ "patterns": [{ "urlPattern": "http*" }] })).map(drop)
    }

    fn start(program: &Path, timeout: Duration, answers: Answers) -> Result<Self, Failed> {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let folder = loop {
            let count = COUNT.fetch_add(1, Ordering::Relaxed);
            let name = format!("canvas-browser-{}-{count}", std::process::id());
            let folder = std::env::temp_dir().join(name);
            // Only for this user, and not one that is there already, such as from a process that was
            // stopped and had the same number.
            match private(&folder) {
                Ok(()) => break folder,
                Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
                Err(error) => return Err(broken(error)),
            }
        };
        let mut profile = OsString::from("--user-data-dir=");
        profile.push(&folder);
        let mut args: Vec<OsString> = [
            "--headless",
            "--remote-debugging-pipe",
            "--no-first-run",
            "--no-startup-window",
            "--disable-extensions",
            "--disable-background-networking",
            "--disable-component-update",
            "--disable-sync",
            "--mute-audio",
            "--hide-scrollbars",
            // Nothing goes to the network or to this machine's ports, whatever a page asks for: all
            // of it would go through a proxy that is not there.
            "--proxy-server=socks5://127.0.0.1:1",
            "--proxy-bypass-list=<-loopback>",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            // The same colours and the same edges of letters on every machine.
            "--force-color-profile=srgb",
            "--font-render-hinting=none",
            "--disable-lcd-text",
            "--autoplay-policy=no-user-gesture-required",
            // Calls between browsers would go past the proxy.
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
            // WebGL on a machine that has no graphics processor.
            "--enable-unsafe-swiftshader",
            // Containers often have little shared memory.
            "--disable-dev-shm-usage",
        ]
        .map(OsString::from)
        .to_vec();
        args.push(profile);
        let started = fonts(&folder).and_then(|set| launch(program, args, set));
        let (mut child, stdin, stdout) = match started {
            Ok(started) => started,
            Err(error) => {
                let _ = std::fs::remove_dir_all(&folder);
                return Err(Failed::Browser(error.to_string()));
            }
        };
        let (send, heard) = channel();
        thread::spawn(move || {
            // Each message ends with a zero.
            for message in BufReader::new(stdout).split(0).map_while(Result::ok) {
                let Ok(message) = serde_json::from_slice(&message) else { continue };
                if send.send(message).is_err() {
                    break;
                }
            }
        });
        let (send, why) = channel();
        if let Some(stderr) = child.stderr.take() {
            thread::spawn(move || {
                // It says a lot here, such as `[7:7:1223/001734.57:FATAL:file.cc(1)] No sandbox.`
                for line in BufReader::new(stderr).split(b'\n').map_while(Result::ok) {
                    let line = String::from_utf8_lossy(&line);
                    if let Some((_, fatal)) = line.split_once(":FATAL:")
                        && let Some((_, why)) = fatal.split_once("] ")
                    {
                        let _ = send.send(why.trim().chars().take(500).collect());
                    }
                }
            });
        }
        Ok(Self { child, stdin, heard, why, session: None, timeout, next: 0, answers, folder })
    }

    /// The browser is gone. Its last words may come a moment after that.
    fn stopped(&self) -> Failed {
        Failed::Browser(match self.why.recv_timeout(Duration::from_secs(1)) {
            Ok(why) => format!("it stopped. It said: {why}"),
            Err(_) => "it stopped".into(),
        })
    }

    /// Give the browser a command, and answer with its number.
    fn tell(&mut self, method: &str, params: Value) -> Result<u64, Failed> {
        self.next += 1;
        let mut message = json!({ "id": self.next, "method": method, "params": params });
        if let Some(session) = &self.session {
            message["sessionId"] = json!(session);
        }
        let mut text = message.to_string().into_bytes();
        text.push(0);
        self.stdin.write_all(&text).map_err(|_| self.stopped())?;
        Ok(self.next)
    }

    /// Answer a request of the page.
    fn serve(&mut self, asked: &Value) -> Result<(), Failed> {
        let request = &asked["request"];
        let text = |name: &str| request[name].as_str().unwrap_or_default();
        let Some(Reply { status, kind, body }) = (self.answers)(text("method"), text("url")) else {
            let no = json!({ "requestId": asked["requestId"], "errorReason": "BlockedByClient" });
            return self.tell("Fetch.failRequest", no).map(drop);
        };
        let answer = json!({
            "requestId": asked["requestId"], "responseCode": status,
            "responseHeaders": [{ "name": "Content-Type", "value": kind }],
            "body": STANDARD.encode(body),
        });
        self.tell("Fetch.fulfillRequest", answer).map(drop)
    }

    /// Give the browser a command and wait for its answer.
    pub fn ask(&mut self, method: &str, params: Value) -> Result<Value, Failed> {
        let id = self.tell(method, params)?;
        let until = Instant::now() + self.timeout;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let mut answer = self.heard.recv_timeout(left).map_err(|error| match error {
                RecvTimeoutError::Timeout => Failed::TimedOut(self.timeout),
                RecvTimeoutError::Disconnected => self.stopped(),
            })?;
            if answer["id"] != id {
                match answer["method"].as_str() {
                    Some("Inspector.targetCrashed") => return Err(Failed::Crashed),
                    Some("Fetch.requestPaused") => self.serve(&answer["params"])?,
                    _ => {}
                }
                continue;
            }
            if let Some(why) = answer["error"]["message"].as_str() {
                return Err(Failed::Browser(format!("{method}: {why}")));
            }
            return Ok(answer["result"].take());
        }
    }

    /// Run a script on the page and wait for what it promises.
    pub fn run(&mut self, code: String) -> Result<Value, Failed> {
        let params = json!({ "expression": code, "awaitPromise": true, "returnByValue": true });
        let mut answer = self.ask("Runtime.evaluate", params)?;
        let thrown = &answer["exceptionDetails"];
        if !thrown.is_null() {
            // Only an error has a description. Anything else that is thrown is a value.
            let (it, more) = (&thrown["exception"], thrown["text"].as_str().unwrap_or_default());
            let why = it["description"].as_str().or(it["value"].as_str()).unwrap_or(more);
            return Err(Failed::Page(why.to_owned()));
        }
        let value = answer["result"]["value"].take();
        match value["thrown"].as_str() {
            Some(why) => Err(Failed::Page(why.to_owned())),
            None => Ok(value),
        }
    }

    /// Use the mouse or the keys, as a person does.
    pub fn act(&mut self, act: &Value) -> Result<(), Failed> {
        let mouse = |kind: &str, at: &Value, button: &str| {
            json!({
                "type": kind, "x": at["x"], "y": at["y"], "button": button, "clickCount": 1,
                "modifiers": if at["ctrl"] == true { 2 } else { 0 },
            })
        };
        if let Some(at) = act.get("press") {
            for (kind, button) in
                [("mouseMoved", "none"), ("mousePressed", "left"), ("mouseReleased", "left")]
            {
                self.ask("Input.dispatchMouseEvent", mouse(kind, at, button))?;
            }
        }
        if let Some(at) = act.get("move") {
            self.ask("Input.dispatchMouseEvent", mouse("mouseMoved", at, "none"))?;
        }
        if let Some(text) = act["type"].as_str() {
            self.ask("Input.insertText", json!({ "text": text }))?;
        }
        if let Some(name) = act["key"].as_str() {
            let known = KEYS.iter().find(|(known, _)| *known == name);
            let Some((_, code)) = known else {
                return Err(Failed::Browser(format!("there is no key {name}")));
            };
            let mut key = json!({ "key": name, "code": name, "windowsVirtualKeyCode": code });
            if name == "Space" {
                key["key"] = json!(" ");
            }
            for kind in ["keyDown", "keyUp"] {
                key["type"] = json!(kind);
                // Only these write something, and Enter presses a button by it.
                match (kind, name) {
                    ("keyDown", "Enter") => key["text"] = json!("\r"),
                    ("keyDown", "Space") => key["text"] = json!(" "),
                    _ => drop(key.as_object_mut().and_then(|key| key.remove("text"))),
                }
                self.ask("Input.dispatchKeyEvent", key.clone())?;
            }
        }
        Ok(())
    }

    /// A picture of the page as it is, as a PNG file.
    pub fn shot(&mut self, mut how: Value) -> Result<Vec<u8>, Failed> {
        how["format"] = json!("png");
        let shot = self.ask("Page.captureScreenshot", how)?;
        STANDARD.decode(shot["data"].as_str().unwrap_or_default()).map_err(broken)
    }
}

/// The browsers that Playwright has fetched, the newest first.
fn playwright() -> impl Iterator<Item = PathBuf> {
    let set = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let home = || match cfg!(windows) {
        true => set("LOCALAPPDATA"),
        false => set("HOME").map(|home| home.join(".cache")),
    };
    let folder = set("PLAYWRIGHT_BROWSERS_PATH").or_else(|| Some(home()?.join("ms-playwright")));
    let entries = folder.and_then(|folder| std::fs::read_dir(folder).ok()).into_iter().flatten();
    let mut found: Vec<(u32, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let number = entry.file_name().to_str()?.strip_prefix("chromium-")?.parse().ok()?;
            Some((number, entry.path()))
        })
        .collect();
    found.sort_by_key(|(number, _)| std::cmp::Reverse(*number));
    let inside = match cfg!(windows) {
        true => ["chrome-win64/chrome.exe", "chrome-win/chrome.exe"],
        false => ["chrome-linux64/chrome", "chrome-linux/chrome"],
    };
    found.into_iter().flat_map(move |(_, folder)| inside.map(|program| folder.join(program)))
}

/// Make a folder that only this user can open.
pub fn private(folder: &Path) -> std::io::Result<()> {
    // On Windows the folder for temporary files is the user's own already.
    #[cfg_attr(windows, expect(unused_mut))]
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(folder)
}

/// What tells the browser how to draw letters. A Linux machine has settings for that, which Chromium
/// follows, and most of them move the edges of letters to whole pixels. The machine's fonts stay.
fn fonts(folder: &Path) -> std::io::Result<Option<(&'static str, PathBuf)>> {
    const NAME: &str = "FONTCONFIG_FILE";
    // Where fontconfig looks. If the settings are nowhere there, it knows better than we do.
    let set = |name: &str| std::env::var_os(name).filter(|it| !it.is_empty()).map(PathBuf::from);
    let folders = [set("FONTCONFIG_PATH"), Some("/etc/fonts".into())];
    let known = folders.into_iter().flatten().map(|folder| folder.join("fonts.conf"));
    // The browser starts in another folder.
    let known = known.filter_map(|file| std::path::absolute(file).ok());
    let own = set(NAME).or_else(|| known.into_iter().find(|file| file.is_file()));
    let Some(own) = own.as_deref().and_then(Path::to_str).filter(|_| !cfg!(windows)) else {
        return Ok(None);
    };
    let own = own.replace('&', "&amp;").replace('<', "&lt;");
    let set = ["pattern", "font"].map(|target| {
        format!(
            "<match target=\"{target}\">\
             <edit name=\"antialias\" mode=\"assign\"><bool>true</bool></edit>\
             <edit name=\"hinting\" mode=\"assign\"><bool>false</bool></edit>\
             <edit name=\"autohint\" mode=\"assign\"><bool>false</bool></edit>\
             <edit name=\"hintstyle\" mode=\"assign\"><const>hintnone</const></edit>\
             <edit name=\"rgba\" mode=\"assign\"><const>none</const></edit></match>"
        )
    });
    let file = folder.join("fonts.conf");
    let text = format!(
        "<?xml version=\"1.0\"?><!DOCTYPE fontconfig SYSTEM \"fonts.dtd\"><fontconfig>\
         <include ignore_missing=\"yes\">{own}</include>{}</fontconfig>",
        set.concat()
    );
    std::fs::write(&file, text)?;
    Ok(Some((NAME, file)))
}

/// Start the browser. Also answers with where to write to it, and where to read what it says.
#[cfg(unix)]
fn launch(
    program: &Path,
    args: Vec<OsString>,
    set: Option<(&str, PathBuf)>,
) -> std::io::Result<(Child, PipeWriter, PipeReader)> {
    let ((its_in, to), (from, its_out)) = (pipe()?, pipe()?);
    let mut command = Command::new("/bin/sh");
    command.args(["-c", START]).arg(program).args(args).envs(set);
    // Chromium does not start its own sandbox for the root user, as in most containers.
    if rustix::process::geteuid().is_root() {
        command.arg("--no-sandbox");
    }
    command.current_dir("/").stdin(its_in).stdout(its_out).stderr(Stdio::piped());
    Ok((command.spawn()?, to, from))
}

/// Start the browser. Also answers with where to write to it, and where to read what it says.
///
/// Windows has no third and fourth file. The browser is told the numbers of its ends of the pipes.
#[cfg(windows)]
fn launch(
    program: &Path,
    args: Vec<OsString>,
    set: Option<(&str, PathBuf)>,
) -> std::io::Result<(Child, PipeWriter, PipeReader)> {
    use std::{
        os::windows::io::{AsRawHandle, RawHandle},
        sync::{Mutex, PoisonError},
    };
    use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};

    // Whatever starts while a pipe can be inherited gets it, and would keep it open.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    let ((its_in, to), (from, its_out)) = (pipe()?, pipe()?);
    let share = |handle: RawHandle| {
        // SAFETY: the handle is open, because `its_in` and `its_out` live to the end of this function.
        match unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } {
            0 => Err(std::io::Error::last_os_error()),
            _ => Ok(handle as usize),
        }
    };
    let (reads, writes) = (share(its_in.as_raw_handle())?, share(its_out.as_raw_handle())?);
    let mut command = Command::new(program);
    command
        .args(args)
        .envs(set)
        .arg(format!("--remote-debugging-io-pipes={reads},{writes}"))
        // An administrator's browser would start itself again without those rights, and without us.
        .arg("--do-not-de-elevate");
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    Ok((command.spawn()?, to, from))
}

impl Drop for Tab {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        // Its other processes end a moment after it, and may still write.
        for _ in 0..80 {
            if std::fs::remove_dir_all(&self.folder).is_ok() {
                break;
            }
            thread::sleep(Duration::from_millis(25));
        }
    }
}
