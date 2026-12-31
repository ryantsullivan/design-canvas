//! A page of a canvas in a real browser.

use std::{path::PathBuf, time::Duration};

use canvas_browser::{Reply, Sight, find, see};

#[test]
fn a_page_of_a_canvas_is_seen_with_no_port() {
    let bundled = PathBuf::from("/opt/pw-browsers/chromium");
    let Some(browser) = find().or_else(|| bundled.is_file().then_some(bundled)) else {
        assert!(std::env::var_os("CI").is_none(), "CI has to have a browser");
        return eprintln!("There is no Chromium here, so nothing was seen.");
    };
    let (send, asked) = std::sync::mpsc::channel();
    let answer = move |path: &str| {
        let _ = send.send(path.to_owned());
        let (status, kind, body) = match path {
            "/k/shop/?shop=a%20b" => (
                200,
                "text/html; charset=utf-8",
                "<!doctype html><body style='margin: 0'>
                <button style='position: absolute; top: 40px; left: 40px'>Add</button>
                <input style='position: absolute; top: 80px; left: 40px'>
                <div style='height: 3000px'></div><script type='module'>
                const [button, field] = document.querySelectorAll('button, input');
                const heard = [];
                button.onclick = (e) => heard.push(`click ${e.ctrlKey} ${e.isTrusted}`);
                field.onkeydown = (e) => heard.push(e.key);
                const [one, none, sent, away] = await Promise.all([
                    fetch('./numbers.json').then((it) => it.json()),
                    fetch('/none').then((it) => it.status),
                    fetch('/numbers.json', { method: 'POST' }).catch(() => 'refused'),
                    fetch('https://shop.example/').catch(() => 'refused'),
                ]);
                const middle = (it) => {
                    const at = it.getBoundingClientRect();
                    return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
                };
                const turns = [
                    { one, none, sent, away, act: [{ press: { ...middle(button), ctrl: true } }] },
                    { act: [{ press: middle(field) }, { type: 'tea' }, { key: 'Backspace' }, { key: 'Escape' }] },
                    { clips: [
                        { x: 0, y: 2990, width: 30, height: 10 },
                        { x: 0, y: 0, width: 8, height: 4, scale: 2 },
                    ] },
                ];
                window.seen = () => ({ ...turns.shift(), heard: [...heard], typed: field.value,
                    dark: matchMedia('(prefers-color-scheme: dark)').matches });</script>",
            ),
            "/k/shop/numbers.json" => (200, "application/json", "[1, 2]"),
            _ => (404, "text/plain", ""),
        };
        Reply { status, kind: kind.into(), body: body.into() }
    };
    let sight = Sight {
        address: "/k/shop/?shop=a%20b".into(),
        width: 400,
        height: 300,
        dark: true,
        ready: "new Promise((done) => {
            const look = () => (window.seen ? done(window.seen()) : setTimeout(look, 20));
            look();
        })"
        .into(),
    };
    let seen = see(&browser, Duration::from_secs(120), &sight, answer).expect("sees the page");
    let [first, _, last] = &seen.says[..] else { panic!("{:?}", seen.says) };
    assert_eq!(last["heard"], serde_json::json!(["click true true", "Backspace", "Escape"]));
    assert_eq!((&last["typed"], &last["dark"]), (&"te".into(), &true.into()));
    assert_eq!(first["one"], serde_json::json!([1, 2]));
    assert_eq!(first["none"], 404);
    assert_eq!((&first["sent"], &first["away"]), (&"refused".into(), &"refused".into()));
    // A PNG file has its size at its beginning.
    let size = |png: &Vec<u8>, at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
    let sizes = seen.pictures.iter().map(|png| (size(png, 16), size(png, 20)));
    assert_eq!(sizes.collect::<Vec<_>>(), [(30, 10), (16, 8)]);
    assert!(asked.iter().all(|path| path != "/numbers.json"), "nothing is sent");
}
