//! The checker against the real starter kit.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use canvas_tsx::read;
use design_check::{
    Board, Catalog, Control, Drawn, Finding, Kit, Rules, Severity, Tokens, Words, variables_in,
};
use design_model::{Artboard, Manifest};
use serde_json::{Value, json};

fn repo(path: &str) -> PathBuf {
    Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../..").join(path)
}

fn json_file(path: &str) -> Value {
    serde_json::from_slice(&std::fs::read(repo(path)).unwrap()).unwrap()
}

fn starter() -> Kit {
    let mut base = json_file("vendor/canvas-design/tokens/base.json");
    let own = json_file("starter-kit/kit/tokens/base.json");
    for (group, tokens) in own.as_object().unwrap() {
        base[group] = tokens.clone();
    }
    Kit {
        label: "Starter".into(),
        rules: Rules::read(&json_file("starter-kit/kit/rules.json")).unwrap(),
        catalog: Catalog::read(&json_file("starter-kit/kit/components/catalog.json")).unwrap(),
        tokens: Tokens::read(
            &json_file("starter-kit/kit/tokens/light.json"),
            &json_file("starter-kit/kit/tokens/dark.json"),
            &base,
        ),
        variables: variables_in(
            &std::fs::read_to_string(repo("starter-kit/kit/components/styles.css")).unwrap(),
        ),
    }
}

fn artboard(width: f64) -> Artboard {
    serde_json::from_value(
        json!({ "id": "inbox", "name": "Inbox", "x": 0, "y": 0, "width": width, "height": 800 }),
    )
    .unwrap()
}

fn check_on(width: f64, source: &str, drawn: &[Drawn]) -> Vec<Finding> {
    let reading = read("inbox.tsx", source).unwrap();
    Board { artboard: &artboard(width), reading: &reading, drawn }.check(&starter())
}

fn check(source: &str) -> Vec<Finding> {
    check_on(1280.0, source, &[])
}

/// The findings of one element or line of code, as `rule: message`.
fn say(jsx: &str) -> Vec<String> {
    let source = format!(
        "import {{ BarChart, Button, Dialog, DialogContent, Icon, Row, Stack, Text }} from '@kit';\nexport default function Inbox({{ wide, onAt }}) {{\n  return {jsx};\n}}\n"
    );
    check(&source).into_iter().map(|f| format!("{}: {}", f.rule, f.message)).collect()
}

fn rules(jsx: &str) -> Vec<String> {
    say(jsx).into_iter().map(|f| f.split(": ").next().unwrap().to_string()).collect()
}

#[test]
fn the_kits_own_examples_follow_the_kit() {
    let mut files = 0;
    let mut found = vec![];
    for folder in ["starter-kit/kit/examples", "examples/approvals/artboards"] {
        for entry in std::fs::read_dir(repo(folder)).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|e| e != "tsx") {
                continue;
            }
            files += 1;
            let name = path.file_name().unwrap().to_str().unwrap();
            for f in check(&std::fs::read_to_string(&path).unwrap()) {
                // The examples show every kind of button side by side, which a screen does not.
                if f.rule != "limit" {
                    found.push(format!("{name}:{} {}", f.line.unwrap(), f.message));
                }
            }
        }
    }
    // One row there is meant to be tighter than the scale, which a warning leaves room for.
    found.retain(|f| !(f.starts_with("screen.tsx") && f.contains("`6px`")));
    assert!(found.is_empty(), "{}", found.join("\n"));
    assert!(files > 40);
}

#[test]
fn raw_colours_are_found_wherever_they_are_written() {
    assert_eq!(
        say("<Text style={{ color: '#4d5762' }}>Hi</Text>"),
        [
            "raw-color: `#4d5762` is written out, not a color of the kit. Use `var(--color-text-muted)`, which is the same color."
        ]
    );
    let closest = say("<Row style={{ background: wide ? 'tomato' : 'var(--color-canvas)' }} />");
    assert!(closest[0].contains("`tomato`") && closest[0].contains("`var(--color-danger)`"));
    for jsx in [
        "<Row style={{ border: `1px solid ${wide} rgb(0 0 0 / 0.2)` }} />",
        "<Row style={{ '--glow': '#fff' }} />",
        "<svg fill=\"#123456\" />",
        "<Row className=\"bg-[#fff]\" />",
        "<style>{`.a { color: #123; }`}</style>",
        "<Row ref={(el) => { el.style.color = '#123'; }} />",
        "[{ color: '#123456' }].map((o) => <Row key={o.color} style={o} />)",
    ] {
        assert_eq!(rules(jsx), ["raw-color"], "{jsx}");
    }
    let constant = check(
        "import { Row } from '@kit';\nconst brand = { 500: '#123456' };\nexport default () => <Row style={{ color: brand[500] }} />;",
    );
    assert_eq!((constant[0].rule.as_str(), constant[0].line), ("raw-color", Some(2)));
}

