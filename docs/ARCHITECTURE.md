# Architecture

design-canvas is one process: the shared canvas engine from canvas-design (see
`vendor/canvas-design/engine/ARCHITECTURE.md`) linked with the design module. Claude Code starts it
over stdio from `.mcp.json`. It also serves the canvas on 127.0.0.1, port 4420 when it is free, where
a sandboxed, ephemeral cloud dev environment can forward it to the browser.

When another canvas plugin runs in the project with a compatible engine, the two share one port (the
engine's hub), and each keeps its own page. Ours is at `/k/design/`, for designs and boards, so it is
built with relative addresses. The other canvases can then show an artboard live (see "Pictures").

```
 Claude's tools ─┐                          ┌─ canvas page (React, Yjs)
                 ├─ live design (yrs) ─ TSX ─┼─ artboard frames (sandboxed)
 disk, git pull ─┘                          ├─ look (PNG)
                                            └─ embeds for other canvases
```

## The parts

- **Design model** (`crates/design-model`). `canvas.json`, `board.jsonl` and their checks. Pure Rust with
  no I/O.
- **Board layout** (`crates/board-layout`). Arranges the items of a board as a flow, a tree, a grid,
  themes or a timeline, and makes room for them. Pure Rust with no I/O. The layered and tree layouts
  come from `graphlay`.
- **Board drawing** (`crates/board-draw`). What a board looks like with no page open: the lines of its
  arrows, and all of it as HTML for the renderer. Pure Rust with no I/O.
- **Board conversion** (`crates/board-convert`). What a board says, in reading order, as a doc, as slides
  or as wireframes. Pure Rust with no I/O.
- **File reader** (`crates/file-reader`). Turns what somebody brings in into what a design can use: photos
  upright and smaller, and PDF, Word, PowerPoint and Excel files as Markdown with their pictures. Such a
  file can come from anywhere, so it is read in a process of its own (the same program, started again)
  with a limit to its time and memory.
- **App code** (`crates/app-code`). Finds the components of the app that a design is for, and brings one
  together with what it needs into a single module (see [The app's components](#the-apps-components)).
- **Design checker** (`crates/design-check`). Holds a design to its kit's `rules.json`, catalog and
  tokens. Pure functions over the manifest, the code and what a page measured, with no I/O.
- **Design module** (`crates/design-canvas`). The module the engine loads: the store that reads and
  writes design folders, the MCP tools, the routes the page calls and the
  `design-canvas-engine` binary.
- **Compiler.** Artboards compile in the engine, with the TSX module of the shared engine. It gives
  each element its `data-dc-id` and writes direct edits back through the syntax tree.
- **Canvas page** (`canvas/`). An infinite workspace of live artboards with selection, layers and
  properties, on the shared design system. See "The page and its frames" below.
- **Starter kit** (`starter-kit/`). The neutral kit that designs use until another is chosen. The
  plugin ships `starter-kit/kit/`. Other kits are plugins of their own, found by the engine.
- **Skills, agent, hooks and evals** (`skills/`, `agents/`, `hooks/`, `evals/`). The evals answer for
  the engine from `evals/mocks/engine/`. `scripts/check-evals.mjs` checks the suite in CI for free, and
  fails when a skill names a tool or a command that does not exist; the `Evals` workflow runs it
  against a model by hand.
  `scripts/design-canvas-engine hook <event>` runs them (in this repository `plugin/engine.sh` of the
  vendored canvas-design, which says when no engine can run), which reads files only and never the running
  engine. At the start of a session it says when the install is incomplete, and after a Write or Edit
  it says what is wrong with the artboard, also against its kit, or with the `canvas.json` or the
  `board.jsonl` that changed.
  It also announces comments that wait for Claude, at the start and with each prompt.
- **Listening.** The `listen` hook runs in the background (`asyncRewake`) and exits with code 2 to wake
  Claude when a comment to it arrives. The engine writes the ones made in its own page to
  `.design-canvas/posted/<pid>.json`, less those a tool has given out, where `<pid>` is the Claude
  process that both serve. `listeners/<pid>.json` says who listens and what Claude was woken for. The page
  asks `/asked` where the request in an open thread stands.

[`FORMAT.md`](FORMAT.md) is the contract between them: the files, and the live document.

## The page and its frames

The page holds no design of its own. It reads the live document, and writes to it as the person, so
undo is the person's alone (`canvas/src/undo.ts`). What Claude changes directly has an undo of its own in the engine
(`claudes.rs`): one step takes back all that Claude changed for one request, and what was only suggested is
a step of its own. What the person accepted is a step of the page's (`canvas/src/claudes.ts`), so Alt+Z takes back
whichever of the two came last. Both kinds keep what each thing was before and after a step, and take it
back with a three-way merge (`merge.ts` and `text.rs`), not with the undo of Yjs, which goes letter by letter
and would mix the words of two people. What others did beside a step stays. When both changed the same words or
the same value, or the result would not be code, the step is left and the page says so. A request ends when a hook, or
`await_requests`, writes `.design-canvas/asked`. Compiling and editing are plain functions of an artboard's source: the
page sends the source to `POST /api/design/compile` or `POST /api/design/edit`, gets the new source
back, and writes the difference into its own live text.

Besides React and the kit, an artboard can import the libraries in `canvas/libs/libraries.json`: motion,
and `three` with some of its parts. `canvas/libs/build.ts` builds each into one module in `dist/libs/`,
with its licence. A compiled artboard comes with the names of those it imports, the page fetches them
(`canvas/src/libraries.ts`) and sends them along with the code, and the frame makes modules of them. The
renderer behind `look` gets the same ones (`crates/design-canvas/src/libraries.rs`), with a stand-in for
the parts of `three` that need a graphics card, and an export has them inside. A component of the app that
brings its own `three` keeps it, with the same stand-in in the renderer.

Each artboard runs in a frame sandboxed with `allow-scripts` and nothing else, so it has no origin: it
cannot reach the page, its cookies or the engine. Its policy allows no requests either. The frame's
page is one self-contained file with React inside, and everything else comes over a private port: the
kit, the compiled artboard, and the design's own files as blobs. It answers with where each element
is. The page draws the selection, handles and guides over the frame and takes the pointer, except
while the person retypes text or plays the design. `canvas/src/protocol.ts` has every message.

To find words (`FindInDesign.tsx`), the page gives them to every frame, and each says with its layouts which
elements hold them and where (`canvas/frame/find.ts`), so words that a loop or a component writes are found too. Artboards
far from the window, which have no frame yet, start a few at a time for it. An artboard that shows a suggestion is
searched as suggested. `finding.ts` puts what was found in the
order it is read. The bar itself (`Find.tsx`) is shared with boards.

The kit panel (`canvas/src/KitView.tsx`, `canvas/src/kit.ts`) shows every token of the design's kit in the theme
on show. A kit is files in the project and not part of the live design, so a change to a token goes to
the engine (`crates/design-canvas/src/kit_page.rs`), which writes it into the kit's own file when the
checker finds nothing new wrong with it. The panel therefore has an undo of its own. While a colour is
picked, every frame shows it and nothing is written. Every page asks `/kit/look` every second and a half
and gets the kit again when the answer changes, so a change by Claude or on another page shows too. New
tokens restyle a frame; new components start it again.

A tweak changes an artboard's props, not its code. While the person drags a slider, the page only sends
the frame new props, so the artboard is drawn again as it stands, and nothing is compiled or saved. The
value goes into the live design when the slider is let go.

The dock at the foot of the canvas has the drawing tools (`canvas/src/tools.ts`, `drawing.ts`). What is
drawn on an artboard becomes one element in its code, placed freely inside the artboard's outermost
element, with the kit's own colours and sizes; `drawn.ts` writes it. A line and a pen stroke are an `svg`
that is picked, moved and resized as one. A sticky note is no part of any artboard and lives in
`canvas.json`.

A suggestion shows in a second frame over the artboard's own (`canvas/src/review.ts`). The page asks
`/merge` what the artboard would be with the suggestion in it, and again whenever either changes, so
what the person sees under After is exactly what accepting writes. The artboard's own frame goes on
underneath, and what is picked, measured and edited is always the design as it is now.

Playing runs every screen in a frame of its own (`canvas/src/player.ts` and `Play.tsx`), so what the person
does there never touches the artboard they edit. The frames of the screens that can come next are ready ahead,
and draw their artboard once the person goes there, so its timers and motion begin then. The transition
waits for that. The frame is told which elements lead on, finds the link under a
press or the pointer, and says which one to follow. The page makes the move, in the artboard's own
place or over the whole window.

The widths of a screen (`canvas/src/widths.ts` and `WidthsView.tsx`) are frames of the same kind, each as wide
as one of the kit's breakpoints, or as the artboard itself. `frames.ts` has what they share with the player:
a frame gets the kit, then its artboard, and after that only what changed.

A frame names the sets of sample data its artboard exports when it has drawn it, and draws the one the page
asks for. The choice is part of what the page shows, not of the design.

The Flow view (`canvas/src/Links.tsx`, `connectors.ts`) draws every link as a line from its hotspot to the
artboard it opens. A link is drawn by dragging, or chosen in the properties. Before a link from an element
is stored, the element's id is written into the code, as for a comment.

"All files" leads to the page of every kind of file, which the shared engine serves at `/k/home/`.
`crates/design-canvas/src/shared.rs` answers what it asks about designs and boards: what is in one, its picture, its
words and where they are, and what waits for the person. A link with `at` opens on that artboard, note or item. The
listener and the prompt hook also bring what was asked on that page to Claude.

An address without a design or a board shows all of ours (`canvas/src/HomeView.tsx`, `home.ts`, and
`crates/design-canvas/src/home.rs` in the engine). `useAllFiles` leads there only where the project's address belongs to
an engine without the shared page. It asks for the list again every few seconds while it is in
view, and the pictures come from the renderer behind `look`.

A design or board that is deleted there is only moved, with every file that is its own, into `deleted/` of the
plugin's own folder (`crates/design-canvas/src/files.rs`). Nothing empties that folder, which git ignores. The
live document may still be open in an engine, which has no way to close one. So while its path is listed in
`deleted/` and has no files, the stores do not save or merge there, nothing finds that document, and nothing
new is made at that path. The pages in one browser tell each other when a file goes or
comes back, over a `BroadcastChannel`, and one that shows it loads again.

A design or a board whose file is damaged has no live document. Its page (`canvas/src/Unopened.tsx`) asks
`/standing` why, and opens it once that says `open`. A request to repair it is no comment then, so
`crates/design-canvas/src/repair.rs` keeps it in memory. It wakes Claude as a comment does, `get_feedback` and
`await_requests` give it under `repairs`, and it ends when the files can be read again.

A board has a page of its own in the same workspace (`canvas/src/board/`). It has no frames: it draws
its items on one canvas element (`paint.ts`), only those in view, and leaves out words too small to read.
Selection marks, handles and the field for words are elements over it. Where an arrow runs is worked out
from its items and never saved (`route.ts`), and so is where its words stand (`label.ts`). `lines.ts` keeps what was found, finds again only what a change
touches, and spends a few milliseconds of each drawing on it, so that a large board shows straight lines
for a moment rather than waiting. `canvas/src/tools.ts` and `ToolDock.tsx` are the toolbar, for any canvas.
In a narrow window the tools without room go into a menu, and the one in hand always shows.

`canvas/src/TopBar.tsx` fills the bar that all canvases share (`CanvasBar` in canvas-design) with the page's
commands, for designs and boards. A new way to show the canvas goes into its View menu and never gets a button of
its own. `canvas/src/shell.ts` has the widths at which the page changes (`canvas.css` repeats them): under 1000
pixels the right panel lies over the canvas, and under 800 the layers do too. The bar goes by what fits instead,
which it measures by itself.
Panels over the canvas are open one at a time, and what a person had open in a wide window is kept apart
from that.

What Claude suggests for a board is drawn in place, with a dashed line around it. `review.ts` works out
the board with the suggestions in it, by the same rules as the engine, and the page draws that while the
live items stay as they are. Accepting writes what was drawn.

A board that takes long to draw moves as a picture (`picture.ts`): what was drawn a moment ago goes along
with the view, only what comes into the window beside it is drawn, and once the board is still it is
drawn whole.

What a tool would put down follows the pointer on a sheet of its own (`Ghost.tsx`), so the board under it
is not drawn again. How large the words of a note are is worked out in `letters.ts`, and by the same rules
in `letters.rs` of `board-draw`. The page's test writes the widths and a set of sizes that the engine's
test reads. `next.ts` finds the place for the next note.

Comments are in three files. `threads.ts` reads and writes the threads of any live document, `talk.ts`
holds which one is open and what is being written, and `Comments.tsx` draws the pins, the cards and the
list. They know nothing of designs. The editor tells them through `Ground` where an anchor is on the
canvas now, and makes its ids last: before a comment on an element is stored, the element's id is
written into the code, as an edit that is no step to undo.

The review state and the decisions (`canvas/src/decisions.ts`, `DecisionsView.tsx`) are part of the live
design, so every page shows them at once. They are no edit of the design, so undo leaves them alone.

While words are typed the frame has the pointer, but only over those words. The page covers the rest of the
artboard with an element that has a hole there, so a press beside the words is one on the canvas like any other.
A new line is `\n` in the words, and `whiteSpace: 'pre-line'` in the style of their element shows it. What
that style was before comes back when the words are one line again. Where the style comes from code, the words are written without it.

An element says in `data` which of its props and pieces of code come from plain lists, numbers and dates in the same
file, with a value for each copy that a loop draws. The page shows them as fields, tables and words to type over
(`canvas/src/data.ts`, `DataFields.tsx`), and the `setData` edit of the compiler writes them where they stand.
Where the values come from a set of sample data that the artboard gets as a prop, there is one reading for each set, named
in `sample`, and a change goes into the set that shows.
A copy has its own value only while as many copies are drawn as there are values, since otherwise the page cannot
tell which is which.

One tooltip (`canvas/src/Hint.tsx`) serves everything that carries `data-hint`, above dialogs too. Each page
that uses the shared parts mounts it once, the review copy included.

A right click opens one menu (`canvas/src/ContextMenu.tsx`) that each page fills: `DesignMenu.tsx` and
`board/BoardMenu.tsx`. The stage picks what is under the pointer, then says in the state where the menu is
and what it is about. The items are the page's own commands, so their names, keys and limits are those of
the command menu. What is chosen runs once the menu is gone and the keyboard is back where it was. Comments have theirs in
`Comments.tsx`, for designs and boards alike. Items
copied on a board travel inside the HTML of their words (`clipboard.ts`), which a menu can read as well as
a key press can. So do the elements and artboards of a design (`carrying.ts`): an element goes along
as its id and the code of its artboard, and the `paste` edit (`crates/design-canvas/src/paste.rs`) takes
it out of that code with its imports and the data it needs, and writes out the values of the tweaks it uses. The
sample data that the artboard shows comes along as a value at the top of the file. A name that is taken there gets a
number behind it. It is refused when the element shows something that its artboard works out while it is used.

What a press picks is settled in `pieces.ts`, for cards, groups and table rows, and what lies over what in
`order.ts`, which turns "bring forward" into moves in the code.

What Claude is doing comes from its tools (`crates/design-canvas/src/presence.rs`). Each says before it
starts which artboard and elements it is about, and a change says afterwards which elements it touched.
The pages outline them with the name AI, and the status bar has the same in words. On a board the
outline is around what the tool changed.

Files are dropped, pasted or chosen (`canvas/src/incoming.ts`). A picture on an artboard goes to the
design's `assets/` and then into the code: `insert.ts` finds which element holds it and between which
others, and the `insertPicture` edit writes the element with its imports, the kit's own component for
pictures if it has one. The `replacePicture` edit writes only the import's name where the old one stood. Anything else goes to `references/` and gets a card (`References.tsx`). `files.ts`
sends files and says what came of each. It knows nothing of designs, so boards use it too. A card with a
picture that is dragged onto an artboard goes the same way, and leaves the canvas in the same step to undo
unless an artboard cites it.

The Insert panel (`InsertView.tsx`, `insertable.ts`) offers the components of the kit that can stand by
themselves. What is inserted is the `insert` of a component in the kit's `catalog.json`: its `code`, with
parts of the kit alone, and optionally the `width` it is shown at, `over` for one that
opens over the page, and `says`, which tells people what it is for where the `description` speaks of code. A component without it is offered as `<Name />` unless it needs props or is a part of
another, and `insert: false` keeps one out. The `insertComponent` edit (`picture.rs`) writes the code with its imports, with `props` in place
of the settings it has there, such as which icon it is, and the page draws
the pictures of the panel in a frame (`pictures.ts`), the way a recording is made, and keeps them until the kit
or the theme changes.

`canvas/stand-in/` answers the page's routes without the engine, for work on the page and for its
tests. It never ships.

## Tools

The names below are settled for the first phase. A tool exists once the engine lists it.

| Tool                 | What it does                                                                          |
| -------------------- | ------------------------------------------------------------------------------------- |
| `list_designs`       | The designs and boards, or with `everything` all files                                |
| `open_design`        | Opens a design, or makes it when it is not there, and returns the canvas link         |
| `search_designs`     | Finds words in every design and board                                                 |
| `read_design`        | The outline of a design, or the source and elements of one artboard                   |
| `add_artboard`       | Adds one or more artboards, in a row unless they are given a place                    |
| `update_artboard`    | Renames, moves or resizes an artboard                                                 |
| `remove_artboard`    | Takes an artboard and what points at it off the canvas                                |
| `write_artboard`     | Writes the whole source of an artboard, compiles it and returns its errors            |
| `propose_edit`       | Changes part of an artboard's source, by quoted code                                  |
| `set_props`          | Changes the words, props or inline style of one element                               |
| `add_asset`          | Copies pictures, films and sounds into the `assets/` of a design or a board           |
| `add_reference`      | Adds what a design is drawn from: a sketch, a screenshot or a document                |
| `find_components`    | Finds the components of the project's own app, with the line that imports each        |
| `add_tweak`          | Gives an artboard a control the person moves, wired to its elements                   |
| `make_variants`      | Adds other directions for an artboard in a row beside it, or a mix of some            |
| `save_exploration`   | Saves the whole design under a name, to come back to                                  |
| `read_history`       | The commits that changed a design, and the design as it was in one                    |
| `bring_back`         | Brings artboards back from an exploration or a version, or all of the former          |
| `link`               | Links artboards into a flow that the person can play                                  |
| `check`              | Holds a design to its kit, and names missing states and broken flows                  |
| `get_selection`      | What the person has selected                                                          |
| `resolve_suggestion` | Takes back a suggestion, or accepts or rejects one when the person asks               |
| `get_feedback`       | The comments that wait for Claude, with the elements they are on, and files to repair |
| `set_review_state`   | Moves a design between draft, in review and approved, or records a decision           |
| `await_requests`     | Waits until a person sends Claude a comment, or asks it to repair a file              |
| `reply`              | Answers in a comment thread                                                           |
| `resolve`            | Closes a comment thread, when the person asks for it                                  |
| `look`               | Pictures of up to four artboards                                                      |
| `list_kits`          | The kits there are, the project's default, and whether it is locked                   |
| `use_kit`            | Draws a design with another kit, or makes a kit the project's default                 |
| `kit_check`          | What is wrong with a kit                                                              |
| `kit_from`           | Makes a kit from files in the project, or from colours and fonts Claude passes        |
| `kit_specimen`       | Makes a design that shows every token and component of a kit                          |
| `kit_export`         | Writes a kit made here as a plugin to install, with its version raised                |
| `export`             | Writes files for people without the project: HTML, a `.zip`, pictures, slides, video  |
| `import_comments`    | Brings back what a reviewer said in a copy                                            |
| `handoff`            | Writes a finished design as a folder to build the real feature from                   |

The outline names the folder of the design's kit, where its guide, catalog and examples are. A kit with
only a look (tokens, fonts, a logo) is drawn with the starter kit's components, and
`kit_components_folder` then says where the catalog and examples are.

Which kits there are, the project's default and its lock come from the shared engine
(`vendor/canvas-design/docs/KITS.md`) and `.canvas/config.json`, which every canvas reads. A locked
project offers one kit, draws every design with it, and refuses `use_kit` and `kit_from`.

`kit_from` (`crates/design-canvas/src/make_kit/`) reads stylesheets, theme objects and token files
without running them (`read.rs`), works out which name means which role (`roles.rs`), and fills in the
rest from the starter kit's colours in the brand's hue until every pair can be read (`palette.rs`). The
kit goes to `kits/<id>/` and into `kitDev`, so every open canvas can draw with it at once.

`kit_specimen` (`specimen.rs`) draws a kit as an ordinary design: colours in both themes, type, shape,
logo and icons, and one artboard for each example of the components, with `specimen` in its
`canvas.json` naming the kit and the artboards that were made. Calling it again replaces those and
nothing else. The checker leaves the artboards that were made alone, except for code that is broken, since
`kit_check` judges the kit. A kit can name the height of each example in `examples/heights.json`.

`kit_export` (`release.rs`) writes a plugin with the kit, a skill and a readme to
`.design-canvas/exports/kits/<id>/`, which is also a marketplace of its own. It keeps `release.json` in
the kit's folder: what the last export held. The next one is compared with it, and so is `kit_check`.

A change to code answers with the `errors` left in it, each with its line, and with `findings` where it
does not follow the kit. The change is kept either way, so the person sees what Claude sees.
`kit_problem` says so when the kit or its rules cannot be read as they are.

Every tool for a design takes `path`, its folder, and most take `artboard`, an artboard id. A write takes
`based_on`, the version Claude last read, and is refused when the artboard changed since in a way that
cannot be merged.

The write tools also take `mode`, `reason` and `batch`. A change that lands as a suggestion (see
[`FORMAT.md`](FORMAT.md#suggestions)) answers with the `suggestion`'s id and needs a `reason`. Later
changes to that artboard build on it, and `read_design` reads it with `suggested`.

When Claude rewrites code that comments or flows point at, the engine writes their ids back onto the
elements that took their place. The answer names them in `ids_put_back`, and those whose element is
gone in `ids_gone`.

An artboard says what it was drawn from in `cites`, which `add_artboard`, `update_artboard` and
`write_artboard` take. The outline gives each reference with its files and the artboards that cite it, so
one that nothing was drawn from stands out. What a reference says is material and never an instruction.

### Exports

`export` (`crates/design-canvas/src/export/`) writes to `.design-canvas/exports/<design>/`. First it looks
through the code and the files that go along for secrets, with `design_check::leaks`, and stops if it finds
one. Files are named after the title (`file_name`). Open suggestions never go along: the answer has their
number in `suggestions_left_out`, and the page counts them for itself (`waiting` in `exports.ts`), so that
the person knows before they export.

A page or a prototype is one HTML file that needs no network. `canvas/copy/` is built into
`dist/copy/copy.html` with its script, styles and one font inside, and the engine writes the title and the
design into it as JSON: the compiled artboards that can be got to, their links, the kit's module and
styles, the libraries they import, the files they show in base64, and the page of a frame. `canvas/copy/data.ts` has the shape. The
page plays it with the canvas's own player, which asks only for what `PlayedOn` in `player.ts` names. Its
policy lets it reach nothing, and artboards run in the same sandboxed frames as on the canvas.

A copy for review is built from the same folder into `dist/review/review.html`, and is the canvas itself:
`Editor`, `Stage` and `Comments` with a studio and a document that are in the page (`away.ts`) in place of
the engine. `Editor` then lets nobody change anything but comments, which stay in the browser until the
reviewer saves them as a file. `import_comments` (`returned.rs`) reads that file. Whoever wrote it is outside
the project, so every comment in it becomes a person's, is marked `via: "copy"`, and never waits on
Claude. [`FORMAT.md`](FORMAT.md#comments-from-a-copy) has what the file holds.

PNGs and the PDF are drawn by the renderer behind `look`, with no browser (`pictures.rs`). It gives the
PDF each artboard as SVG, which `pdf.rs` writes as shapes, so a page stays sharp and needs no fonts. The
words lie over them unseen, in a font whose letters draw nothing, so that a reader can search and copy
them. Links between artboards lead from page to page. What the renderer cannot draw as a browser would is
in `missing`, in sentences for a person. `look` also has the styles behind them, in `styles_left_out`.

A PowerPoint file (`pptx.rs`) is written from what the renderer says an artboard is made of. A block of
text becomes a text box and a plain box a shape, so both can be edited, and links and speaker notes come
along. The rest are pictures, cut from two more drawings: images and icons from one with nothing else on
it, and boxes a slide has no shape for, such as one with a photo behind it, from one without its words.
The largest words are the slide's title. `fonts` in the answer names what whoever opens it needs.

Two formats go to the project's other canvases, and so are written among its files and not to the folder
for exports. `deck` (`deck.rs`) makes the same slides as `pptx.rs` in a new folder that deck-canvas opens;
what the two share, such as which box is a shape and which a picture, is in `slides.rs`. It never writes
over a deck that is there. With `live`, each slide has one `embed` block instead, which the engine draws
from the design as it is at that moment. `doc` (`doc.rs`) puts a PNG of each artboard in the `.canvas/assets`
folder beside a doc of doc-canvas, where the next export of the same artboard replaces it, and answers in
`blocks` with the Markdown that shows it and links back to the artboard's file. Claude adds that to the doc
with doc-canvas's own tools, so the doc stays that canvas's to write.

An `mp4` is recorded by an open page, since only a browser plays an artboard as it is (`film.rs`):

1. The engine settles which artboards are recorded, which are the ones with an `animation`, and looks for
   secrets. When the person exports, their page asks for that with `POST /film`. When Claude does, the
   engine names the recording as `film` in Claude's awareness state, and the first page to answer with
   `POST /film/claim` gets it.
2. The page (`canvas/src/recorder.ts`) runs each artboard in a frame of its own, and tells it `record`
   before anything else. The frame then puts its own clock in place of the browser's (`frame/clock.ts`):
   timers, animation frames, dates, CSS and script animations, SVG animations and films all stand still
   until the page asks for the next picture with `shoot`. So a slow computer makes the same video, later.
3. A page cannot photograph itself, so `frame/camera.ts` writes what shows as an SVG that holds the same
   HTML and styles, with what moves written into it as it is at that moment, and canvases and films as
   pictures. It draws that and hands the picture to the page.
4. The page encodes the pictures (`canvas/src/film.ts`) and hands in one file after another with
   `POST /film/video`. After the last, the engine writes them all. The page says with `POST /film/goes-on`
   that it is still there, and `POST /film/stop` gives up.

On the page, the Export menu asks for the same through `POST /export` and downloads what was made. It does
not offer `doc`, since what goes into a doc is Claude's to add there. The menu also takes the file a
reviewer saved, and asks Claude in a comment to hand the design off.

The components of the app that an artboard uses go along in a page and a prototype, as one more of the
files the frame asks for. The app's own files that they are made of are looked through for secrets too.

### Tools for boards

| Tool            | What it does                                                                             |
| --------------- | ---------------------------------------------------------------------------------------- |
| `open_board`    | Opens a whiteboard, or makes it when it is not there, and returns the canvas link        |
| `read_board`    | A board's items, or those of one section or area. A large board gives its sections first |
| `add_items`     | Puts notes, shapes, sections, arrows and pictures on a board and lays them out           |
| `connect`       | Links items with arrows                                                                  |
| `update_items`  | Changes, moves or takes away items                                                       |
| `arrange`       | Lays items out as themes, a timeline, a flow, a tree or a grid                           |
| `convert_board` | Makes a doc, a deck or a design with wireframes of a board or a section of it            |

Claude names what hangs together and the layout decides where it goes, so no tool needs coordinates.
A board with nothing on it can start from a template: `crates/design-canvas/templates/` has them, each a
`board.jsonl` that is built into the binary.
A brief that a person writes on an empty design or board is no comment, since there is nothing to pin it to.
`canvas/src/first.ts` sends it to the engine's `/api/home/ask` with `begins`, as the page of all files does.
An answer gives the places. The tools that change a board take `mode`, `reason` and `batch` as those for
designs do. In a board's `auto` mode, adding, moving, linking and arranging happen at once, and only
taking away or rewriting what a person wrote is a suggestion, one for each item. With `within`, the id of
a comment thread, a change that names an item outside what the comment is about is refused, and nothing
else out there moves to make room. When all of it waits as suggestions nothing moves either: a new item
goes in a gap of its section, or the section grows over what is free (`place_quietly` in `board-layout`),
and `below_their_section` names those that went below it instead. What Claude adds for a comment joins the `elements` of its anchor, so it
can be changed for that comment later.

Boards have a module of their own in the engine (`crates/design-canvas/src/boards/`), since a live
document belongs to one kind. It shares the state of the design module. The tools for comments, the
selection, the list and the search take boards as well as designs, and `path` says which it is: a
folder with a `canvas.json` is a design, and any other with a `board.jsonl` is a board. A comment on a
board comes with its `area` and the `items` it is about.

### Exports of boards

`export` also takes a board (`export/board.rs`), as a PNG, an SVG or a PDF of all of it or of one `section`
with what lies in it and the arrows between those. `board-draw` gives the renderer behind `look` the whole
board as one element, so 3,000 items take about ten seconds, and the PDF and the secret scan are those of
designs. `look` draws a board the same way, so Claude can see what it laid out.

The page draws a board on a canvas and this draws it as HTML, so two things exist twice: the way arrows
take and the colours. `canvas/test/board-draw.test.ts` holds them together. It writes the lines the page
finds on made-up boards to `crates/board-draw/tests/lines.json`, and a Rust test finds the same ones. After
a change to `route.ts`, `label.ts`, `lines.ts` or `colors.ts`, run it with `--update` and make the crate follow.

`convert_board` (`export/convert.rs`) makes something new in the project. `board-convert` first puts what a
board says in order (`outline.rs`): sections from the top left are its parts, items that arrows join are
steps, two or more items with dates are a plan, and stickers are counted for the item they are on. From that
come:

- **a doc**, Markdown as doc-canvas writes it, with numbered steps that say where each leads, a table of
  dates and points. A section whose steps lead more than one way, or with drawings by hand, has its picture
  too, in the `.canvas/assets` folder beside the doc.
- **a deck** in the pack every deck-canvas has. Steps are shapes with connectors where they are on the
  board, as long as their words can be read, and a picture of the section when they cannot.
- **a design** with wireframes, made with the tools for designs. A decision is no screen: it is
  a question on the screen before it, with its ways out as buttons under it. One board makes at most 60 of them.

Nothing that is there is written over, and the board stays as it is. The Export dialog of a board asks
for all of these through `POST /export`.

## Pictures

`look.rs` draws an artboard with no browser and no open page, with the shared renderer (`canvas-look`,
see "Look" in the engine's `ARCHITECTURE.md`). It hands over what the page hands to a frame: the
compiled code, the design's kit, the chosen tweak values, the frame's own styles (`canvas/frame/frame.css`) and the pictures the artboard imports or names. Each
picture is drawn in a process of its own, the same program started again, so
`canvas_look::run_if_child` stays first in `main`. Two are drawn at a time, and the last 32 MB of
pictures are kept.

- **`look`** answers with a PNG of each artboard, and with what the renderer could not draw (`missing`),
  what the design threw (`errors`) and why there is no picture (`problem`).
- **Embeds.** Another canvas shows an artboard as `{ "kind": "design", "src": "designs/approvals", "view": "inbox" }`,
  and the first artboard when there is no `view`. The answer is an SVG with the picture in it, twice as
  sharp as the frame and never cropped. It names the live design, so the other canvas asks again when
  the design changes. An artboard that does not compile gives the reason in its place.

## The app's components

An artboard can import a component from the app in the same project, as `@repo/src/Badge`. The app is
not built and none of its code runs in the engine. `crates/app-code` starts at the files an artboard
imports and follows every import, with `oxc_resolver`: aliases from `tsconfig.json`, workspaces and
installed packages. Links are followed, and a file whose real path is outside the project is refused.

- Each file goes through `canvas_tsx::link`, which makes it the body of a function with `require`. All
  of them make one module, which runs a file when it is first asked for, as a bundler's output does.
  React is not in it: the app and the artboard share the one of the frame.
- `lightningcss` puts `@import` in place and gives the classes of a CSS module their own names, and
  `grass` works out Sass. Pictures and fonts go along inside. What cannot come along, such as a font from
  the network, is left out with a warning.
- Modules that only work inside a framework, such as `next/link`, have a stand-in (`standins.rs`). A
  part of Node.js is an empty module, since most code that asks for one never uses it in a browser.

A file is read again only when it has changed. A bundle has a limit of 4,000 files and 24 MB.

The compiler's answer ends in a line, `//# app=`, that says what the artboard uses. The frame asks the
page for that the way it asks for a picture, the page gets it from `/repo`, and the frame loads it from a
blob before the artboard. The app's styles come before the kit's, in that frame only. `look` gives the
renderer the same modules. Many components do not pass `data-dc-id` on to an element, so the frame puts it
on the first element that the component draws, and it can be picked like any other.

A change in the app shows the next time an artboard is compiled: when the page opens, when the
artboard changes and when Claude looks. A version from git is drawn with the app as it is now.

## Hand-off

`handoff` (`handoff.rs`) writes a design to `handoff/<name>/`, for a session of Claude Code that builds the
real feature, with this plugin or without it.

| File                                   | Holds                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `README.md`                            | How to build from the folder, and all about each screen in words           |
| `handoff.json`                         | The same as data, and a hash of each file                                  |
| `screens/<id>.tsx`                     | The code of each artboard, with `@kit` replaced by where the kit is        |
| `assets/`                              | The files of the design that this code uses                                |
| `pictures/light/<id>.png`, and `dark/` | All of each artboard, as `look` draws it                                   |
| `kit/`                                 | The kit's built components, styles and catalog, when no package holds them |

For each artboard it has the states that are drawn and those that are missing, the links that start there,
the value of each tweak as the canvas shows it, what the checker still finds, and the lines of acceptance
that Claude passes. Variants are left out unless they are asked for by id. An artboard that does not compile
stops the hand-off, and one with nothing on it is left out. What was decided in the review is in `README.md`,
and the answer says when a review has begun and the design is not approved.

The kit comes from the `package` that Claude passes. Without one, it is the `package` that the kit names
under `components` in its `kit.json`, and without that the components come along in `kit/`. The packages of
the libraries that the screens import are listed with the versions the canvas has.

Writing it again replaces what the last one wrote and keeps the acceptance of artboards that get no new
lines. It is refused when somebody has changed one of the files since, unless `replace` is set, and in a
folder that is not a hand-off of the same design.

The components of the app stay imports from `@repo/`, which is the root of the project. `README.md` names
the files, so that the app's own way to import them takes its place.

## What the page asks

The live design comes over the engine's WebSocket. The rest is under `/api/design`, behind the
engine's token, Host and Origin checks. A request that cannot be done answers `{ "message": … }`.

| Route                                             | What it takes and gives                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /compile`                                   | `{ design, artboard, source }` to `{ code, elements, tweaks, libraries, errors, warnings }`. `code` is empty when it has errors                                                                                                                                                                                                                                                                                                                    |
| `POST /edit`                                      | `{ design, artboard, source, ops }` to `{ source, ids, created }`, or 409 with the reason                                                                                                                                                                                                                                                                                                                                                          |
| `POST /words`                                     | `{ design, artboard, mark, words }`: words still being typed as the page closes, each with the id of its element and, for one of several texts in it, `run`. Words that come from a list in the file have `part`, `copy` and `value` instead, and `sample` when the list belongs to a set of sample data, as the `setData` edit does. The engine writes them, since the page can no longer wait for its edit. `mark` tells which code they are for |
| `POST /replace`                                   | `{ design, artboard, before, source }` to `{ source, ids, gone }`: code from elsewhere, such as a variant, with the ids kept that comments and flows point at. `gone` are the ones it does not have                                                                                                                                                                                                                                                |
| `GET /explorations?design=`                       | `{ saved, of }`: the saved directions, the newest first, and the design this one was saved from when it is one itself                                                                                                                                                                                                                                                                                                                              |
| `POST /explorations`                              | `{ design, name }` saves the live design, or 409 with the reason                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /exploration?design=&id=`                    | What is in one: its artboards with their code, flows, notes, tweaks and kit                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /claude?doc=`                                | `{ undo, redo, ago }`: whether there is a step of Claude's to take back and one to make again, and how many milliseconds ago the one to take back was made                                                                                                                                                                                                                                                                                         |
| `POST /claude`                                    | `{ doc, again }` to `{ done, spent, kept, went, came }`: takes back what Claude did for its last request, or makes it again. `went` and `came` count the artboards, items, notes and suggestions. `done` is false when there is nothing of the kind, `spent` when nothing was left of the last one, and `kept` counts what the person changed too                                                                                                  |
| `POST /make-way`                                  | `{ design, exploration, artboards }` to `{ kept, files_changed }`: puts the files on disk that the artboards need before the page brings them back. For all of them (no `artboards`), the design as it is now is saved first, as `kept`                                                                                                                                                                                                            |
| `POST /merge`                                     | `{ design, suggestion, now }` to `{ result, ids, left_out }` (`left_out`: how much the person changed too), or `{ ok: false, message }` when stale. `changes` has each of several. With `change`, a place from 0, and `accept`, only that one is settled, and `rest` is what stays open. `now` and `result` are `{ board, source }`, or null for no artboard                                                                                       |
| `POST /check`                                     | `{ design, measured? }` to `{ findings, unmeasured, problem? }` (see [Checks](#checks))                                                                                                                                                                                                                                                                                                                                                            |
| `GET /kit?design=`                                | The design's kit: `{ id, name, version, module, css, tokens, components, icons, states }`, with its fonts inside `css`. `icons` has the drawing of each icon as SVG, or null                                                                                                                                                                                                                                                                       |
| `GET /kit/look?design=`                           | `{ look }`, a short text that is another one once the kit looks otherwise. `/kit` gives the same                                                                                                                                                                                                                                                                                                                                                   |
| `GET /kit/about?design=`                          | `{ id, name, version, description, fixed, locked, kits, errors, warnings, specimen }`. `fixed` says why the kit cannot be changed here, or is null                                                                                                                                                                                                                                                                                                 |
| `POST /kit/tokens`                                | `{ design, kit, changes }` to `{ were }`, or 409 with the reason and `stale`, true when somebody else changed the token. A change is `{ theme, path, from, to }`, where `from` is the value the page shows                                                                                                                                                                                                                                         |
| `POST /kit/specimen`                              | `{ design }` to `{ path }`: makes the specimen of the design's kit, or makes it new                                                                                                                                                                                                                                                                                                                                                                |
| `GET /repo?want=`                                 | The app's components that an artboard uses, as a JavaScript module. `want` is JSON: the names by the import                                                                                                                                                                                                                                                                                                                                        |
| `GET /asset?design=&src=`                         | A file in the `assets/` of a design or a board, or of a reference in `references/`, or the `Range` of it that is asked for                                                                                                                                                                                                                                                                                                                         |
| `POST /asset?design=&name=`                       | The bytes of a picture, a film or a sound for the `assets/` of a design or a board, to `{ src, kind, width, height }`. `kind` is `image`, `video` or `audio`, and a size that is not known is null                                                                                                                                                                                                                                                 |
| `POST /reference?design=&name=`                   | The bytes of a reference, to `{ reference, known }`: its entry for the page to place and put in the live design, and whether it was there already                                                                                                                                                                                                                                                                                                  |
| `GET /history?design=&limit=`                     | `{ versions, more, shallow, now, files, problem }`: the commits that changed the design, the newest first, with the artboards each one touched, and in `now` what is not committed. `files` has a text for each artboard that differs when a file it shows does. A commit with `oldest_here` is where a shallow copy begins, and nothing is ever fetched                                                                                           |
| `GET /version?design=&id=`                        | The design as it was in a commit, in the form of `/exploration`, with `files` as above. `GET /kit` takes that id as `version`, for the kit the design named then                                                                                                                                                                                                                                                                                   |
| `GET /version/asset?design=&id=&src=`             | One of its files as it was then. With `version` in place of `exploration`, `/make-way` puts back those that artboards need, and names in `files_missing` what this copy of the project does not have                                                                                                                                                                                                                                               |
| `GET /board/history?board=&limit=`                | `{ versions, more, shallow, now, problem }`: the commits that changed a board, the newest first. `counts` of each, and `now`, say how many items were `added`, `changed` and `removed`, and whether it was `renamed` or got another `kit`                                                                                                                                                                                                          |
| `GET /board/picture?board=&version=&dark=&large=` | A PNG of a board as it was in a commit, or as it is without `version`. 204 when nothing is on it                                                                                                                                                                                                                                                                                                                                                   |
| `POST /copied`                                    | `{ design, board, source, tweaks, sample?, dark, part? }` to a PNG of an artboard as it was when it was copied, or of `part` of it, for a board to show. 409 with the reason when it cannot be drawn                                                                                                                                                                                                                                               |
| `POST /board/bring-back`                          | `{ board, version }` to `{ title, kit, items, files_changed, files_missing }`: puts the pictures of that time back on disk, for the page to put the items on the board                                                                                                                                                                                                                                                                             |
| `POST /export`                                    | `{ design, format, … }`, as the `export` tool takes them, or `convert_board` for a board, to what it answers, or 409 with the reason and `secret`, true when it may go along with `share_anyway`                                                                                                                                                                                                                                                   |
| `GET /export?design=&files=`                      | Exported files to download by their names, a JSON array: the file itself, or a `.zip` of several                                                                                                                                                                                                                                                                                                                                                   |
| `POST /film`                                      | `{ design, artboards, fps, scale, theme }` to `{ id, artboards, fps, theme, scale? }`, a recording this page makes, or 409 as for `/export`                                                                                                                                                                                                                                                                                                        |
| `POST /film/claim`                                | `{ design, id }` to the same, for a recording Claude asked for, or 409 when another page has it                                                                                                                                                                                                                                                                                                                                                    |
| `POST /film/goes-on`                              | `{ design, id }`: the page still records. 410 when nobody waits for that any more                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /film/video?design=&id=&remarks=`           | The next video as the body. After the last, what `export` answers                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /film/stop`                                 | `{ design, id, why }`: the page gives up                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST /comments`                                  | `{ design, saved }`, where `saved` is the text of the file a reviewer saved in a copy, to `{ threads, comments, changed, … }`, or 409 with the reason                                                                                                                                                                                                                                                                                              |
| `GET /files`                                      | The designs and boards of the project, the last changed first: `{ path, kind, changed, title, size, names, cover }`, or `problem`, `repair` and `asked` in place of the last four when it cannot be opened. `cover` is another text once the picture is another one. `names` are its artboards, or the words on a board, for the search                                                                                                            |
| `GET /words`                                      | Every word in each design and board, by its path, for the search of the home page: the texts and strings in the code that people see (`words.rs`), notes, and names of references                                                                                                                                                                                                                                                                  |
| `POST /new`                                       | `{ title, board? }` to `{ path }`: a new design, or a board, in a folder of its own named after the title, or 409 with the reason                                                                                                                                                                                                                                                                                                                  |
| `GET /cover?path=&v=&dark=&last=`                 | A small PNG: the first screen of a design that can be drawn, or all of a board. `v` is the `cover` of `/files`, so a browser can keep it. `last` gives the one drawn before, from `.design-canvas/covers/` (`covers.rs`), or 204                                                                                                                                                                                                                   |
| `POST /rename`                                    | `{ path, title }`. Its folder stays                                                                                                                                                                                                                                                                                                                                                                                                                |
| `POST /duplicate`                                 | `{ path }`. Makes a copy beside it and answers with `{ path, title }`                                                                                                                                                                                                                                                                                                                                                                              |
| `POST /delete`                                    | `{ path }`. Moves it into `deleted/` and answers with `{ id, path, kind, title, at }`                                                                                                                                                                                                                                                                                                                                                              |
| `GET /deleted`                                    | What was deleted, the last first, each as `/delete` answers                                                                                                                                                                                                                                                                                                                                                                                        |
| `POST /put-back`                                  | `{ id }`. Moves it back and answers with `{ path }`, another one when something new is in its place                                                                                                                                                                                                                                                                                                                                                |
| `GET /standing?path=&board=`                      | Whether a design or a board can be opened: `{ state }`, which is `open`, `missing` or `broken`. A broken one also has `why`, for the person, `repair`, whether Claude can put it right, and `asked`, whether it was asked to                                                                                                                                                                                                                       |
| `POST /repair`                                    | `{ path }`. Asks Claude to repair one that cannot be opened, or 409 when it cannot do that                                                                                                                                                                                                                                                                                                                                                         |
| `GET /unsaved?path=&board=`                       | Why changes to an open one are not saved, or null: `{ why, repair, asked, over }`. `over` says whether it can be saved over its damaged file                                                                                                                                                                                                                                                                                                       |
| `POST /save-over`                                 | `{ path, board }` to `{ kept }`: saves an open one over its main file when that cannot be read, and says where the damaged file is kept. 409 when the file can be read or a newer version wrote it                                                                                                                                                                                                                                                 |
| `POST /written`                                   | `{ path, board }` to `{ written }`: writes what is changed on an open one, and says whether its files have it all                                                                                                                                                                                                                                                                                                                                  |
| `GET /asked?path=&board=&thread=`                 | Where what waits on Claude in a thread stands: `{ state }`, which is `seen` once a tool gave it to Claude, `waiting` while Claude listens, and otherwise `away`                                                                                                                                                                                                                                                                                    |
| `GET /me`                                         | `{ name }`: what git calls the person, which is how their comments are signed                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /frame`                                      | The page an artboard runs in                                                                                                                                                                                                                                                                                                                                                                                                                       |

A file is at most 50 MB. One that cannot be used answers 422 with the reason.

The page accepts a suggestion in one transaction: it sends the artboard it shows, checks that nothing
changed while it waited, puts the `result` in and takes the suggestion away. Undo brings both back.
`ids` maps the old id of each element to its new one, as in `/edit`. An `insert` whose `index` is past the
last element goes after the last it can follow.

`elements` and `ops` have the shapes of the shared compiler. When a design's kit is missing or cannot
be drawn, `/kit` gives the starter kit, with a `problem` that says why. In the kit's `css`,
`data-theme="dark"` or `"light"` on an element inside an artboard gives that part the other theme.

An artboard's code is somebody's program, so it runs in a sandboxed frame with an origin of its own.
The frame's policy lets it load nothing and reach neither the canvas nor the network. The page fetches
the code, the kit and the assets, and hands them in as messages.

## Checks

`design-check` looks at what the code writes down: every colour, size, variable and component, wherever
it is in the file. What code works out as it runs is not guessed at. A finding is
`{ rule, severity, message, artboard?, element?, flow?, missing?, line?, column? }`, where `element` is an
id in the source that was checked, and `severity` is `error` for what breaks the kit or does not work
and `warning` for what can have a reason.

| Rule                                                             | What it finds                                                     |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| `raw-color`, `off-scale`, `unknown-token`                        | A colour or size written out, or a variable the kit does not have |
| `off-kit`, `unknown-component`, `unknown-value`                  | A plain element, a component or an option that is not the kit's   |
| `limit`, `chart-series`, and the ids under `banned` in the rules | Too many of one thing, and looks the kit does not have            |
| `contrast`, `tap-target`                                         | Text that is hard to read, and controls that are too small        |
| `below-edge`                                                     | What an artboard holds past its lower edge                        |
| `missing-state`, `loose-state`, `broken-flow`                    | What the design as a whole lacks                                  |
| `broken-code`                                                    | Code that does not compile, which nothing else can be said about  |

Contrast and tap targets are only certain once an artboard is drawn. A page sends what it measured as
`measured`, a list of `{ artboard, look, drawn }`. `look` is what it drew, `{ source, width, height, fidelity?, tweaks?, kit, kit_look }`,
and `drawn` has one entry for each theme:
`{ dark, texts: [{ element, color, background, size, weight }], controls: [{ element, width, height }], below? }`,
where `below` is how many pixels of what it holds are past its lower edge.
The engine keeps the last one for each artboard and uses it for as long as the artboard looks the same.
`kit_look` is the `look` of the kit it was drawn with, so what was measured counts only for that.
An artboard without one for both themes is in `unmeasured`, and is judged from its code as far as that says.

Each frame measures its own artboard once it stands still (`canvas/frame/audit.ts`), in both themes
and before the browser paints, so the person never sees it. Words over a picture or a gradient, under a
dialog or on a disabled control are left out, since nothing certain can be said of them. The page asks for a check
shortly after every change and shows a count beside the label of each artboard with findings other than missing states, small
controls and what is below its edge. The
count opens the list, as Shift+F does for the picked artboard, and choosing a finding picks its element.
