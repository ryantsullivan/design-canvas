# Parity checklist

design-canvas is at parity when every line is checked. A line is checked only when an automated test
or a scripted eval on `main` proves it; name that check when you tick it.

## Phase 1: a live canvas

- [ ] S1: `/design-canvas:new` and "design X" both open a canvas with a first artboard in under 60
      seconds
- [ ] S4: The brief asks at most three questions, and none when the prompt already answers them
- [x] C1: Pan, zoom and several artboards; the layers panel shows the nested tree of each
      (`canvas/e2e/open.spec.ts`, `panels.spec.ts`)
- [x] C2: A properties panel, a layers list and a floating toolbar over a selection; Cmd+\ toggles the
      properties (`canvas/e2e/panels.spec.ts`, `keyboard.spec.ts`)
- [x] C3: Drag, resize, align and distribute write back to the TSX and survive a reload
      (`canvas/e2e/engine.spec.ts`, `edit.spec.ts`)
- [x] C4: Double-click to retype text, written to the TSX by element id with no model call
      (`canvas/e2e/engine.spec.ts`, `edit.spec.ts`)
- [x] C5: Text, rectangles, ellipses, lines, artboards and notes come from the toolbar, each by one key, and
      a pen stores its strokes as SVG paths in the artboard (`canvas/e2e/engine.spec.ts`, `tools.spec.ts`)
- [x] C6: Layout guides on Shift+G; zoom to fit, to 100% and to the selection by key
      (`canvas/e2e/keyboard.spec.ts`)
- [x] C7: F6 moves between regions, Tab between artboards, Option+arrows move or reorder, Cmd+D
      duplicates and Cmd+G groups, each covered by a keyboard test (`canvas/e2e/keyboard.spec.ts`,
      `engine.spec.ts`)

## Phase 2: kits and states

- [x] C8: Claude adds a slider, colour, select or toggle that the person drags with no model call, and
      its value is saved (`canvas/e2e/engine.spec.ts`, `tweaks.spec.ts`)
- [ ] A1: "Make it darker and more minimal" changes every artboard in one turn, as suggestions
- [x] A2: A comment pinned to an element and sent to Claude reaches the session, the change lands, and the
      reply is in the same thread (`canvas/e2e/engine.spec.ts`; `crates/design-canvas/tests/hooks.rs` for
      waking a session that has ended its turn)
- [x] A3: Comments that are not sent to Claude stay for people; sticky notes are on the canvas and in git
      (`canvas/e2e/engine.spec.ts`, `comments.spec.ts`, `tools.spec.ts`)
- [x] A4: "Five directions" makes five artboards in a row, numbered; "mix 2 and 4" makes a sixth, and the
      person can use any of them for the artboard (`canvas/e2e/engine.spec.ts`, `variants.spec.ts`)
- [x] S5 (canvas): Wireframes switch to full fidelity in one action, all of them or the ones picked
      (`canvas/e2e/variants.spec.ts`)
- [x] A6: "Save what we have and try a completely different approach" saves a named exploration that Claude
      and the person can open, compare side by side and return to, whole or by the artboard
      (`crates/design-canvas/tests/explorations.rs`, `canvas/e2e/explorations.spec.ts`)
- [ ] S2: A photo of a sketch, a Word, PowerPoint and Excel file each become references that Claude cites in
      its first draft
- [ ] S3: Given the path of an existing repo, Claude reuses at least one of its components by import, not
      as a copy
- [x] A5: One request adds the empty, loading and error states beside a screen, and the checker lists any
      state still missing (`crates/design-canvas/tests/check.rs`, `canvas/e2e/states.spec.ts`)
- [x] D3: No raw colour or off-kit component reaches the person unseen: each is fixed or flagged first
      (`canvas/e2e/checks.spec.ts`)

## Phase 3: kits