#[test]
fn what_only_looks_like_a_colour_is_left_alone() {
    for jsx in [
        "<Text>#fff and red</Text>",
        "<Text>{wide ? '#1042' : '#fade'}</Text>",
        "<a href=\"#add\" title=\"#fff\" data-x=\"red\" />",
        "[{ id: '#a1b2c3', order: '#104200', name: 'red' }].map((o) => <Text key={o.id}>{o.order}</Text>)",
        "<Row style={{ color: 'inherit', background: 'transparent', fill: 'currentColor' }} />",
        "<Row style={{ gridArea: 'red', background: 'color-mix(in srgb, var(--color-accent) 20%, transparent)' }} />",
    ] {
        let found = rules(jsx);
        assert!(!found.contains(&"raw-color".into()), "{jsx}: {found:?}");
    }
}

#[test]
fn a_word_the_code_compares_with_is_not_a_look() {
    for jsx in [
        "<Row style={{ color: wide === 'red' ? 'var(--color-danger)' : 'var(--color-text)' }} />",
        "<Text style={{ textTransform: wide === 'uppercase' ? 'none' : 'capitalize' }}>a</Text>",
        "<Row style={{ gap: wide === '13px' ? 0 : 'var(--space-2)' }} />",
    ] {
        assert_eq!(rules(jsx), [] as [&str; 0], "{jsx}");
    }
}

#[test]
fn the_nearest_colour_is_one_for_that_use() {
    // White is also `accent-text`, which would turn dark behind anything.
    let behind = say("<Row style={{ background: '#ffffff' }} />");
    assert!(!behind[0].contains("-text)`"), "{behind:?}");
    // A gray is closer to the kit's grays than to a color that is as light.
    for gray in ["#7a7a7a", "#8a8a8a", "#9b9b9b", "#444444", "#d0d0d0"] {
        let found = say(&format!("<Row style={{{{ background: '{gray}' }}}} />"));
        let tinted = ["accent", "danger", "warning", "success"];
        assert!(!tinted.iter().any(|t| found[0].contains(&format!("--color-{t}"))), "{found:?}");
    }
    // Words may take it.
    assert_eq!(rules("<Text style={{ color: '#ffffff' }}>a</Text>"), ["raw-color"]);
}

#[test]
fn a_colour_the_kit_allows_is_allowed_everywhere() {
    let mut kit = starter();
    kit.rules.palette.allow = vec!["#ABCDEF".into()];
    let source = "const brand = { main: '#abcdef' };\nexport default () => <svg fill=\"#abcdef\" style={{ color: brand.main }} />;";
    let reading = read("a.tsx", source).unwrap();
    let found = Board { artboard: &artboard(1280.0), reading: &reading, drawn: &[] }.check(&kit);
    assert_eq!(found, []);
    assert_eq!(check(source).len(), 2);
}

#[test]
fn a_style_object_is_read_wherever_it_is() {
    let found = |rest: &str| {
        let source = format!("const tone = 'a';\n{rest}");
        check(&source).into_iter().map(|f| f.rule).collect::<Vec<_>>()
    };
    for source in [
        "const card = { padding: 13, color: 'red' };\nexport default () => <div style={card} />;",
        "const card = { padding: 13, color: 'red' };\nexport default () => <div style={{ ...card, top: 0 }} />;",
        "const looks = { a: { padding: 13, color: 'red' } };\nexport default () => <div style={looks[tone]} />;",
        "export default () => <div style={{ padding: { a: 13 }[tone], color: { a: 'red' }[tone] }} />;",
    ] {
        assert_eq!(found(source), ["off-scale", "raw-color"], "{source}");
    }
    // `gap` is only what this look is called, and an order only decides which look there is.
    for source in [
        "const looks = { gap: { flexGrow: 3 } };\nexport default () => <div style={looks[tone]} />;",
        "const order = { id: '#1042', width: 13, gap: 13 };\nconst late = {};\nexport default () => <div style={order.id ? late : undefined} />;",
    ] {
        assert_eq!(found(source), [] as [&str; 0], "{source}");
    }
    // The same names in something that is not a style.
    let data = "const card = { padding: 13, color: 'red' };\nexport default () => <div title={card.color} />;";
    assert!(!found(data).contains(&"off-scale".into()));
}

