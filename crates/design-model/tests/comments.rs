use design_model::{ReadError, Status, Thread, now_after};
use serde_json::{Value, json};

fn thread(comments: Value) -> Thread {
    let file = json!({ "version": 1, "comments": comments });
    Thread::read(file.to_string().as_bytes()).unwrap()
}

fn said(kind: &str, at: u32, body: &str) -> Value {
    json!({ "id": format!("c-{at}"), "author": { "kind": kind, "name": "Dana" }, "body": body,
        "createdAt": format!("2026-12-22T09:00:0{at}.000Z") })
}

#[test]
fn the_example_reads_and_writes_back_the_same() {
    let bytes = include_bytes!("../../../examples/approvals/comments/oldest-first.json");
    let read = Thread::read(bytes).unwrap();
    assert_eq!(read.anchor.elements, ["first-request"]);
    let (was, now): (Value, Value) =
        (serde_json::from_slice(bytes).unwrap(), serde_json::from_slice(&read.to_file()).unwrap());
    assert_eq!(was, now);
}

#[test]
fn what_a_newer_version_wrote_is_kept_or_refused() {
    let file = r#"{"version":1,"status":"parked","mood":1,"anchor":{"region":[1]},"comments":[]}"#;
    let read = Thread::read(file.as_bytes()).unwrap();
    assert_eq!(read.status, Status::Other("parked".into()));
    let written = String::from_utf8(read.to_file()).unwrap();
    assert!(written.contains("mood") && written.contains("region") && written.contains("parked"));
    let newer = Thread::read(br#"{"version":2}"#);
    assert!(matches!(newer, Err(ReadError::Newer { found: 2, .. })));
}

#[test]
fn a_thread_waits_on_claude_when_it_was_asked_and_has_not_answered() {
    let (person, claude) = ("person", "claude");
    let copied = |at, body| {
        let mut comment = said(person, at, body);
        comment["via"] = json!("copy");
        comment
    };
    for (waits, comments) in [
        (false, json!([])),
        (false, json!([said(person, 1, "Nice")])),
        (true, json!([said(person, 1, "@Claude, make it blue")])),
        (false, json!([said(person, 1, "mail me@claude.example or @claudette")])),
        (true, json!([said(person, 1, "Shorter, @AI?")])),
        (false, json!([said(person, 1, "mail me@ai.example or @aisha")])),
        (false, json!([said(person, 1, "It uses @ai-kit/react, @ai/core and @ai.core")])),
        (true, json!([said(person, 1, "Bluer, @ai. Or not")])),
        (false, json!([said(person, 1, "@claude hi"), said(claude, 2, "Done")])),
        (
            true,
            json!([
                said(person, 3, "Bluer"),
                said(person, 1, "@claude hi"),
                said(claude, 2, "Done")
            ]),
        ),
        (true, json!([said(person, 1, "@claude hi"), said(person, 2, "And bold")])),
        (true, json!([said(person, 1, "@claude hi"), said(person, 2, " ")])),
        // What came back from a copy is not said to Claude. An answer to it can be.
        (false, json!([copied(1, "@claude hi")])),
        (false, json!([copied(1, "@claude hi"), said(person, 2, "Yes")])),
        (true, json!([copied(1, "Bluer"), said(person, 2, "@claude do that")])),
        (false, json!([said(claude, 1, "Done"), copied(2, "Not blue enough")])),
        // Nor does it take back what was asked here.
        (true, json!([said(person, 1, "@claude hi"), copied(2, "Not blue enough")])),
    ] {
        assert_eq!(thread(comments.clone()).needs_claude(), waits, "{comments}");
    }
    let mut sent = said(person, 1, "Make it blue");
    sent["toClaude"] = json!(true);
    let mut sent = thread(json!([sent]));
    assert!(sent.needs_claude());
    sent.status = Status::Resolved;
    assert!(!sent.needs_claude());
}

#[test]
fn ids_that_repeat_or_cannot_be_stored_are_replaced_the_same_way_each_time() {
    let mut comments = [said("person", 1, "a"), said("person", 2, "b"), said("person", 3, "c")];
    comments[1]["id"] = json!("c-1");
    comments[2]["id"] = json!("../x");
    let read = thread(json!(comments));
    let ids: Vec<_> = read.comments.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, ["c-1", "c-2", "c-3"]);
    assert_eq!(read, thread(json!(comments)));
}

#[test]
fn an_answer_comes_after_what_it_answers_whatever_the_clocks_say() {
    let now = now_after(None);
    assert!(now.len() == 24 && now.starts_with("20") && now.ends_with('Z'), "{now}");
    for (time, after) in [
        ("2099-12-31T23:59:59.999Z", "2100-01-01T00:00:00.000Z"),
        ("2096-02-29T09:00:00Z", "2096-02-29T09:00:00.001Z"),
        ("2099-01-01T01:00:00.25+02:00", "2098-12-31T23:00:00.251Z"),
        ("2099-01-01T01:00:00.123456-01:30", "2099-01-01T02:30:00.124Z"),
    ] {
        let mut last = said("person", 1, "a");
        last["createdAt"] = json!(time);
        assert_eq!(now_after(thread(json!([last])).last()), after, "{time}");
    }
    for time in [
        "",
        "yesterday",
        "2099",
        "2099-01-01T01:00:00",
        "2099-01-01T01:00:00é",
        "+099-01-01T01:00:00Z",
    ] {
        let mut last = said("person", 1, "a");
        last["createdAt"] = json!(time);
        let last = thread(json!([last]));
        assert_eq!(last.comments[0].millis(), 0, "{time}");
    }
    let mut whole_second = said("person", 1, "a");
    whole_second["createdAt"] = json!("2026-12-22T09:00:01Z");
    let mut soon_after = said("claude", 0, "b");
    soon_after["createdAt"] = json!("2026-12-22T09:00:01.200Z");
    assert_eq!(thread(json!([soon_after, whole_second])).comments[0].body, "a");
}
