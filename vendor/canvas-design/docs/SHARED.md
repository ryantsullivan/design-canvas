# Improvements to share

What one canvas found that others can need. When a fix can be shared code, it goes into this repository
(components are listed in [UX-STANDARD.md](UX-STANDARD.md#the-shared-parts)). When it cannot, add an entry
here with what it is, where to find it and who should look at it. Read the list before building something
similar.

This is a list and not a table, because a formatter pads every row of a table when a longer one arrives, and then
any two pull requests that add a row conflict. Put a new entry next to one that is like it, and not at the end,
where everyone else adds theirs.

- A page left open goes on in the next session. It tells the engine whose copy of the document it has
  (`life`), so that two copies never add up to doubled text, and says `unfinished` when the connection broke
  before the whole document came. What was typed meanwhile comes along, with the cursor and scroll position.
  - Where: `ARCHITECTURE.md` in `engine/`; doc-canvas PR 92, `carryOver.ts` and `session.ts` in
    `packages/web/src/lib`
  - Who should check: Every canvas whose page keeps a Yjs document
- "Saved" is said once the words are in the file, and not already when the engine has them: a page that connects
  with `saves=1` is told (engine 0.5.8). A crash in the second before lost words that the bar called saved.
  - Where: `ARCHITECTURE.md` in `engine/`; doc-canvas, `session.ts` in `packages/web/src/lib`
  - Who should check: Every canvas whose page says "Saved"
- A connection that breaks before the whole document came leaves half of it in the page, and the next
  session can then bring an old file back. Without `life`, a page starts again with an empty document
  whenever the first answer never came whole.
  - Where: sheet-canvas PR 90, `canvas/src/live/LiveWorkbook.ts`
  - Who should check: Canvases whose pages do not send `life` yet
- A picture of the content inside a conversation follows the file and has working filters without a network,
  WebAssembly or a second copy of the page: the parts of the canvas read from a source that asks the engine
  in batches and shows the last answer meanwhile.
  - Where: sheet-canvas, `canvas/view/RemoteBook.ts` and `crates/sheet-canvas/src/view.rs` (its PR is on the
    way)
  - Who should check: Canvases that show a view inside a conversation
- An export has the page's last edits in it, deletions included: the page sends a snapshot of its document,
  and the engine waits until it has all of it. Waiting for "Saved", or comparing state vectors, misses some.
  - Where: `LiveDoc::arrive` in `canvas-engine`; sheet-canvas `crates/sheet-canvas/src/download.rs`
  - Who should check: Canvases that export from the page: deck-canvas, doc-canvas
- A button for something that holds for only part of what is selected, such as bold for one word of a text, says
  so: `pressed="mixed"` on `IconButton` and `ToolbarButton` gives it a dashed edge, and a screen reader says
  "partially pressed". A press then sets it for all.
  - Where: `src/components/Button.tsx` and `Toolbar.tsx`; design-canvas, `lettering.ts` in `canvas/src`
  - Who should check: Every canvas with B, I and U
- A row that a loop draws from a list in the code can be copied and deleted by hand: the edits `copyItems` and
  `removeItems` change the list, `copyField` adds a column with words of its own for each item, and
  `insertLike` an empty row or cell that looks like the one beside it.
  - Where: `edit.rs` in `engine/crates/canvas-tsx`; `Element::items` says for which elements it works
  - Who should check: Canvases that edit TSX
- The second chart colour of the starter kit was an orange next to Claude's clay (L7). It is gold
  now and the fifth is green, checked for colour blindness next to each other in both themes. `chart-2` in
  `tokens/` here is still such an orange.
  - Where: motion-canvas, `starter-kit/kit/tokens`
  - Who should check: Every canvas with a starter kit, or that draws charts with this repository's tokens
- `Edit::Group` can write a `<g>` with an id of its own, for things of a drawing. It lies where the front one of
  them lay.
  - Where: `canvas-tsx`; motion-canvas, `canvas/src/grouping.ts`, which also keeps everything in place when a group
    that was moved or resized is taken apart
  - Who should check: Canvases that edit drawings in code
- An exported picture has boxes for letters that its fonts don't have, while the page shows them with the fonts
  of the machine. `canvas-look` now brings Greek, Cyrillic, arrows, signs and emoji, borrows the rest from the
  machine, and says in `Picture::unwritten` what is still missing. A canvas that draws text itself needs the
  same.
  - Where: `engine/crates/canvas-look`, `paint.rs` and `machine.rs`
  - Who should check: Every canvas that exports pictures or PDF, and `canvas-motion`
- Pictures of the README are taken at a fixed time, so they change only when the page does, not with "1 h
  ago".
  - Where: sheet-canvas PR 83, `page.clock.setFixedTime` in `canvas/screenshots/readme.spec.ts`
  - Who should check: Every canvas with pictures in its README
- A film is asked which picture it has (`VideoFrame.timestamp`) before that is recorded. `seeked` can come one
  picture early on a busy computer.
  - Where: design-canvas, `canvas/frame/clock.ts`
  - Who should check: Canvases that export video
- A test that compares two exports leaves out the time in the file (`docProps/core.xml` in Office files), or
  it fails when a second passes between them.
  - Where: sheet-canvas PR 83, `crates/sheet-export/tests/workbook.rs`
  - Who should check: Canvases that export Office files
- Tests wait until what a key acts on is there: a suggestion that came, a field that has the focus, a move by
  someone else that shows. Pressing at once passes alone and fails on a busy computer.
  - Where: design-canvas, `canvas/e2e`
  - Who should check: Every canvas
- A canvas opens with the keyboard in its content, so that typing and the arrow keys work at once.
  - Where: sheet-canvas PR 83, `canvas/src/Page.tsx`
  - Who should check: Every canvas
- One plugin for Linux and Windows: the command in `.mcp.json` names the program without an ending, and the
  `.exe` lies beside the one for Linux.
  - Where: doc-canvas PR 92, `scripts/assemble-plugin.mjs`
  - Who should check: Every canvas on the engine
- The program for Windows is built on Linux (`x86_64-pc-windows-gnu`) and only tried on Windows, whose CI
  minutes cost twice as much. It needs nothing but Windows.
  - Where: doc-canvas PR 92, the jobs `engine-plugin` and `wake` in `ci.yml`
  - Who should check: Every canvas on the engine
- Trying the program for Windows without Windows: the end-to-end tests pass under Wine 9. Start it with an
  almost empty environment and `LANG=C.UTF-8`, and give paths as `Z:/…`. Wine has no git and does not limit
  the memory of a process.
  - Where: `env -i PATH=/usr/bin:/bin HOME=… LANG=C.UTF-8 WINEPREFIX=… wine program.exe`
  - Who should check: Every canvas on the engine
- A child process that ends with the canvas and keeps to its memory, on both systems: limits set by the
  process itself on Linux, a job object on Windows. No console window shows.
  - Where: doc-canvas PR 92, `engine/crates/doc-scripts/src/system.rs`
  - Who should check: Canvases that start processes
- Which process started this one, and files that only this person can read, on both systems.
  - Where: `canvas_engine::os::parent_of` and `create_private`
  - Who should check: Canvases that match a session with its hooks
- Random documents and calls run through the TypeScript and the Rust version, and every answer and file is
  compared. It finds differences that written tests miss.
  - Where: doc-canvas, `packages/engine-tests/parity`
  - Who should check: A canvas that rewrites a part in Rust
- When one of two versions goes, its answers stay as recordings: random sessions of tool calls and requests, which
  the other must repeat. The ids and times in them get names, so that they can be compared.
  - Where: doc-canvas, `packages/engine-tests/test/recording.ts` and `engine/crates/parity/recorded`
  - Who should check: A canvas that takes out a version of its program
- The window never hears that a picture has loaded, only the document does. What is measured before stays at a
  height of 0.
  - Where: design-canvas, `canvas/frame/runtime.tsx`
  - Who should check: Canvases that measure elements
- Words typed in a field are lost when the page closes or reloads, if the field gives them up only when the
  person leaves it. `CanvasShell` now makes it do so. Give it `offline` while the engine is away, and the
  browser asks first. Also put the words into the document after a short pause, so that Saved is true and
  Claude reads what is there.
  - Where: `src/patterns/chrome.tsx`
  - Who should check: Every canvas: type in each kind of field, reload, and look
- Undo that disappears after about half a minute, typed words lost when Claude changes the same thing, and
  direct changes of Claude's without an undo. Found in the review of design-canvas. deck-canvas has none of
  the three.
  - Where: `docs/UX-REVIEW.md`, task 8
  - Who should check: Every canvas
- Undo of Claude's change pressed just as a new change arrives takes back the wrong one. The page asks for
  the newer number, and only takes back a change that it showed when the person pressed.
  - Where: deck-canvas PR 111, `canvas/src/useClaude.ts`
  - Who should check: Canvases with an undo for Claude's changes
- Undo of Claude's change passes over a suggestion of Claude's that the person accepted, and takes back what
  came before it, which can be the whole file. Whichever came last goes first, a note says what went, and
  Ctrl+Z right after it brings it back.
  - Where: design-canvas, `canvas/src/claudes.ts`
  - Who should check: Canvases with suggestions and an undo for Claude's changes
- An undo for Claude's direct changes, with a button and Alt+Z. The engine signs a change in the same
  transaction with who and how many entries, so a page knows it from others. What a person built on it since
  stays whole, and the page says what is left.
  - Where: sheet-canvas, `undo_claude` in `crates/sheet-live/src/page.rs` (its PR is on the way)
  - Who should check: Canvases without an undo for Claude's changes
- Finding the Claude Code process that started the canvas, its start time and its command line, on Linux and
  Windows, so that a comment can wake Claude on both.
  - Where: deck-canvas PR 112, `crates/deck-canvas/src/process.rs`; it could move into `os.rs` of the engine
  - Who should check: Canvases whose comments wake Claude
- Text files whose line ends Git changed on Windows, and paths of Windows in an export's check for leaks.
  Ship a `.gitattributes` with `* -text`.
  - Where: deck-canvas PR 112, `store.rs` and `check.rs`
  - Who should check: Canvases on Windows
- Git's bash on Windows takes `scripts/x` for `scripts/x.exe`, so its tar loses the engine. Unpack with
  `System32\\tar.exe`. A release check that runs on both systems needs no Rust build on Windows.
  - Where: deck-canvas PR 112, `scripts/release-check.mjs`
  - Who should check: Canvases on Windows
- A `SidePanel` closes at a press beside it. What belongs to the panel but stands outside it, such as the
  review bar or the version being shown, takes the panel's id in `aria-controls` while the panel is open,
  and a press there keeps it. Otherwise the panel goes, things move, and the press lands on nothing.
  - Where: doc-canvas, `packages/web/src/features/history/History.tsx` and
    `features/suggestions/SuggestionsRail.tsx`
  - Who should check: Every canvas with a `SidePanel`
- A menu or dialog that gives the focus back to a ProseMirror page makes the page scroll. Focus that goes
  through the view does not.
  - Where: doc-canvas, `packages/web/src/editor/focus.ts`
  - Who should check: Canvases with a rich text editor
- The row that the keys are on, in a menu or in the command menu, is told apart from the others by its
  background alone, so that has 12% of the text's colour in it. The one of a button under the pointer was
  1.08:1 in the dark theme.
  - Where: `src/styles/ui.css` and `toolbar.css`
  - Who should check: Every canvas: menus of its own, by the keys and in the dark
- While an earlier version or a merge conflict stands in place of the page, everything that would change the
  page is off: the title, Insert, undo and redo.
  - Where: doc-canvas, `packages/web/src/app/usePageHidden.ts`
  - Who should check: Every canvas with version history
- A rename changes only the characters that differ and never half an emoji, so formatting and comments on
  the rest stay.
  - Where: doc-canvas, `difference` in `packages/web/src/app/title.ts`
  - Who should check: Canvases whose title is part of the document
- A link to a file that is gone says so, instead of opening an empty page that takes words and loses them.
  - Where: doc-canvas, `checkMissing` in `packages/web/src/lib/session.ts`
  - Who should check: Every canvas
- After Accept or Reject the keys are on the next card, and there undo did nothing. Undo and redo work
  wherever the keys are, but in a field, which undoes its own typing.
  - Where: doc-canvas, `GLOBAL_KEYS` in `packages/web/src/features/menus/commands.ts`
  - Who should check: Canvases with suggestions or side panels
- A comment was kept with the name “You”, which others then read as themselves in the file, in Word and in
  the review copy. It now has the person's name from git, and only the person's own page says “You”.
  - Where: doc-canvas, `packages/web/src/lib/user.ts` and `person` in `/api/doc/workspace`
  - Who should check: Canvases with comments
- A chart or a drawing that goes into an export as a picture needs its colors in it. CSS variables of the
  page do not reach into it, and it came out black or not at all.
  - Where: doc-canvas, `standalone` in `packages/diagram/src/files.ts`
  - Who should check: Canvases that export pictures
- Cards of several suggestions covered other work and each other. The one that the person is at has its card, and
  another has one only where it covers nothing, or else a mark. A card keeps off what is picked and what changes.
  “Accept all” counts what still fits, leaves the rest open and says so.
  A card shows by itself only while the half of what it is about is in view. The one that the person is at says
  its name when that is not so. An open comment hides the toolbar of the selection and keeps off the cards.
  - Where: `cardAt` and `placed` in `Suggestions.tsx` in design-canvas `canvas/src/`
  - Who should check: Canvases with suggestions on a surface: deck-canvas
- Going to the next suggestion puts the cursor in it and does not select it, or the toolbar for selected
  text covers it. The bar at the foot says “2 of 3 suggestions”.
  - Where: doc-canvas, `step` in `packages/web/src/features/suggestions/actions.ts`
  - Who should check: Canvases with suggestions
- Someone who looks at an earlier version asks what is different in it. Words that came in are marked and
  those that went are struck through, against the version before it, and a restore can be undone from the
  notice.
  - Where: doc-canvas, `changesSince` in `packages/web/src/features/history/changes.ts`
  - Who should check: Canvases with version history
- Right-to-left text needs no setting: `unicode-bidi: plaintext` on paragraphs and headings puts each one on
  its own side.
  - Where: doc-canvas, `packages/web/src/styles/page.css`
  - Who should check: Every canvas with running text
- Undo Claude took the words that someone else had typed into Claude's new paragraph. With `keep_others`,
  the undo leaves such a paragraph where it is, with their words.
  - Where: `UndoOptions::keep_others` in `canvas_engine::yrs`; doc-canvas,
    `engine/crates/doc-live/src/live.rs`
  - Who should check: Canvases with an undo for Claude's changes
- Deleting a comment, restoring a version and changing a label in a diagram are taken back with Ctrl+Z, in
  order with the typing, though they do not live in the text.
  - Where: doc-canvas, `packages/web/src/lib/pageSteps.ts`
  - Who should check: Canvases that keep something beside the document
- One block that cannot be drawn took the whole page down. Each view of a block now has an error boundary,
  which shows a note in its place.
  - Where: doc-canvas, `packages/web/src/features/blocks/guarded.tsx`
  - Who should check: Canvases that draw blocks or parts with React
- In a window zoomed to 400%, bars that float cover what they are about. The review bar and the button of
  the side panel now stand at the end of the page there.
  - Where: `src/styles/chrome.css`, `src/styles/suggestions.css`
  - Who should check: Canvases with bars of their own that float
- A file that is deleted or moved while its document is open was written again at the next change, or
  silently not at all. The page now says so, keeps the words, and writes the file again only when the person
  asks. Claude's edits are refused until then.
  - Where: doc-canvas, `engine/crates/doc-live/src/live.rs` (`gone`),
    `packages/web/src/features/status/ConnectionBanner.tsx`
  - Who should check: Every canvas that keeps a document in a file
- Bullets, the bar of a quote and the first column of a table stand at the right for a right-to-left script,
  by `dir` on the block and logical sides in the CSS.
  - Where: doc-canvas, `packages/web/src/features/blocks/direction.ts`
  - Who should check: Canvases with lists, quotes or tables
- Word processors ignore `paint-order`, so a label with an outline of its own turns into a blot there. In a
  file, the outline and the words are two texts.
  - Where: doc-canvas, `packages/diagram/src/files.ts`
  - Who should check: Canvases that put SVG in other programs
- Typing while a picture or a drawing is selected replaced it. It now goes after it.
  - Where: doc-canvas, `packages/web/src/features/blocks/direction.ts`
  - Who should check: Canvases with a text editor
- Ctrl+B in the middle of writing ended it, and the next letters were commands. A text with a bold word in it
  was then edited in pieces. One line is now one text: `setWords` in `canvas-tsx` writes it with the elements
  around its words, and `lines` in its tree says how it is made.
  - Where: design-canvas, `canvas/src/line.ts` and `canvas/frame/runtime.tsx`
  - Who should check: Canvases where words are typed in place: make one word bold, type on, and open it again
- A browser scrolls to the caret while words are typed, also in what nobody can scroll back, such as an artboard
  with `overflow: hidden`. The places of everything around the words are kept, and put back at each scroll.
  - Where: design-canvas, `keepPlaces` in `canvas/frame/runtime.tsx`
  - Who should check: Canvases with text that is edited where it stands in a frame of a fixed size
- A link that is pasted from a page takes the kit's look: `setWords` can put words in a component that the file
  imports, and a component named `Link` stands in a line of words as `a` does.
  - Where: `edit.rs` and `tree.rs` in `engine/crates/canvas-tsx`; design-canvas, `kitLink` in `canvas/src/editor.ts`
  - Who should check: Canvases that write TSX: motion-canvas
- A selection of several things was let go by a drag from the gap between them. A press inside the box around
  them now holds all of it.
  - Where: design-canvas, `canvas/src/board/BoardStage.tsx` and `canvas/src/Stage.tsx`
  - Who should check: Canvases where several things are moved together
- Something that Claude added pushed what the person had placed. It now goes in the next free place, in line
  with what is there and with the same gaps, however close that is to the edge.
  - Where: design-canvas, `gap_in` in `crates/board-layout/src/room.rs`
  - Who should check: Canvases where Claude puts things beside a person's own
- Undo Claude pressed after someone accepted or rejected Claude's suggestion undid the edit under the
  decision, and left half of both in the text. The step is passed over once its suggestion is decided on,
  and counts again when the decision is undone.
  - Where: `UndoManager::undo_open` in `canvas_engine::yrs`; doc-canvas,
    `engine/crates/doc-live/src/live.rs`
- One undo took back everything typed without a pause. A step now ends after about forty letters or three
  seconds, at a new paragraph, and when someone goes from typing to deleting.
  - Where: doc-canvas, `packages/web/src/lib/undoSteps.ts`
- Lists copied from Word on a computer come as paragraphs with their bullets as text. They are made into
  lists again, with their levels.
  - Where: doc-canvas, `wordLists` in `packages/web/src/features/navigation/clipboard/office.ts`
- Undo after a restored version took the text back but not the suggestions, and undo of what was done before
  did nothing after it. A page can take a change that its program makes for the person into its own undo.
  - Where: doc-canvas, `asStudioStep` in `packages/web/src/lib/pageSteps.ts`
- A file changed outside the canvas took the open suggestions and comments of that paragraph with it. They
  now stay on their words.
  - Where: doc-canvas, `carry_over` in `engine/crates/doc-live/src/tracking.rs`
- The bar of a picture or a chart covered the words above it. It now goes where no words are: above or
  below, at the right end first.
  - Where: doc-canvas, `packages/web/src/features/blocks/placeBar.ts`
- Formulas go into Word as Word's own math, from the MathML that KaTeX makes.
  - Where: doc-canvas, `packages/export/src/word-math.ts`
- Insert pressed before anyone put the cursor in the page added things above the title. They now go after
  what is on the screen.
  - Where: doc-canvas, `packages/web/src/lib/cursorPlace.ts`
- Dragging a picture asked for it at the address in the file, which leads nowhere from the page. What is
  dragged is made in a document that is not shown.
  - Where: doc-canvas, `packages/web/src/features/navigation/blocks/BlockHandle.tsx`
- Claude's draft took over the empty line that the person's cursor was on, and what they typed landed in
  Claude's heading. While a page is open, what Claude adds goes above an empty last line.
  - Where: doc-canvas, `place_after` in `engine/crates/doc-canvas/src/tools/blocks.rs`
- Undo Claude could not be taken back. The notice now has a button for it, and Ctrl+Z does it in its turn.
  - Where: doc-canvas, `redo_claude` in `engine/crates/doc-live/src/live.rs`
- Undo was empty after another session took the page over. The steps of the old copy go along, each as what
  it changed.
  - Where: doc-canvas, `packages/web/src/lib/earlierSteps.ts`
- The bars that fade while someone types came back only when the mouse moved. They now come back after a
  pause, or when the keyboard leaves the page.
  - Where: doc-canvas, `useTypingState` in `packages/web/src/app/Shell.tsx`
- A highlight in the page had the class of a comment in a card (`dc-comment`), so where Find cut it in two,
  the second piece got the line and the space between two comments.
  - Where: doc-canvas, `packages/web/src/features/comments/comments.css`
- The name on Claude's caret covered the line above it in lists and quotes, just as its words came in. After
  the last word of a block it now stands beside the caret.
  - Where: `placeCaretLabels` in `src/patterns/presence.tsx`; call it after each change of the page
  - Who should check: Canvases with carets of others in text
- The first Shift+F10 at the top of a long page scrolled it and showed no menu, because Chrome first scrolls
  to the top of what has focus, and the menu closes when the page scrolls.
  - Where: doc-canvas, `stayInPlace` in `packages/web/src/lib/contextMenu.ts`
  - Who should check: Canvases with a right-click menu on a page that scrolls
- Words cut with an open suggestion on them came back as plain text with both the old and the new words.
  They keep the suggestion when they are pasted into the same document, and other programs get the words
  without it.
  - Where: doc-canvas, `packages/web/src/features/navigation/clipboard/`
  - Who should check: Canvases with suggestions in text
- In a narrow window the card of a comment covered the words that it was about. It now stands at the other
  end of the window when they are low on the page.
  - Where: doc-canvas, `packages/web/src/features/rail/Dock.tsx`
  - Who should check: Canvases that dock a card in a narrow window
- Redo stayed gray after a decision was undone from the keyboard: the step reaches the other side only after
  the text has changed. The buttons follow the undo manager too.
  - Where: doc-canvas, `useCanStep` in `packages/web/src/app/TopBar.tsx`
  - Who should check: Canvases on Yjs with undo buttons
- `git log --follow` goes on into the file that a new one was made like, so its versions showed those of
  another file. `--name-status` marks that commit with `C`: the list ends there.
  - Where: doc-canvas, `commits` in `engine/crates/doc-canvas/src/history.rs`
  - Who should check: Canvases with a version history from Git
- A suggestion inside code, or across the edge of a list, a table or code, was applied at once or could not
  be rejected. Code is proposed a block at a time, and what a selection across blocks takes out stays in its
  place until someone decides.
  - Where: doc-canvas, `track` in `packages/web/src/features/suggestions/tracking.ts`
  - Who should check: Canvases with suggestions in text
- `**bold**` and the like, typed fast in a tracked document, put the next letters in the wrong place: the
  editor's `applyInputRules` waits for a moment. The rules now run before the next key.
  - Where: doc-canvas, `SuggestedSigns` in `packages/web/src/features/suggestions/extension.ts`
  - Who should check: Canvases with suggestions in text
- Text pasted from a well-known online editor comes inside a bold element, which made all of it bold and
  lost its italics.
  - Where: doc-canvas PR 88
  - Who should check: Canvases that take pasted text
- Resolving a comment, or anything else whose button goes with it, leaves the keys with nothing, and Tab
  starts at the top of the page. `ThreadCard` now takes them; check the other places where a button takes
  itself away.
  - Where: `ThreadCard`, canvas-design
  - Who should check: All canvases with comments
- Deleting a file while the engine has it open brings it back at the next save, and its old link still
  opens. `DocStore::take_away` saves it, closes it and moves its files to the state folder, and `put_back`
  is the undo. It refuses while a page shows the file.
  - Where: `engine/crates/canvas-engine/src/docs.rs`
  - Who should check: All canvases with a home page
- A file that is deleted while it is open and comes back as it was, with Undo or a git checkout, leaves the
  page at "Not saved" until the next change. The engine now merges it again, so the store hears that nothing is
  wrong.
  - Where: `merge_files` in `engine/crates/canvas-engine/src/docs.rs`
  - Who should check: Every canvas: move the folder away and back while it is open
- A call of a tool is held to its schema. An argument of another kind, or with a name that means nothing,
  was left out without a word, and Claude said that it was done. A module asks `spec.problem(args)` before
  it does anything.
  - Where: `ToolSpec::problem` in canvas-engine; motion-canvas PR 6
  - Who should check: Every canvas on the engine
- An edit stays on the element it was meant for when someone else changes the code meanwhile. The page sends
  the code that its ids are from (`seen`), and `follow_ids` gives the ids of now. What is picked and what is
  being typed in follow too.
  - Where: motion-canvas PR 6, `edit_since` in `code.rs` and `catchUp` in `editor.ts`
  - Who should check: Canvases that name elements by an id that is worked out
- What is typed in a side panel field is taken before the pick changes. Otherwise the field already belongs
  to the next element when it loses the focus, and the words go there.
  - Where: motion-canvas PR 6, `leaveField` in `editor.ts`
  - Who should check: Every canvas with a side panel
- A key pressed right after typing ends in a frame still goes to the frame. The frame hands it to the page
  until it has lost the keyboard, only keys that a person pressed, and their release too.
  - Where: design-canvas, `canvas/frame/runtime.tsx`
  - Who should check: Canvases that edit words inside a frame
- What was typed when the connection went is kept and taken when it is back. A field that is disabled while
  someone types in it loses the focus and the words.
  - Where: motion-canvas PR 6, `Fields.tsx`, and `ready` in `editor.ts`
  - Who should check: Every canvas
- "Saved" stays while the main file of an open document cannot be written, such as after a git merge that left
  both sides in it, and what was added since is lost when the session ends. The page asks the store why, says
  "Not saved" and offers to have it repaired or to save over it, with the damaged file kept.
  - Where: design-canvas, `canvas/src/Unsaved.tsx` and `unsaved` in `repair.rs`
  - Who should check: Every canvas: damage the file while it is open, and look
- A published clip plays inside a doc, a slide or a design, stays on its version, and says when there is a
  newer one. `/api/embed?kind=motion` answers with `video` beside the poster: files for a page and for an
  export, captions and a transcript.
  - Where: `EmbedVideo` in `embed.rs` and "Embeds" in `engine/ARCHITECTURE.md`; `EmbeddedVideo` in
    `src/patterns`
  - Who should check: doc-canvas, deck-canvas, design-canvas
- A deck becomes a clip: motion-canvas reads `deck.json`, `slides/<id>.json` and `notes/<id>.md` of a deck,
  and asks `embed` for the picture of each slide by its id. An embed that sets words in a font of a brand
  should carry that font as an `@font-face` with its data, or outlines, since the other canvas may not have
  it.
  - Where: motion-canvas `crates/motion-canvas/src/deck.rs`
  - Who should check: deck-canvas
- Videos that a person brings in: MP4, MOV and WebM, turned as a phone says, trimmed and split without
  changing the file, and drawn into frames with ffmpeg and no browser. For playing in a page, a small VP8
  copy with a key frame every few frames, since a browser reads fewer formats and is slow to jump in a large
  file.
  - Where: `film.rs` in canvas-motion, `Film` in `src/motion`; motion-canvas, `media.rs` for the copies
  - Who should check: Canvases that show videos
- Speech becomes words, and words become speech, on the person's own machine: Whisper and Kokoro in pure Rust, on
  Linux and Windows. A model is downloaded only after a yes that names its size, source and licence, is checked
  against its hash, and is kept once for all projects.
  - Where: `crates/clip-speech` in motion-canvas
  - Who should check: Canvases with recordings, dictation or reading aloud
- The background behind a person at the camera is blurred in the page, with WebAssembly, and the picture goes
  nowhere. Without the blur the camera stays off. It works in Chrome and Edge.
  - Where: `canvas/person` in motion-canvas
  - Who should check: Canvases that use the camera
- A screenshot of a page with a film (a video element) can show the picture before the one it was moved to, or
  none, when the machine is busy. `seeked` comes too early. Wait for `requestVideoFrameCallback`, then draw the
  picture as a part of the page.
  - Where: `came` in `src/motion/clocks.ts`, and `engine/crates/canvas-motion/js/films.js`
  - Who should check: Every canvas that exports films
- Newer versions of ffmpeg take the colours of a video from its pictures and pass over options such as
  `-color_trc`. Say them with the filter `setparams`.
  - Where: `engine/crates/canvas-motion/tests/film.rs` here
  - Who should check: Canvases that use ffmpeg
- Words that are hard to read are found on the finished frame and not in the code: `Renderer::words` says
  which words a frame shows, where, how large and on what color. motion-canvas checks scenes with it.
  - Where: `engine/crates/canvas-motion/src/words.rs` here, `crates/motion-canvas/src/legible.rs` in
    motion-canvas
  - Who should check: Canvases that check a design or a slide
- The free check of an eval suite, which also finds tools and commands that a skill names and the plugin
  does not have. design-canvas wrote it, and motion-canvas has a copy that differs only in the plugin's
  name. It could move here.
  - Where: `scripts/check-evals.mjs` in design-canvas and motion-canvas
  - Who should check: Canvases with evals or skills
- Two files of a page whose names differ only in capitals, such as `Rows.tsx` and `rows.ts`, break the build
  on Windows, though it passes on Linux. motion-canvas had two such pairs (its PR 7), and a small test there
  finds them.
  - Where: `scripts/file-names.test.mjs` in motion-canvas
  - Who should check: All canvases
- One page with the files of every kind, at `/k/home/` of the project's address. A canvas takes part by
  answering for its files (`Files` in the engine: what is in one, its picture, a new one, rename, copy) and
  by giving `useAllFiles()` to its title as `homeHref`. Delete, undo and the list are the engine's.
  - Where: "Files" and "The home page itself" in `engine/ARCHITECTURE.md`; `src/patterns/allFiles.ts`
  - Who should check: Every canvas
- A picture for the home page is drawn from the files, not from an opened document. A page of many files
  would otherwise open and watch them all.
  - Where: `cover` of each canvas's `Files`
  - Who should check: Every canvas
- Search inside the files of every canvas, on the home page and in the command menu. A canvas gives the text
  of a file place by place (`Files::passages`), opens at a place with `takePlace`, and gives `projectFiles`
  to its `CommandMenu`. One passage is one slide, one heading or one row, since all the words have to be in
  one.
  - Where: `found.rs` in the engine; `src/patterns/finder.tsx`
  - Who should check: Every canvas
- A live block of another file in a page: the drawing in a tree of its own (so ids and styles never meet) or
  the clip, drawn again when its file changes, with a link to the file. A canvas gives the reference and a
  height.
  - Where: `LiveBlock` in `src/patterns/LiveBlock.tsx`; doc-canvas holds blocks with it
  - Who should check: Canvases that come to hold blocks. deck-canvas draws its own inside a slide
- Comment threads, which of them wait for Claude, and the hook that wakes it, on Linux and Windows, as one
  crate. The canvas keeps only what its comments are about.
  - Where: `engine/crates/canvas-talk`, under Comments in `engine/ARCHITECTURE.md`
  - Who should check: Canvases with a copy of this code
- A request that belongs to no file wakes Claude once, whichever canvases run, and its answer comes back
  without a tool: the `Stop` hook gets Claude's last message.
  - Where: `asks.rs` in canvas-engine, and "What a person asks Claude there" in `engine/ARCHITECTURE.md`
  - Who should check: Every canvas with a listening hook
- Claude finds the files of every kind with one more option, `everything`, on the list tool that each canvas
  has. A tool of its own would be there five times. The address of a kind is said once and not with each file,
  since the key in it is 48 letters that Claude reads every time: a list of 40 decks is less than half as long.
  - Where: `everything` in `home.rs` of canvas-engine; the same goes for any answer with many links
  - Who should check: Every canvas
- When a listening hook wakes Claude, Claude Code runs the hooks for `UserPromptSubmit` too, with a prompt
  that begins with `<task-notification>`. A hook that takes that for the person's words is wrong. The real
  CLI against a small local stand-in for the model shows such things without an account.
  - Where: `is_own_wake` in `asks.rs` of canvas-engine
  - Who should check: Every canvas with a listening hook
- A page left alone for half a minute dropped its connection and said "Offline" for a moment, because the
  engine never sent a page its own presence back, which y-websocket waits for. The engine now does. A page
  with its own server needs the same.
  - Where: `handle_frame` in `engine/crates/canvas-engine/src/http.rs`
  - Who should check: Every canvas: take the engine, and leave a page alone for a minute
- A second finger on the page zooms and never drags. A stage that follows every pointer moved the thing
  under it, and a pinch pushed a chart off the slide. Follow only the first finger, and stop the drag and
  put the thing back when a second one comes.
  - Where: deck-canvas, `Stage.tsx`
  - Who should check: Canvases with a stage of their own
- A stage that stops a press to drag what is under it also hid the press from the menu, so a long press
  opened none. `ContextMenu` now sees the press first, asks for the menu itself, and sends a
  `pointercancel`, which the stage must take as the end of its drag.
  - Where: `follow` in `ContextMenu.tsx`, canvas-design
  - Who should check: Canvases with a stage of their own
- Keys that make sense in the middle of a sentence need `whileTyping: true` on their command, such as those
  for a comment, for asking Claude and for the next slide. Without it they are dead in a text, while the
  toolbar over it still shows them.
  - Where: `useCommandKeys`, canvas-design
  - Who should check: Every canvas
- The browser reports one finger at a time. A pinch measured at each report takes a fast swipe with two
  fingers for a zoom, as they seem to come together in between. Measure how far apart they are only once
  both have reported.
  - Where: deck-canvas, `Stage.tsx`
  - Who should check: Canvases with a stage of their own
- With forced colors (high contrast on Windows) a background and a shadow are gone, and with them what shows
  the item that has the keys, the chosen button and the edge of a sheet. The shared menus and buttons now
  have a rule for it. A control or a page of your own needs one too: an outline, a border, or `Highlight` as
  its background.
  - Where: `src/styles/forced-colors.css`, canvas-design
  - Who should check: Every canvas: try it with forced colors, using only the keys
- What a person sends to Claude can land below the edge of a long side panel, where nobody sees that it was
  sent. Scroll the panel to the card that was just sent.
  - Where: deck-canvas, round 10 of its review, finding 121
  - Who should check: Every canvas with a long side panel
- Numbers and names on a chart that are placed without measuring them run into each other, lose their ends
  against the page, or cover the next one. Measure each one, look at what is beside it, and move it, wrap it
  or leave it out, in one place for all kinds of chart. Try it with $1,240,000, six names of two words, and
  thin parts of a stack.
  - Where: deck-canvas, round 10 of its review, findings 112 to 116
  - Who should check: Canvases that draw charts
- The page and an exported file round the same number differently: 0.625 is 0.62 in one and 0.63 in the
  other. Office rounds halves up, by the digits a person sees, while most languages round the stored binary
  number. Rounding must also not make a small number zero, or two different numbers the same.
  - Where: deck-canvas, round 10 of its review, findings 117 and 118
  - Who should check: Canvases that show numbers and export them
- Escape puts the export card away from anywhere, but only when nothing else took it. Prevent the default of
  an Escape that did something, such as letting go of a selection, and not of one that found nothing to do.
  - Where: `ExportCard`, canvas-design
  - Who should check: Canvases with an export card
- The command menu finds what a person would type, not only the names of commands: each kind of a thing
  (pie, waterfall) and each field of a panel (units, background). Those have no key and are too many to
  list, so give them as `more`, which are found by typing only.
  - Where: `more` of `CommandMenu`, canvas-design
  - Who should check: Every canvas
- A menu of pictures shows the one that is used now: give its command `checked`.
  - Where: `MenuPictures`, canvas-design
  - Who should check: Canvases that change a kind of something
- The first press after a field does nothing: the field gets smaller or goes as the focus leaves it, what is
  pressed moves away, and the click lands beside it. In a panel that is scrolled to its end, things above it
  move too. Let the field close only once the press is over. `Composer` now does.
  - Where: `afterPress` in `src/components/press.ts`, canvas-design
  - Who should check: Canvases with a field of their own that closes when it is left
- A page that opens asks the canvas about the project, and the canvas reads every file for the answer while
  the document waits. Ask for the list of files only where it is shown.
  - Where: `?docs=none` of the workspace, doc-canvas
  - Who should check: Canvases whose page asks for the list of files as it opens
- Undoing one of several formats on the same words gave one of two results at random, since the engine
  wrote formats in a random order. They now keep the order they are given in: give them in the page's order.
  - Where: engine 0.5.7, canvas-design
  - Who should check: Canvases that write formatted text into shared documents
- Files of another program are opened from the page of all files: chosen in the form for a new one, from the
  command menu, or dropped anywhere. A canvas says which it takes and makes its own file of one.
  - Where: `Files::brings` and `Files::bring` in the engine; `brought` in `src/patterns/brought.ts`
  - Who should check: sheet-canvas for Excel; doc-canvas and deck-canvas could for Word and PowerPoint
- A new file starts from files that the person drops in its form. Claude is asked for a first version, and the
  new file's page says how that stands. A canvas that has the update needs no change.
  - Where: "A new file from what the person gives Claude" in `engine/ARCHITECTURE.md`; `src/patterns/given.ts`
  - Who should check: Every canvas: that the card of `FirstVersion` covers nothing at the foot of its page
- A file that someone hands to Claude is stored under another name when it is called `CLAUDE.md` or `AGENTS.md`,
  since Claude Code takes what is in those for instructions.
  - Where: `plain_name` in `engine/crates/canvas-engine/src/given.rs`
  - Who should check: Canvases that store files of other people for Claude to read
- A panel of comments and suggestions never opens by itself while someone works, since what they look at would
  move. The button for it counts what came. It opens by itself only as the file opens.
  - Where: sheet-canvas `canvas/src/review/`
  - Who should check: Every canvas
- A change that the engine refused must not be announced as done. Ask what came of it before saying so to a
  screen reader or in a line.
  - Where: `entriesOf` in sheet-canvas `canvas/src/SheetMenu.tsx`
  - Who should check: Every canvas
- F6 and Shift+F6 go through the parts of the page, and what lies on the content, such as a chart, is a part of
  its own. Else nobody reaches it with the keys alone where Tab belongs to the content.
  - Where: `toPart` in sheet-canvas `canvas/src/Page.tsx`
  - Who should check: Every canvas
- Where the browser writes 3,5, people type 3,5 and 1.234,5 and 31.12.2026. Read those in fields for numbers
  and dates.
  - Where: `readNumber` in sheet-canvas `canvas/src/numbers.ts`; `crates/sheet-model/src/entry.rs`
  - Who should check: Every canvas with fields for numbers
- Printing the page prints what is on the screen, cut at its edges. Draw pages of paper for `@media print`
  instead, and measure them twice before the print starts, as fonts come late.
  - Where: `PrintedSheet.tsx` in sheet-canvas `canvas/src/`; `print.rs` in its `crates/sheet-live`
  - Who should check: deck-canvas, doc-canvas
- Chrome leaves buttons out of the headings that it repeats on each printed page of a table. Give them as text
  there.
  - Where: `Tile.tsx` in sheet-canvas `dashboard/src/`
  - Who should check: Canvases that print tables
- Copy, cut, paste and duplicate for things that are not text: what is copied carries itself in the HTML of its
  words, so it goes to another file or window and other programs still get the words. A menu has to ask the
  browser for the clipboard.
  - Where: `src/clipboard.ts`: `packed`, `unpacked`, `useClipboardKeys`, `toClipboard`, `fromClipboard`
  - Who should check: Every canvas with things that can be picked
- Elements of one TSX file taken into another, with new ids where the old ones are taken. The imports, functions
  and values they need come along (`import` and `declare` edits), and what a loop draws comes with its loop.
  - Where: `copy_elements` in `engine/crates/canvas-tsx`
  - Who should check: design-canvas
- A dialog that a key opens puts the focus on its Close button, whose tooltip then takes the first press of
  Escape for itself. Give the focus to the dialog in `onOpenAutoFocus`.
  - Where: motion-canvas, `canvas/src/dialogs.ts`
  - Who should check: Every canvas
- A drag that shows at once by moving the picture, and writes the code once when it is let go. A place that the
  code works out is refused with a sentence.
  - Where: motion-canvas, `placing.ts` and `arranging.ts` in `canvas/src`
  - Who should check: design-canvas
- A question to Claude says whether anybody hears it: `Posted::standing` answers `waiting`, `seen` or `away` for
  each thread of a file, and the page gives that to `QuestionStatus`, so it no longer says that Claude is on it
  when no Claude listens.
  - Where: `Standing` in `engine/crates/canvas-talk/src/posted.rs`; motion-canvas, `questions` in `routes.rs`
    and `ReviewPanel.tsx`
  - Who should check: Canvases with comments for Claude
- Words that are typed right after a key that makes a text are kept until its field is there, and what is typed
  is saved while the person types. A frame without an origin gets the focus only once it says that its field is
  there, or a key is lost between the two. A menu runs its command only once it has closed, so a command that
  puts in a text begins to listen in its `chosen`.
  - Where: motion-canvas, `expectWords` and `keepWords` in `canvas/src/editor.ts`
  - Who should check: Canvases that type in a frame
- Letters that none of the bundled fonts has are drawn in a page by a font of the machine, and as boxes in a
  video. The page and the check before an export can say so.
  - Where: `canvas_motion::unwritten` in `engine/crates/canvas-motion`
  - Who should check: Canvases that draw pictures or videos
- A page plays a video or a sound that it holds itself, such as a recording that is not saved yet.
  - Where: `media-src 'self' blob:` in `engine/crates/canvas-engine/src/http.rs`
  - Who should check: Canvases with recordings
- The words of a select no longer lie under its arrow, and stand in its middle at every height.
  - Where: `src/styles/controls.css`
  - Who should check: Every canvas
- A floating toolbar that covers something wherever it stands takes the place where it covers least.
  - Where: `src/components/placement.ts`
  - Who should check: deck-canvas, design-canvas
- Any color by hand, in a picker of our own beside the hex value, since the browser's looks different
  everywhere. It is taken once, when the picker closes, so that it is one step to undo.
  - Where: `other` of `ColorField`
  - Who should check: deck-canvas, design-canvas
- Several lines of a text in SVG: Enter begins a line, a width breaks the others, and a line that was only
  broken for room is joined again when the words change.
  - Where: motion-canvas, `canvas/src/lines.ts` and `flow` in `canvas/frame/runtime.ts`
  - Who should check: design-canvas
- A key that toggles something, such as M for the sound, says what it did, since a letter is easily pressed by
  mistake.
  - Where: motion-canvas, `canvas/src/commands.tsx`
  - Who should check: Every canvas
- The focus goes to the content when what had it goes away, such as the last button of a row, and undo works
  from a number field that has nothing of its own to undo.
  - Where: motion-canvas, `useKeepsKeys` in `canvas/src/hooks.ts`
  - Who should check: Every canvas
- The controls of an embedded clip are our own, with its captions above them. The browser's look different
  everywhere and lie over the captions. The browser must be able to ask for parts of the file, or the clip
  cannot be gone through.
  - Where: `src/patterns/VideoControls.tsx`, used by `EmbeddedVideo`
  - Who should check: Whoever plays clips
- High contrast takes backgrounds away, and with them what is on. Every button with `aria-pressed` now shows it.
  Look at your own marks for what is picked, such as a playhead or a cell. A row or a card with fields in it is
  outlined and not filled, since the words of its parts are in the system's colors.
  - Where: `src/styles/forced-colors.css`
  - Who should check: Every canvas
- A floating toolbar stands beside the selection, or just past what is in the way, before it covers something.
  - Where: `src/components/placement.ts`
  - Who should check: Whoever uses `useToolbarPlace`
- A drag that ends outside the content picks text of the page on its way, and the next drag then moves that
  text. Prevent `selectstart` while something is dragged.
  - Where: motion-canvas, `canvas/src/dragging.ts`
  - Who should check: Whoever has something to drag
- A text in SVG has another height in a window of another size, since the browser rounds its font to pixels.
  Work it out from the font.
  - Where: motion-canvas, `heightOf` in `canvas/frame/runtime.ts`
  - Who should check: Whoever shows sizes of SVG text
- A page that nobody touches heard nothing for half a minute, took the engine for gone and connected again,
  which took the keys out of the field. The engine now says every ten seconds that it is there. A field that has
  the keys should also become read-only and not disabled, or the next letters are shortcuts.
  - Where: `engine/crates/canvas-engine/src/http.rs`
  - Who should check: Every canvas
- Emoji that are joined, such as flags and professions, and lines that mix joined scripts such as Arabic or
  Hindi with others, came out as boxes in a video or stopped the renderer. They are drawn as in the page now.
  - Where: `emoji.rs` and `mixed.rs` in `engine/crates/canvas-motion`
  - Who should check: Canvases that draw pictures or videos
- Open fonts for other scripts, symbols and emoji, in small files by the characters in them, so that a page and
  a video draw the same letters on every machine. Emoji fonts that hold SVG do not show in Chrome, so take one
  with COLRv1.
  - Where: `letters/`, `scripts/build-letters.mjs` and `letters.rs` in motion-canvas. It could move here once
    another canvas needs it
  - Who should check: Every canvas
- The command menu offers to ask Claude for what no command is called, by its `otherwise`.
  - Where: `CommandMenu` in `src/patterns`
  - Who should check: Every canvas
- Something that comes by itself, such as a suggestion, takes no room from the content when it comes. It waits
  in a bar that is there already.
  - Where: `SuggestionsWait` in motion-canvas
  - Who should check: Every canvas
- A dialog that blurs the page behind it makes the browser blur the whole page again whenever anything moves on
  it or behind it, such as a bar that shows progress. Without a graphics card that takes a whole processor. The
  shared dialog dims the page and no longer blurs it.
  - Where: `.dc-dialog-overlay` in `src/styles/toolbar.css`
  - Who should check: Canvases with a blur of their own
- Words that are read from right to left came out in the wrong order in PowerPoint and could not be found in a
  PDF. canvas-look gives the parts of a line in the order in which they are read.
  - Where: `engine/crates/canvas-look/src/parts.rs`; `export/slides.rs` and `export/pdf.rs` in design-canvas
  - Who should check: Canvases that make slides or PDF: deck-canvas
- A link to a web address did nothing in a PDF or a PowerPoint file. `Picture::leads` says where each one is and
  where it leads. PowerPoint refuses a whole file for one address with a letter that belongs in none, so those are
  written as `%` codes first.
  - Where: `leads` in `engine/crates/canvas-look`; `address` in `export/pictures.rs` in design-canvas
  - Who should check: Canvases that make slides or PDF: deck-canvas, doc-canvas
- After "Insert row" the first cell of the new row is open to type in, and Tab goes on to the next cell. A right click
  on a table that is not picked is about the row and the column under the pointer.
  - Where: `rows.ts` in design-canvas
  - Who should check: Canvases with tables: deck-canvas, doc-canvas, sheet-canvas
- The HTML and the plain words in a clipboard say the same in other layouts. Take the words from the plain ones and
  the looks from the HTML, letter by letter, so that bold, italic and links stay and the lines are right.
  - Where: `richWords.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases that take pasted text
- Text and cells pasted from another program keep the looks that a person gave them, and not the black text and
  the white ground that every page has.
  - Where: `grid/src/pastedLook.ts` in sheet-canvas
  - Who should check: deck-canvas, design-canvas
- Escape in an open list of a dialog closed the whole dialog. The shared `Select` keeps the key to itself while
  its list shows. A menu of your own in a dialog needs the same.
  - Where: `Select` in `src/components/Controls.tsx`
  - Who should check: Every canvas with a dialog
- The box that `usvg` gives a text with an emoji is wrong, often far larger than the frame, so checks said that
  the text runs off. `Renderer::words` works it out itself now.
  - Where: `seen` in `engine/crates/canvas-motion/src/words.rs`
  - Who should check: Whoever measures text with `usvg`
- "All files" led to the canvas's own page after the engine had stopped for a moment. The last answer now holds
  until there is another.
  - Where: `useAllFiles`
  - Who should check: Every canvas
- The browser asks one server for six things at once. Mixing the music anew after each change kept those busy in a
  long clip, so a new scene was late and the words typed for it were lost. Ask for heavy things one after another,
  and keep what is typed for something that is not there yet until it is, also when the person goes on.
  - Where: motion-canvas, `mixSoon` and `typeOnceThere` in `canvas/src/editor.ts`
  - Who should check: Every canvas: type at once into something new, in a very long file
- A drawing copied from a drawing app or an icon site is SVG code in the clipboard. Take it as a picture.
  - Where: `drawingIn` in `files.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases that take pictures: deck-canvas
- The way to all files must work while the canvas is stopped. A link that loads a page ends at the browser's own
  error, and takes words that are not saved with it. Go there without a load, and keep the open file, with its
  words, until they are saved. A file that is opened while the canvas is stopped takes no typing until it is there.
  - Where: `stayInPage` and `lib/openSessions.ts` in doc-canvas `packages/web/src/`
  - Who should check: Every canvas
- `scrollIntoView` on an option of a menu scrolls the page too, when the menu is still being placed and is partly
  out of the window. Scroll the list by itself.
  - Where: `lib/showOption.ts` in doc-canvas `packages/web/src/`
  - Who should check: Canvases with menus at the cursor
- Words copied into a place that takes only plain text come as they are read, without Markdown or other signs. A
  command of its own copies those.
  - Where: `clipboard/plainText.ts` in doc-canvas `packages/web/src/features/navigation/`
  - Who should check: Canvases with formatted text
- A file that is made on the page of all files opens with the cursor where the first words go. A file that is only
  opened must not change for that, so its page asks `justMade.take(kind, path)` whether it is the new one.
  - Where: `justMade` in `src/patterns/brought.ts`, used by `app/useReadyToWrite.ts` in doc-canvas `packages/web/src/`
  - Who should check: Every canvas
- What a search inside files found opens at the words, not only at the place that holds them. The address has them as
  `words`, and `takeFound()` gives both and takes them out of the address. A canvas that still calls `takePlace()`
  opens at the place, as before.
  - Where: `src/patterns/place.ts`, used by `app/useAskedHeading.ts` in doc-canvas `packages/web/src/`
  - Who should check: Canvases with places that are longer than the window
- A menu of the bar that is opened with a press while someone writes, and closed with Escape, gives the keys back to
  the words. On the button, what is typed next is lost.
  - Where: `useKeysBack` in `src/components/focus.ts`, in `Menu` and `CommandDropdown` already
  - Who should check: Canvases with menus of their own
- The browser's own print leaves out the bars, rails and panels.
  - Where: the end of `src/styles/chrome.css`
  - Who should check: Every canvas, for what it draws over the page itself
- Words typed in a comment that was not posted yet stay when the card closes, another card opens, or the person
  presses Comment again. Keep them for each thread as they are typed, and give them back to the composer.
  - Where: `kept` and `onWords` of `Composer`; the drafts of `features/comments/store.ts` in doc-canvas `packages/web/src/`
  - Who should check: Every canvas with comments
- A choice at the foot of a comment, such as "Send to Claude", was reached by Tab only after the buttons, and
  Mod-Enter did nothing on it. Give it to the composer as `choice`.
  - Where: `choice` of `Composer`
  - Who should check: Every canvas with something to choose for a comment
- An address outside `/k/` that names no file, such as `/boards/plan`, opened a blank page, since the canvas's
  own page looks for its files beside it. The engine now answers with the page that says it is not here.
  - Where: `page` in `engine/crates/canvas-engine/src/http.rs`
  - Who should check: A canvas whose page reads anything but `/` from its address
- A `<textarea value onChange>` of React undoes one letter for each press in Chrome, and moves the caret to the
  end when Claude or another tab changes its words. The shared `TextArea` does neither, and takes the same props.
  - Where: `src/components/TextArea.tsx`, used by the shared composer and Ask Claude
  - Who should check: Every canvas with a field of more than one line
- When two people type in the same words, the last one to write took the other's away. Merge word by word
  against what the words were when they were opened, and say so when a change of someone else is replaced.
  - Where: `mergeWords.ts` in design-canvas `canvas/src/`
  - Who should check: Every canvas where words are typed on the page
- An iframe loads again when it moves to another place in the page, and what was sent to it is lost: artboards went
  blank when they were put in another order. Keep the order in the page, and change the painting order with
  `z-index`.
  - Where: `Stage.tsx` in design-canvas `canvas/src/`
  - Who should check: Canvases that show several iframes: deck-canvas, motion-canvas
- A group goes on being as large as what it holds: when something in it moves, grows or goes, its outline, its
  sizes and what it is aligned by follow. Resizing it resizes what is in it, and it goes when it is empty.
  - Where: `fitted` in `frame/runtime.tsx` and `spread` in `editor.ts` in design-canvas `canvas/`
  - Who should check: Canvases with groups: deck-canvas, motion-canvas
- Undo of a copy or a paste picks what was picked before, and never what holds it: a Delete right after it took
  the whole artboard.
  - Where: `madeOf` in `editor.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases that pick what an edit made: deck-canvas, motion-canvas
- Undo of a delete picks what came back, unless something else is picked by then, so that the person can go on
  with it.
  - Where: `remember` in `editor.ts` and `takeStep` in `board/editor.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases where things are picked and deleted: deck-canvas, motion-canvas, sheet-canvas
- When all that had the keyboard in a panel is gone, since the panel is about something else by now, the canvas
  gets it, and not the first field of the panel. Typing went into a value of another artboard.
  - Where: `focusKept.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases with a panel that changes with the selection
- What is dropped on something else lies on top of it, already while it is dragged. A note slid under a shape and was
  gone. What has something smaller lying on it stays under that.
  - Where: `raised` in `board/items.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases where things are dragged over each other: deck-canvas
- A line of text without a width breaks when it is moved near the edge of what holds it, or put in a group. Write
  the width it has when it moves.
  - Where: `keptWidth` in `geometry.ts` in design-canvas `canvas/src/`
  - Who should check: Canvases where text is moved: deck-canvas, motion-canvas
- What had the focus in a side panel can go away by being used: a list that became a link, or a button that
  did its work. Give the focus to what is next to it, or the keys go to nothing.
  - Where: `focusKept.ts` in design-canvas `canvas/src/`
  - Who should check: Every canvas
- The browser's own field for a day looks like no other field and cannot be typed in freely. A text field that reads
  days as people write them, with a month to pick from beside it, says what it did not understand.
  - Where: `days.ts` and `DayInput.tsx` in design-canvas `canvas/src/`
  - Who should check: Canvases with days to fill in
- Words that are not sent yet are kept by the browser, so a reload does not lose a comment or a reply. Give the
  shared `Composer` its `stored` prop then, so the browser does not ask whether to leave them.
  - Where: `kept.ts` in design-canvas `canvas/src/`
  - Who should check: Every canvas with comments
- After Escape closes a comment, its pin has the keyboard. Escape and the arrow keys pressed there are for what is
  selected, so the pin passes them on.
  - Where: `Comments.tsx` in design-canvas `canvas/src/`
  - Who should check: Every canvas with comments
- A save of several files can stop between two of them. sheet-canvas lost the cells that moved from one sheet to
  another that way. The shared test stops a save at each step and says what is lost.
  - Where: `canvas_engine::testing::Saving`, engine 0.5.9; `crates/sheet-canvas/tests/saving.rs` in sheet-canvas
  - Who should check: Every canvas. By reading only: deck-canvas ignores a removal that fails, and doc-canvas
    writes with its own function, which the test reports. Both can use `write_atomic` and `remove_file`
- The release and check scripts and the helper that starts an engine in tests are shared, with one file in each
  canvas for what differs. They have the best of the copies: the check of security notices, the names as hashes, and
  the notices of the compiler parts that a Windows build links in, which deck-canvas lacks.
  - Where: `plugin/` here, explained in [PLUGIN.md](PLUGIN.md); `scripts/plugin.mjs` in sheet-canvas
  - Who should check: deck-canvas, design-canvas, doc-canvas, motion-canvas
- A tool that runs many changes from a file saves Claude from writing every row. For a table of 500 rows Claude
  wrote about a tenth as much as with plain calls, and nothing is half done when a line is wrong.
  - Where: `canvas_engine::changes`, engine 0.5.8; `run_changes` in sheet-canvas
  - Who should check: Canvases where Claude makes many alike things: deck-canvas, design-canvas
- The search on the page of all files kept what a file showed of another one after that one changed. Name the
  other files in `Files::reads`.
  - Where: engine 0.5.8
  - Who should check: Canvases whose `passages` read more than the file itself
- Undo Claude can leave or bring back a part of a word: letters that the old and the new word share belong to only one
  of them. `UndoManager::undo_open` takes a change back in someone else's sentence only where the words are still as
  Claude left them, and `count_copies` finds what a page deleted and brought back.
  - Where: engine 0.5.9, `patches/yrs`; `lib/copies.ts` in doc-canvas `packages/web/src/`
  - Who should check: Every canvas where Claude and a person write in the same text
- Something new that was added to a design as the last thing landed under what a list or a condition in the code
  draws there, and could not be brought in front of it. The last place is after that now, for new and for moved
  elements.
  - Where: `canvas_tsx::apply_edits`, `Move` and `Insert`
  - Who should check: Canvases that change the order of what TSX draws: design-canvas. "Bring to front" has to be
    on for the last element too when code draws something after it
- A dialog or a menu that is higher than a low window scrolls, with its heading in sight, and a menu gets no wider
  than a narrow window.
  - Where: `.dc-dialog`, `.dc-menu` and `.dc-ask-menu` here
  - Who should check: Canvases with dialogs of their own: leave their height to the shared styles
- A button that is `disabled` while its work goes on drops the keyboard to the page. `Button` looks and feels off with
  `aria-disabled` too, which keeps the focus; the form or the handler has to ignore a press meanwhile. One that is
  switched off by its own press with a key, such as Undo after the last step, does so by itself, as `IconButton` does.
  - Where: `useKeepsFocus` in `src/components/Button.tsx`, `src/styles/ui.css`
  - Who should check: Canvases with an export dialog or another form that takes a while
- A menu gives its button the focus back as it closes, and the button's tooltip then opened by itself, over the panel
  that was just chosen. After a press of the mouse, focus alone shows no tooltip any more. The keyboard still does.
  - Where: `Tooltip` in `src/components/Button.tsx`
  - Who should check: Canvases with tooltips of their own
- A tooltip that was on its way as a menu was opened with a quick right-click lay over the menu. No tooltip shows
  while a menu is open, or once what it is about has been pushed out of sight.
  - Where: `src/styles/ui.css` and `Tooltip` here
  - Who should check: Canvases with tooltips of their own
- A button with only an icon that opens a menu had no tooltip, since it was no `IconButton`. `CommandDropdown` takes
  a `tip` for it, and the arrow of `SplitButton` has one.
  - Where: `CommandDropdown` and `SplitButton` here
  - Who should check: Canvases that give `CommandDropdown` a plain button with an icon