#[test]
fn a_stylesheet_is_read_under_any_name() {
    let found = check(
        "const looks = `.a { --space-Mine: 4px; color: #123456; padding: 13px; }`;\nexport default () => <><style>{looks}</style><p className=\"a\" style={{ height: 'var(--space-Mine)' }} /></>;",
    );
    let found: Vec<_> = found.iter().map(|f| f.rule.as_str()).collect();
    assert_eq!(found, ["raw-color", "off-scale"]);
}

#[test]
fn a_component_says_what_its_colours_are() {
    let mut kit = starter();
    let badge = json!({ "components": [{ "name": "Badge", "props": {
        "color": { "type": "enum", "options": ["red", "green"] } } }] });
    kit.catalog = Catalog::read(&badge).unwrap();
    let source = "import { Badge } from '@kit';\nexport default () => <><Badge color=\"red\" /><Badge color=\"rde\" /></>;";
    let reading = read("a.tsx", source).unwrap();
    let found = Board { artboard: &artboard(1280.0), reading: &reading, drawn: &[] }.check(&kit);
    let found: Vec<_> = found.iter().map(|f| f.rule.as_str()).collect();
    assert_eq!(found, ["unknown-value"]);
}

#[test]
fn a_kit_without_a_catalog_does_not_doubt_its_components() {
    let kit = Kit { catalog: Catalog::default(), ..starter() };
    let reading =
        read("a.tsx", "import { Tile } from '@kit';\nexport default () => <Tile />;").unwrap();
    let found = Board { artboard: &artboard(1280.0), reading: &reading, drawn: &[] }.check(&kit);
    assert_eq!(found, []);
}

#[test]
fn sizes_come_from_the_scales() {
    assert_eq!(
        say("<Row style={{ paddingInline: 13 }} />"),
        [
            "off-scale: `13px` is not on the kit's space scale. The closest is `var(--space-3)`, 0.75rem."
        ]
    );
    assert!(
        say("<Row style={{ gap: '16px' }} />")[0].ends_with("`var(--space-4)`, which is the same.")
    );
    assert_eq!(rules("<Row style={{ margin: '0 auto 7px var(--space-2)' }} />"), ["off-scale"]);
    assert_eq!(rules("<Row style={{ marginTop: -5 }} />"), ["off-scale"]);
    assert!(
        say("<Row style={{ marginTop: -13 }} />")[0]
            .ends_with("The closest is `calc(-1 * var(--space-3))`, -0.75rem.")
    );
    assert!(
        say("<Text style={{ fontWeight: 650 }}>a</Text>")[0].contains("`var(--weight-semibold)`")
    );
    assert_eq!(rules("<Text style={{ fontFamily: 'Papyrus, fantasy' }}>a</Text>"), ["off-scale"]);
    assert_eq!(
        rules("<Row style={{ boxShadow: '0 1px 2px var(--color-border)' }} />"),
        [] as [&str; 0]
    );
    for jsx in [
        "<Row style={{ gap: 0, padding: 'var(--space-4) 0', margin: 'auto', borderRadius: '50%' }} />",
        "<Row style={{ gap: onAt * 13, padding: `${onAt}px`, width: 313, rowGap: 'calc(var(--space-2) + 1px)' }} />",
        "[{ margin: 0.32, gap: 13 }].map((o) => <Text key={o.gap}>{o.margin}</Text>)",
    ] {
        assert_eq!(rules(jsx), [] as [&str; 0], "{jsx}");
    }
}