- [x] D1: `/design-canvas:kit-from` turns a repo or a folder of brand files into a kit that passes the
      kit checker and exports as an installable kit plugin (`skills/kit-from/`, on tools tested in
      `crates/design-canvas/tests/make_kit.rs`)
- [x] D2: Several kit plugins installed; a default named in `.canvas/config.json`
      (`crates/design-canvas/tests/kits.rs`)
- [x] D4: A `locked` flag in the config stops other kits being chosen or the kit being edited
      (`crates/design-canvas/tests/kits.rs` and `make_kit.rs`)

## Phase 3: prototypes

- [x] P1: Hotspots link artboards, and Play runs the flow in place with transitions
      (`canvas/e2e/engine.spec.ts`, `play.spec.ts`; `crates/design-canvas/tests/links.rs`)

## Phase 3: hand-off

- [ ] H1: `/design-canvas:handoff` writes a folder that Claude Code builds the feature from, and the built
      feature matches the artboards (the folder, and that its screens look the same outside the canvas:
      `crates/design-canvas/tests/handoff.rs`, `canvas/e2e/handoff.spec.ts`; what Claude builds from it waits
      for a run of `evals/builds-from-handoff`)

## Phase 3: whiteboard

- [x] W1: Sticky notes, shapes, arrows and sections insert from the toolbar; arrows stay bound when the
      items they link move (`canvas/e2e/board.spec.ts`)
- [x] W2: A dropped image shows and a local video plays (`canvas/e2e/board.spec.ts`)
- [ ] W3: "Map out our onboarding plan" makes bound shapes, arrows and sections in under 60 seconds
- [x] W4: An area comment reaches the session, and Claude changes only the items inside it
      (`canvas/e2e/board.spec.ts`)
- [ ] W5: Forty notes become labelled theme sections; a plan becomes a timeline with the owner and date on
      each item
- [x] W6: Gap notes arrive as suggestions, drawn dashed, and each is accepted or rejected
      (`canvas/e2e/board.spec.ts`)
- [x] W7: `/design-canvas:new board` offers at least five templates: blank, retro, brainstorm, journey map
      and roadmap (`skills/new/`, `crates/design-canvas/tests/boards.rs`)
- [x] W8: The canvas can follow Claude's view while it works (`canvas/e2e/board.spec.ts`)
- [x] W9: A board of 3,000 items, about 3.5 MB, pans and zooms without dropped frames
      (`canvas/e2e/large.spec.ts`)
- [x] W10: Sending a board to doc-canvas and to deck-canvas each gives a structured result, and a board
      becomes linked wireframes (`crates/design-canvas/tests/board_export.rs`,
      `canvas/e2e/board-export.spec.ts`)
- [x] W11: A whole board or one section exports as PNG, SVG and PDF
      (`crates/design-canvas/tests/board_export.rs`, `canvas/e2e/board-export.spec.ts`)

## Phase 4: sharing and exports

- [x] E1: A design exports as PNG, PDF, a page or prototype in one HTML file, and a `.zip`; each opens
      correctly and the HTML prototype plays offline
      (`canvas/e2e/export.spec.ts`, `canvas/e2e/share.spec.ts`, `crates/design-canvas/tests/export.rs`)
- [x] E2: A design exports to PowerPoint, and goes to a deck as editable slides and to a document as an
      embedded artboard (`crates/design-canvas/tests/export.rs`)
- [x] R1: A reviewer without the plugin views a design and comments on it in an offline HTML copy, and the
      comments come back (`canvas/e2e/review-copy.spec.ts`, `crates/design-canvas/tests/export.rs`)

## Phase 5: rich media

- [x] P2: An artboard plays a local video, a WebGL shader and a 3D scene from bundled libraries
      (`canvas/e2e/media.spec.ts`)
- [x] E3: An animation artboard exports to MP4 (`canvas/e2e/video.spec.ts`,
      `crates/design-canvas/tests/film.rs`)

The lines of later phases are added when their phase starts.