#[test]
fn variables_the_kit_does_not_have_are_named() {
    assert_eq!(
        say("<Row style={{ color: 'var(--color-text-mutd)' }} />"),
        [
            "unknown-token: The kit has no `--color-text-mutd`, so this has no effect. Did you mean `var(--color-text-muted)`?"
        ]
    );
    // Also one that is like none of its groups.
    let hints = |name: &str| {
        let found = say(&format!("<Row style={{{{ color: 'var(--{name})' }}}} />"));
        assert_eq!(found.len(), 1, "{found:?}");
        found[0].split_once("no effect. ").unwrap().1.to_string()
    };
    assert_eq!(hints("accent"), "Did you mean `var(--color-accent)`?");
    assert_eq!(hints("colour-accent"), "Did you mean `var(--color-accent)`?");
    assert_eq!(hints("text-2xl"), "Use one of the kit's tokens.");
    // Put together, or set by code.
    for fine in [
        "<Row style={{ color: 'var(--' + onAt + ')', background: 'var(--tone-' + onAt + ')' }} />",
        "<Row ref={(el) => el?.style.setProperty('--progress', '40%')} style={{ width: 'var(--progress)' }} />",
        "<><style>{'@property --angle { syntax: \"<angle>\"; inherits: false; initial-value: 0deg }'}</style><Row style={{ rotate: 'var(--angle)' }} /></>",
    ] {
        assert_eq!(say(fine), [] as [&str; 0], "{fine}");
    }
    // The styles of an app are not known here.
    let own = "import '../../src/app.css';\nexport default () => <p style={{ color: 'var(--accent)' }}>a</p>;\n";
    assert!(check(own).iter().all(|f| f.rule != "unknown-token"));
    for jsx in [
        "<Row style={{ height: 'var(--row-height, 3rem)', gap: `var(--space-${onAt})` }} />",
        "<Row style={{ '--color-mine': 'var(--color-accent)', color: 'var(--color-mine)' }} />",
    ] {
        assert_eq!(rules(jsx), [] as [&str; 0], "{jsx}");
    }
}

#[test]
fn looks_the_kit_bans_are_found() {
    let found = say(
        "<Row style={{ background: 'linear-gradient(var(--color-accent), var(--color-canvas))' }} />",
    );
    assert_eq!(found, ["gradient: The kit has no gradients. Use one of its background colors."]);
    for (jsx, rule) in [
        ("<Row style={{ WebkitBackgroundClip: 'text' }} />", "gradient-text"),
        ("<Text style={{ textTransform: 'uppercase' }}>a</Text>", "all-caps"),
        ("<Row style={{ borderLeft: '4px solid var(--color-accent)' }} />", "side-stripe"),
        ("<Text style={{ letterSpacing: '0.08em' }}>a</Text>", "spaced-label"),
        ("<Row style={{ animation: 'float 3s infinite' }} />", "endless-motion"),
    ] {
        assert_eq!(rules(jsx), [rule], "{jsx}");
    }
}

#[test]
fn components_come_from_the_kit() {
    assert_eq!(
        say("<button>Send</button>"),
        ["off-kit: This button does not have the kit's look. Use `Button` or `IconButton`."]
    );
    assert_eq!(
        say("<a href=\"/\">Home</a>"),
        ["off-kit: This link does not have the kit's look. Use `Link` or `NavItem`."]
    );
    assert_eq!(
        say("<Card>Hi</Card>"),
        ["unknown-component: `Card` is not there when this runs. Import it from `@kit`."]
    );
    assert_eq!(
        say("<Button variant=\"loud\">Go</Button>"),
        [
            "unknown-value: `variant` of `Button` cannot be `loud`. Use `primary`, `secondary`, `ghost`, `danger` or `link`."
        ]
    );
    assert_eq!(rules("<Row gap={wide ? 9 : 4} />"), ["unknown-value"]);
    assert_eq!(rules("<Icon name=\"actvity\" />"), ["unknown-value"]);
    for jsx in [
        "<Button asChild><a href=\"#next\">Next</a></Button>",
        "<input type=\"hidden\" />",
        "<Row gap=\"4\" as=\"ul\" />",
        "<div><p>Fine</p></div>",
    ] {
        assert_eq!(rules(jsx), [] as [&str; 0], "{jsx}");
    }

    let found = check(
        "import { Buton as Go } from '@kit';\nimport * as Kit from '@kit';\nconst Mine = () => <p />;\nexport default () => <><Go /><Kit.Nope /><Kit.Row gap={11} /><Mine /></>;",
    );
    let found: Vec<_> =
        found.iter().map(|f| (f.rule.as_str(), f.element.as_deref().unwrap())).collect();
    assert_eq!(
        found,
        [
            ("unknown-component", "default/Go"),
            ("unknown-component", "default/Kit.Nope"),
            ("unknown-value", "default/Kit.Row"),
        ]
    );
    assert!(
        check("import { Buton } from '@kit';\nexport default () => <Buton />;")[0]
            .message
            .ends_with("Did you mean `Button`?")
    );
}

#[test]
fn one_primary_button_leads_each_view() {
    let two = "<Row><Button>Save</Button><Button variant=\"ghost\">Skip</Button><Button>Send</Button></Row>";
    let found =
        check(&format!("import {{ Button, Row }} from '@kit';\nexport default () => {two};"));
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].element.as_deref(), Some("default/Row/Button:3"));
    assert_eq!(rules("onAt.map((o) => <Button key={o}>Open</Button>)"), ["limit"]);
    assert_eq!(
        rules(
            "<Row><Button>New</Button><Dialog><DialogContent><Button>Save</Button></DialogContent></Dialog></Row>"
        ),
        [] as [&str; 0]
    );
    // Two branches are never there together, and what opens a dialog is still on the page.
    assert_eq!(
        rules("<Row>{wide ? <Button>Save</Button> : <Button>Send</Button>}</Row>"),
        [] as [&str; 0]
    );
    let prop = check(
        "import { Button } from '@kit';\nconst Shell = ({ actions, children }) => <div>{actions}{children}</div>;\nexport default () => <Shell actions={<Button>Save</Button>}><Button>Send</Button></Shell>;",
    );
    assert_eq!(prop.iter().map(|f| f.rule.as_str()).collect::<Vec<_>>(), ["limit"]);
    let branch = check(
        "import { Button } from '@kit';\nconst Shell = ({ actions, children }) => <div>{actions}{children}</div>;\nexport default ({ wide }) => <Shell actions={<Button>Save</Button>}>{wide && <Button>Send</Button>}</Shell>;",
    );
    assert_eq!(branch, []);
    let opener = check(
        "import { Button, Dialog, DialogContent, DialogTrigger, Row } from '@kit';\nexport default () => <Row><Button>New</Button><Dialog><DialogTrigger asChild><Button>Open</Button></DialogTrigger><DialogContent><Button>Save</Button></DialogContent></Dialog></Row>;",
    );
    assert_eq!(opener.len(), 1);
    assert!(opener[0].element.as_deref().unwrap().contains("DialogTrigger"));
}

#[test]
fn charts_keep_to_the_colours_there_are() {
    let series = |n: usize| {
        let all: Vec<String> = (0..n).map(|i| format!("{{ key: 's{i}', label: 'S' }}")).collect();
        format!(
            "<BarChart data={{onAt}} x=\"m\" label=\"Sales\" series={{[{}]}} />",
            all.join(", ")
        )
    };
    assert_eq!(rules(&series(6)), [] as [&str; 0]);
    assert_eq!(rules(&series(7)), ["chart-series"]);
}

#[test]
fn until_it_is_drawn_the_code_says_what_it_can() {
    let source = "import { Button, Text } from '@kit';\nexport default () => <div>\n  <Button>Go</Button>\n  <Button size=\"lg\" variant=\"ghost\">Skip</Button>\n  <Text style={{ color: 'var(--color-text-faint)', background: 'var(--color-text-muted)' }}>Hi</Text>\n</div>;";
    let phone = check_on(390.0, source, &[]);
    let found: Vec<_> = phone.iter().map(|f| (f.rule.as_str(), f.severity, f.line)).collect();
    assert_eq!(
        found,
        [("tap-target", Severity::Warning, Some(3)), ("contrast", Severity::Error, Some(5))]
    );
    assert_eq!(
        phone[0].message,
        "This is 36 px high to press, and a finger needs at least 44 px each way. Give it `size=\"lg\"`."
    );
    assert!(check_on(1280.0, source, &[]).iter().all(|f| f.rule != "tap-target"));
    // What a page measured takes the place of both guesses.
    let dark = Drawn { dark: true, ..Drawn::default() };
    assert_eq!(check_on(390.0, source, &[Drawn::default(), dark]), []);
    // One theme says nothing of the other.
    let half = check_on(390.0, source, &[Drawn::default()]);
    assert_eq!(half.len(), 1);
    assert!(half[0].message.contains("in the dark theme"), "{}", half[0].message);
}

#[test]
fn what_is_below_the_edge_is_told_once() {
    let source = "export default () => <div />;";
    let long = |dark| Drawn { dark, below: Some(120.0), ..Drawn::default() };
    let found = check_on(1280.0, source, &[long(false), long(true)]);
    let [one] = &found[..] else { panic!("{found:?}") };
    assert_eq!((one.rule.as_str(), one.severity), ("below-edge", Severity::Warning));
    assert!(one.message.starts_with("120 px of what it holds are below its edge."), "{one:?}");
}

#[test]
fn what_a_page_measured_is_held_to_the_rules() {
    let source = "import { Button, Text } from '@kit';\nexport default () => <div>\n  <Text>Hi</Text>\n  <Button>Go</Button>\n</div>;";
    let text = |element: &str, color: &str, background: Option<&str>, size, weight| Words {
        element: element.into(),
        color: color.into(),
        background: background.map(String::from),
        size,
        weight,
    };
    let white = Some("rgb(255, 255, 255)");
    let (words, button) = ("default/div/Text", "default/div/Button");
    let light = Drawn {
        dark: false,
        texts: vec![
            text(words, "rgb(118, 118, 118)", white, 14.0, 400.0),
            text(words, "rgb(255, 255, 255)", None, 14.0, 400.0),
        ],
        controls: vec![
            Control { element: button.into(), width: 60.0, height: 43.6 },
            Control { element: format!("{button}~2"), width: 20.0, height: 60.0 },
            // One that is not shown.
            Control { element: format!("{button}~3"), width: 0.0, height: 0.0 },
        ],
        below: None,
    };
    let dark = Drawn {
        dark: true,
        texts: vec![
            text(words, "color(srgb 0.51 0.51 0.51)", white, 14.0, 400.0),
            // Large text needs less.
            text(button, "rgb(130, 130, 130)", white, 24.0, 400.0),
            text(&format!("{words}~1"), "rgba(0, 0, 0, 0.4)", white, 14.0, 400.0),
        ],
        controls: vec![],
        below: None,
    };
    let found = check_on(390.0, source, &[light, dark]);
    let found: Vec<_> = found
        .iter()
        .map(|f| (f.element.as_deref().unwrap(), f.line.unwrap(), f.severity, f.message.as_str()))
        .collect();
    assert_eq!(
        found,
        [
            (
                words,
                3,
                Severity::Error,
                "This text is hard to read in the dark theme: its contrast is 2.8:1, and it needs 4.5:1. Use a stronger text color or another background from the kit."
            ),
            (
                button,
                4,
                Severity::Error,
                "This is 20 by 60 px to press, and a finger needs at least 44 px each way."
            ),
        ]
    );
}

#[test]
fn a_design_says_which_states_and_links_are_missing() {
    let mut design = json_file("examples/approvals/canvas.json");
    let add = |id: &str, more: Value| {
        let mut board = json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 10, "height": 10 });
        board.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        board
    };
    let boards = design["artboards"].as_array_mut().unwrap();
    boards.push(add("blank", json!({})));
    boards.push(add("unfilled", json!({ "kind": "state", "of": "inbox", "state": "loading" })));
    boards.push(add("lost", json!({ "kind": "state", "of": "gone", "state": "error" })));
    boards.push(add("poster", json!({ "kind": "visual" })));
    let flows = design["flows"].as_array_mut().unwrap();
    flows.push(json!({ "id": "a", "from": { "artboard": "inbox" }, "to": "nowhere" }));
    flows.push(
        json!({ "id": "b", "from": { "artboard": "inbox", "element": "old" }, "to": "request" }),
    );
    flows.push(
        json!({ "id": "c", "from": { "artboard": "inbox" }, "to": "inbox", "trigger": "delay" }),
    );
    let design = Manifest::read(design.to_string().as_bytes()).unwrap();

    let mut sources = BTreeMap::new();
    for id in ["inbox", "request", "inbox-empty"] {
        let file = repo("examples/approvals/artboards").join(format!("{id}.tsx"));
        sources.insert(id.to_string(), std::fs::read_to_string(file).unwrap());
    }
    for id in ["blank", "unfilled"] {
        // The second is a copy of the first, whose name its code keeps.
        sources.insert(id.into(), design_model::empty_source("blank"));
    }
    for id in ["lost", "poster"] {
        sources.insert(id.into(), "export default () => <p>Hi</p>;".into());
    }
    let readings = sources.iter().map(|(id, s)| (id.clone(), read("a.tsx", s).unwrap())).collect();
    let found = design_check::check_canvas(&starter(), &design, &sources, &readings);

    let states: Vec<_> = found
        .iter()
        .filter(|f| f.rule == "missing-state")
        .map(|f| (f.artboard.as_deref().unwrap(), f.missing.join(" ")))
        .collect();
    assert_eq!(
        states,
        [("inbox", "loading error".into()), ("request", "empty loading error".into())]
    );
    assert_eq!(
        found[0].message,
        "The screen \"Inbox\" has no artboard yet for when it is loading or showing an error. Add each as a `state` of `inbox`."
    );
    let loose: Vec<_> = found.iter().filter(|f| f.rule == "loose-state").collect();
    assert_eq!((loose.len(), loose[0].artboard.as_deref()), (1, Some("lost")));
    let flows: Vec<_> = found
        .iter()
        .filter(|f| f.rule == "broken-flow")
        .map(|f| (f.flow.as_deref().unwrap(), f.severity))
        .collect();
    let (error, warning) = (Severity::Error, Severity::Warning);
    assert_eq!(flows, [("a", error), ("b", error), ("c", warning), ("c", warning)]);
}

#[test]
fn broken_rules_say_everything_that_is_wrong() {
    let wrong = Rules::read(&json!({
        "version": 1,
        "contrast": { "text": "high" },
        "tapTarget": { "touch": "44px" },
        "banned": [{ "id": "x", "properties": [], "pattern": "(", "message": "No." }],
        "future": true
    }))
    .unwrap_err();
    assert_eq!(wrong.len(), 3);
    assert!(wrong[2].contains("the pattern `(` is not a regular expression"), "{}", wrong[2]);
    assert!(Rules::read(&json!({ "version": 2 })).unwrap_err()[0].contains("Update the plugin"));
    assert!(Rules::read(&json!({})).is_err());
    assert_eq!(Rules::read(&json!({ "version": 1 })).unwrap(), Rules::default());
    let starter = Rules::read(&json_file("starter-kit/kit/rules.json")).unwrap();
    assert_eq!((starter.banned.len(), starter.charts.max_series), (8, Some(6)));
}

#[test]
fn a_state_is_missing_while_it_looks_the_same_as_its_screen() {
    let board = |id: &str, extra: Value| {
        let mut board =
            json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 400, "height": 300 });
        board.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        board
    };
    let missing = |name: &str, tweaks: Value| {
        let design = json!({
            "version": 1, "title": "Inbox", "kit": "starter",
            "artboards": [
                board("inbox", json!({ "kind": "screen", "name": name })),
                board("wait", json!({ "kind": "state", "of": "inbox", "state": "loading" })),
            ],
            "tweaks": tweaks,
        });
        let design = Manifest::read(design.to_string().as_bytes()).unwrap();
        let source = "export default () => <p>Hi</p>;".to_string();
        let sources = BTreeMap::from([
            // A link has written an id into the code of the screen only.
            ("inbox".into(), source.replace("<p>", "<p data-dc-id=\"hi\">")),
            ("wait".into(), source),
        ]);
        design_check::check_canvas(&starter(), &design, &sources, &BTreeMap::new())
            .into_iter()
            .find(|f| f.rule == "missing-state")
            .is_some_and(|f| f.missing.contains(&"loading".to_string()))
    };
    assert!(missing("Inbox", json!({})));
    // A page that only presents has nothing to load.
    assert!(!missing("Landing page", json!({})));
    // The same code draws the state once a tweak says so.
    assert!(!missing("Inbox", json!({ "wait": { "status": "loading" } })));
}
