# Decisions log

Defaults chosen while building, without stopping to ask, so they can be revisited.

- 2026-12-30: The names that must stay out of the repository come from the variable `FORBIDDEN_TERMS`, a secret on
  GitHub. Hashes of short names can be guessed, so they are not kept here either.
- 2026-12-22: A design is any folder with a `canvas.json`, with no special folder ending. The file
  itself marks it, and `designs/approvals` reads better in a repo.
- 2026-12-22: Ids are lowercase letters, digits and hyphens. They name files, and two ids that differ
  only by case would be one file on some systems.
- 2026-12-22: Artboards import their kit as `@kit`, whichever kit it is. A design can then change its
  kit in one place, and a hand-off rewrites one import.
- 2026-12-22: An element's id is written into the source only when something is stored about it. Most
  code then stays free of ids, and what is stored never loses its element.
- 2026-12-22: The live design keeps each artboard, flow, note and tweak value under its own key, and
  each source as text. Two people then collide only on the same item, and edits to one source merge.
- 2026-12-22: The starter kit is in `starter-kit/kit/`, not in a top-level `kit/`, which would make the
  engine list design-canvas itself as a brand kit.
- 2026-12-22: The starter kit's built files (`starter-kit/kit/dist/`) are not committed. `pnpm install`
  builds them, so a clone and a release always hold what the sources say. `catalog.json` is committed,
  because Claude and reviewers read it, and a check fails when it is out of date.
- 2026-12-22: The starter kit uses Geist, Geist Mono and Source Serif 4, cool greys and one blue. They
  are open, complete and quiet enough to stand in until a design has a brand kit.
- 2026-12-22: A wireframe is a mode of the same components (`data-fidelity="wireframe"`), with a few
  primitives beside them. A design then gains fidelity with one switch and nothing is rewritten.
- 2026-12-22: Screenshot tests keep one set of baselines for local runs and one for CI, as canvas-design
  does. Running the CI workflow with `update-snapshots` on a branch writes CI's set.
- 2026-12-22: Where a file and the live design changed the same lines of an artboard within the half
  second before a save, the file wins. An edit on disk is a finished one, and a mix of two half edits
  would not compile.
- 2026-12-22: A `canvas.json` that cannot be read, such as one with merge markers in it, is never
  written over. The code of the artboards is still saved, and the outline says what is wrong.
- 2026-12-22: `write_artboard` merges with what the person changed since the version it is based on, and
  is refused when both changed the same lines. Guessing whose edit should win would lose work.
- 2026-12-22: `remove_artboard` keeps a copy of the code in `.design-canvas/removed/`, since it may
  never have been committed.
- 2026-12-22: Until suggestions exist, Claude's code edits are refused in a design whose `mode` is
  `suggest`, rather than made directly against the person's setting.
- 2026-12-22: Artboard frames share the engine's one port. A frame has no origin and makes no requests,
  so a second port would add nothing but another port to forward.
- 2026-12-22: Dragging moves an element that is placed freely, and changes the order of one in the flow.
  A drag never takes an element out of its layout.
- 2026-12-22: Arrow keys move by one pixel, and by ten with Shift, as people know it. A drag
  settles on what is near it unless Control or Command is held.
- 2026-12-22: `canvas/` is tested in detail on a stand-in for the engine, which can stall, drop and
  break on purpose. `canvas/e2e/engine.spec.ts` proves the main paths on the real engine and starter
  kit.
- 2026-12-22: Skills name only tools that the engine lists, and commands are added when their tools
  land. A test keeps the evals' copy of the tool list the same as the engine's, so CI enforces it.
- 2026-12-22: `/design-canvas:new` stops after the wireframes unless asked for the finished design. A
  change to the flow costs little there and much later. Changed on 2026-12-29, see there.
- 2026-12-22: Code that does not compile is still written, and the answer says what is wrong. Refusing
  it would hide from the person what Claude is working on, and lose the work when Claude stops there.
- 2026-12-22: A design whose kit is missing is drawn with the starter kit, and the canvas says so. A
  blank canvas would look like lost work.
- 2026-12-22: One artboard's code is at most 256 KB, the most the shared compiler reads.
- 2026-12-22: A comment sent to Claude is a request, and its thread stays open after Claude answers.
  The person who asked decides when it is done.
- 2026-12-22: `await_requests` gives each request once, and `get_feedback` gives all that still wait, so
  a session that stops halfway loses none.
- 2026-12-22: A comment outlives the artboard or element it is on. It may hold the reason for the change.
- 2026-12-22: Claude's file edits to a design are checked by a hook and not refused. The canvas already
  keeps its last good copy, and what Claude needs is to hear what is wrong at once.
- 2026-12-22: The hooks do not announce requests from the canvas yet. That, and waking Claude for one,
  come with comments.
- 2026-12-22: The checker reads every value in an artboard's code, not only inline styles, and flags a hex
  outside a style only where it cannot well be anything else. A false alarm teaches people to ignore it.
- 2026-12-22: A raw colour or an off-kit component is an error, and a size off the scale a warning. A
  colour breaks in the other theme; one tighter row can be meant.
- 2026-12-22: Changes are kept when they break the kit, and answer with the findings, as with code that
  does not compile. Claude corrects them, and the person is never shown less than what is there.
- 2026-12-22: Missing states are asked for only of screens that somebody has drawn, and an unfilled state
  still counts as missing.
- 2026-12-22: A comment sent to Claude in the session's own page wakes Claude by itself, with no command
  to run first. One that came from a file, such as with a git pull, may be anyone's words, so it waits
  for the person's next prompt.
- 2026-12-22: The hooks say how many comments wait and where, and not what they say. The words come from
  `get_feedback`, which says who wrote them.
- 2026-12-22: A run that ends with its answer, such as `claude -p`, is not listened for, since the
  listener would keep it from ending.
- 2026-12-22: A kit with only tokens is drawn with the starter kit's components, and roles it does not
  set keep the starter kit's values. A brand then needs no component code to be useful.
- 2026-12-22: `locked` is read from `.canvas/config.json` and no tool changes it. The file is reviewed like
  any other, so whoever owns the project decides, and Claude cannot unlock it in passing.
- 2026-12-22: A design made with another kit is drawn with the project's kit once the project is locked, and
  the canvas says so. Its `canvas.json` keeps the kit it names.
- 2026-12-22: Claude has one open suggestion for an artboard at a time, and later changes build on it.
  A pile of small ones that depend on each other could not be judged one by one.
- 2026-12-22: In `auto`, moving, renaming and resizing artboards happens at once, also when they have
  content. It loses nothing, and a canvas that is being laid out would drown in suggestions.
- 2026-12-22: A stale suggestion is kept and marked rather than merged by guesswork or dropped. The
  person can still read it, and Claude can write it again.
- 2026-12-22: Claude writes directly while it builds what the person asked for and they have not reacted
  yet, also over a wireframe they approved. Every later change to it is a suggestion.
- 2026-12-22: `/design-canvas:watch` stays, for places where hooks cannot run. It waits a minute at a
  time, since a wait that the person interrupts still takes a comment until it ends.
- 2026-12-22: In a frame, `img`, `video` and the other tags that show a file are drawn by a small
  component that puts the file in, so code that compares a child's `type` with `'img'` does not match.
  A picture in the style of an element made outside a component, or kept by `useMemo`, shows only if it was there first.
- 2026-12-22: `kit_from` reads only files in the project, and never runs them. For a brand guide, a
  picture or a deck, Claude reads it and passes the values, since judging a page is what Claude is for.
- 2026-12-22: A colour found in an app is moved when text in it could not be read, and the answer says
  so. A colour the person or Claude names is used as it is, and the checker warns instead.
- 2026-12-22: Making a kit again keeps its version, guide and rules. They are written by hand; the
  tokens, fonts and logo are what is read again.
- 2026-12-22: A board is one `board.jsonl`, with the board's own title and settings on its first line. One
  file cannot get out of step with itself, and an item on a line keeps diffs and merges small.
- 2026-12-22: Which section an item is in follows from where it is and is not stored. A stored one could
  disagree with what the person sees after a merge or a hand edit.
- 2026-12-22: An arrow stores what it links, never its path. The path then never goes stale, and moving
  an item changes one line of the file.
- 2026-12-22: Colours on a board are names, so a board has one set of them that goes together.
- 2026-12-22: A specimen is an ordinary design in `designs/`, so a person comments on it like on any
  other, and it can be committed or deleted.
- 2026-12-22: An export compares the kit with `release.json` in the kit's folder, not with git. It then
  also works in a project without tags, and before the change is committed.
- 2026-12-22: A changed value is a minor step and not a major one. Designs still work, and moving to a
  new look is what an update of a kit is for.
- 2026-12-22: An exported kit is one folder that is both the plugin and its marketplace, so a brand
  needs one repository and people need two commands.
- 2026-12-22: Boards are laid out in Rust with `graphlay`, not with a JavaScript library in the page. Claude
  can then arrange a board that nobody has open. It nests sections, has no unsafe code and gives the same
  drawing every time.
- 2026-12-22: An arrangement makes room by moving what is to the right of and below it by the same amount.
  Everything else keeps its place, and nothing that was apart ends up on top of something.
- 2026-12-22: What the checker finds is a count beside an artboard's label and not a mark on each element.
  The design stays free of marks, and the list says what to do. Tab passes the count by, so it still goes
  from artboard to artboard.
- 2026-12-22: A small control with 24px to itself counts as 24px large, as the accessibility guidelines
  have it, and a link inside a sentence is not measured. On a phone a control still needs 44px.
- 2026-12-22: An artboard in another canvas is a picture in an SVG, not a running frame. It is then the
  same on the page, in Claude's look and in an exported file, and no design code runs there.
- 2026-12-22: An embed shows the design as it is on the canvas, without open suggestions. A slide should
  not change before the person has accepted something.
- 2026-12-22: `look` always uses the renderer in the engine for now, also when a page is open. The page
  can hand over an exact picture later without a change to the tool.
- 2026-12-22: The kit panel writes to the kit's files at once, with an undo of its own. A kit is shared by
  designs, so taking back a change to one design must not change the kit under the others.
- 2026-12-22: Only a kit named by `kitDev` in the project is changed on the page. An installed one would be
  overwritten by its next update.
- 2026-12-22: Pages ask whether the kit changed, instead of being told. It works for any editor of the
  files and needs nothing new in the shared engine.
- 2026-12-22: Dragging a tweak shows it only to the person who drags. Others, and the file, get the value
  once it is let go, so a drag is one step to undo and one change in git.
- 2026-12-22: A chosen value that a changed tweak no longer offers is held to its range or passed over, and
  stays in `canvas.json`. Claude may bring the option back, and the choice then counts again.
- 2026-12-22: A suggestion shows its artboard as suggested when it arrives, since that is what the person
  asked to see. It starts on Before when the person has something picked, typed in or tried out there, or
  when it cannot be accepted, so nothing they work on goes from view.
- 2026-12-22: An artboard shown as suggested cannot be edited. Picking something in it by the layers panel,
  or trying it out, shows it as it is now.
- 2026-12-22: Accepting or rejecting several suggestions is one step to undo.
- 2026-12-22: A folder is a design or a board, never both. The tools they share can then tell from the
  path alone, and one that holds both files is taken for the design.
- 2026-12-22: Where a file and the live board changed the same item, the fields that changed on disk win and
  the item keeps the others. Moving a note while its words change in a file loses neither.
- 2026-12-22: An area comment is about the items whose middle is in the area, the sections wholly in it
  and the arrows between them. A person who circles some notes does not mean the section around them.
- 2026-12-22: A comment is signed with the name git has for the person, since the file goes into git with it.
- 2026-12-22: Send to Claude starts without a tick for a comment and with one for Ask Claude, so a note to
  oneself goes nowhere. After that it stays as the person last left it. In a thread that Claude is
  part of, every answer goes to Claude, so there is no box to tick.
- 2026-12-22: Comments are no steps to undo. Claude may have read one or answered it by then. A person
  edits, deletes or resolves a comment instead.
- 2026-12-22: A pin sits at the top right corner of its element, so it goes where the element goes. The
  point that was pressed is kept too, for when the element is gone and to tell copies in a list apart.
- 2026-12-22: On a board in `auto`, Claude's new items, moves, links and arrangements happen at once, and
  rewriting or taking away what a person wrote waits. Moving things is easy to undo, and words are not
  Claude's to change. Items Claude made, and nobody has rewritten, it changes at once.
- 2026-12-22: Accepting a suggestion on a board keeps an item where the person has moved it since. A
  suggestion is about what the item says far more often than where it is.
- 2026-12-22: What Claude adds for a comment on an area goes below what the comment is about, and stays
  part of what a later change for that comment may touch.
- 2026-12-22: What a template puts on a board counts as Claude's, so filling it in never waits as a
  suggestion. A template is only for a new board.
- 2026-12-22: A dropped sketch or document is a reference, with a folder of its own and a card on the
  canvas, and not an asset. It shows what the design came from, and never ends up in the product by mistake.
- 2026-12-22: Artboards say which references they are drawn from, where in them and what was taken. The person
  can then check a draft against its source, and a test can tell whether a reference was used.
- 2026-12-22: Photos are stored upright, at most 2,560 pixels long and without their Exif data. A design is
  committed, and the place where a sketch was photographed does not belong in a repo. Films and
  documents are kept as they came.
- 2026-12-22: Files are read in a child process. A damaged or hostile document then costs its reader and not
  the canvas.
- 2026-12-22: Taking a reference off the canvas moves its files to `.design-canvas/removed/`, and undo
  brings them back.
- 2026-12-22: Claude's tools take files from the project only, as `kit_from` does. What Claude may read
  elsewhere is for Claude Code's own permissions to say.
- 2026-12-22: A press inside a section, away from its title and its edge, starts a box to pick with, and
  does not move the section. People select inside a section far more often than they move it.
- 2026-12-22: Moving a section moves what is in it, and removing one leaves what was in it on the board.
- 2026-12-22: Everything typed from opening an item's words to closing them is one step to undo.
- 2026-12-22: Lines on the same item keep off one another where they can, and labels are drawn over every
  line. A line on top of another reads as one arrow with two ends.
- 2026-12-22: What Claude is doing stays on the canvas for 20 seconds after its last tool, because no tool
  says that Claude is done. That is long enough for Claude to think between two tools, and it goes at
  once when Claude waits for requests. The view stays where the person put it, and a press on the status
  goes to where Claude is.
- 2026-12-22: Variants have a number, counted from 1 in canvas order, on the canvas, in the layers and in
  what Claude reads, so "mix 2 and 4" means the same to everyone. When one goes, the ones after it move up.
- 2026-12-22: Variants stay in one row beside their artboard. When a screen is in the way, their row starts
  below, since comparing them side by side matters more than being next to the artboard.
- 2026-12-22: Using a variant gives its artboard the variant's code, size and tweak values, and keeps the
  artboard's name, place and flows. The variant stays, so nothing has to be decided for good.
- 2026-12-22: Claude cannot set a tweak the person has moved. The value is theirs, and a change to where a
  tweak starts can be suggested like any other change to the code.
- 2026-12-22: `link` is refused in a design that takes every change as a suggestion, since a suggestion is
  about one artboard and a link is about two. In every other mode it is made at once: it changes nothing
  that the person sees on an artboard, and one step takes it away.
- 2026-12-22: On a board every suggestion shows at once, dashed, and only the one the person is at has its
  card. A press on something that is only suggested shows its card, and does not move it.
- 2026-12-22: Working on an item that has a suggestion shows it as it is, so nobody edits words that are
  not theirs yet.
- 2026-12-22: A board stays where the person is while Claude works, until they switch on following, which this
  browser remembers. Then it goes along, and stays put for 15 seconds after the person did something, and while they write, comment or review. What
  Claude did out of view meanwhile is offered in one line.
- 2026-12-22: Words on a board too small to read are drawn as bars, one for each line, which is quicker and
  still shows how much there is.
- 2026-12-22: Once a design is in review or approved, everything Claude changes in `auto` mode is a
  suggestion, new artboards too, as in doc-canvas. A design set to `direct` stays so, since a person
  chose that.
- 2026-12-22: A change of the review state is always an entry of the decision log, with the name and the
  time. An approval that nobody can be asked about is worth little.
- 2026-12-22: The review state is not undone with the design's edits, and an edit does not take an
  approval back. The log and the history say what was approved when.
- 2026-12-22: A link back to the screen the person just came from plays its transition in reverse, so
  there is no second kind of transition to choose.
- 2026-12-22: Each screen keeps its state while a design is played, so going back finds it as it was
  left. Start again begins every screen afresh.
- 2026-12-22: A press beside the links shows for a moment where they are, but only when the press did
  nothing in the artboard itself.
- 2026-12-22: Presenting holds an artboard in a phone, a tablet or a window by its size, and never draws it
  larger than it is. A visual has no device. The frames are plain shapes, of no maker's device.
- 2026-12-22: Where the browser does not allow the full screen, presenting fills the window.
- 2026-12-22: Links are drawn over the canvas only in the Flow view, so they never lie on a design that is
  being edited. What a link does is set in the properties, there and in every other view.
- 2026-12-22: Only a whole artboard can lead on after a delay, in the page as in the `link` tool.
- 2026-12-22: Sample data is a set the artboard exports, and which one shows is a view, like dark mode. It
  is not saved, so looking at a full list never changes the design. The check judges the first set only.
- 2026-12-22: A state that is added by hand begins as a copy of its screen, in the row below it. Until its
  code or tweaks differ from the screen's, it still counts as missing, for the checker and when Claude is
  asked to draw the rest. Claude is asked for the states that the kit wants of every screen. The kit's
  optional ones and the usual five can be added by hand.
  asked to draw the rest.
- 2026-12-22: Seeing a screen at several widths is a view over the window, not more artboards, so one
  artboard stays the only place it is drawn. The widths are the kit's breakpoints and the artboard's own; a
  kit without any gets 390, 834 and 1280 pixels.
- 2026-12-22: Returning to an exploration first saves the design as it is, as "Before" and its name, unless
  the same is saved already. So going to and fro never loses anything, and never piles up copies.
- 2026-12-22: One artboard that comes back from an exploration stays where the artboard is now. Returning
  to all of it puts everything where it was. The design keeps its title and how Claude's edits land.
- 2026-12-22: An asset that has changed since an exploration was saved stays as it is now, and the person
  is told. Writing over a picture could change other artboards.
- 2026-12-22: Claude cannot return to all of an exploration in a design where every change is a suggestion.
  It can suggest the artboards, or the person returns to it in the canvas.
- 2026-12-22: A hand-off goes to `handoff/`, in the open and not in the git-ignored folder for exports.
  It is read by another session, often in a fresh clone, so it has to be easy to commit.
- 2026-12-22: Chosen tweak values stand beside the code in a hand-off and are not written into it. The
  canvas never changes code it was not asked to, and whoever builds takes the props out anyway.
- 2026-12-22: Without a package for its kit, a hand-off brings the built components along. The screens then
  run anywhere React does, and the product replaces them one at a time.
- 2026-12-22: A hand-off can be written while things are still open in the design, and says what they are.
  Only the person knows whether they matter.
- 2026-12-22: A picture dropped on a board gets the name of its file as its description, and comes in at
  most 480 units long. One pasted on another board takes a copy of its file along.
- 2026-12-22: A video on a board shows its first frame and plays where it is, one at a time. Pressing the
  board stops it.
- 2026-12-22: A picture that is dropped on an artboard becomes part of it, and beside the artboards it is a
  reference. Holding Alt makes it a reference in both places. Documents are always references.
- 2026-12-22: A dropped picture never goes into words, a button or what a loop draws, but beside them. In a
  loop it would show many times.
- 2026-12-22: Taking a reference off the canvas also takes it out of what artboards say they are drawn from,
  in one step to undo.
- 2026-12-22: A component of the app is imported by its path, as `@repo/src/Badge`, and works without the
  app being built or running. Aliases of the app do not work in an artboard itself, so that one line
  means the same file in every design.
- 2026-12-22: An artboard imports the app's stylesheet itself when it needs it. A setting for the whole
  design would also restyle artboards that use only the kit.
- 2026-12-22: Tailwind is not run. The app's built stylesheet has its classes, and `find_components` says
  to use that.
- 2026-12-22: What is drawn goes into the artboard's outermost element, on top of everything, and never
  into the box that happens to be under the pointer. Group and the layers list can put it elsewhere.
- 2026-12-22: The pen stays on after a stroke, and every other tool gives way to selecting what it made.
- 2026-12-22: A line takes its colour from the element's text colour, so the properties change it as they
  change words. Its width stays the same when the line is stretched.
- 2026-12-22: Exports go to `.design-canvas/exports/<design>/`, which git already ignores, and not to a
  `build/` folder, which a project's own tools may empty or commit.
- 2026-12-22: Something that looks like a secret stops an export until the person has seen what it is and
  said it may go. A path or an address on this computer is only pointed out.
- 2026-12-22: An exported prototype holds only the artboards that can be got to from where it starts, so
  that a screen nobody can reach is not sent along unseen.
- 2026-12-22: The `.zip` leaves out comments, open suggestions and what the design was drawn from.
- 2026-12-22: An exported desktop screen fills the window, as the product would. A visual keeps its size.
- 2026-12-22: On a phone, an exported prototype is shown without a drawn device around it.
- 2026-12-22: Artboards can import `motion/react`, `three` and three parts of `three/addons`, by the names
  they have on npm, so the code runs in a product as it is. There is no React layer for 3D: its elements
  would not be ones the canvas can select or write to.
- 2026-12-22: A library is given to a frame only when its artboard imports it. `three` alone is three times
  the size of a frame.
- 2026-12-22: Claude's `look` leaves the canvas of a 3D scene empty and draws all around it, and says so,
  since the renderer without a browser has no graphics card.
- 2026-12-22: A PNG has two pixels for each pixel of the design unless told otherwise, and shows the frame
  as it opens, without what is further down.
- 2026-12-22: Text in a PDF is drawn as shapes with unseen words over it, not with fonts. It looks the same
  everywhere, and no font is given to others whose licence may not allow it.
- 2026-12-22: A slide rebuilds the artboard from text and shapes, and only what cannot be rebuilt is a
  picture. All slides have the size of the first artboard, since a deck has one size, and others are fitted
  into it.
- 2026-12-22: No font goes into a PowerPoint file, as its licence may not allow it. The answer names them.
- 2026-12-22: A design goes to deck-canvas as a new deck, beside the design unless told otherwise, and never
  over one that is there, since somebody may have worked on it. The next one gets a number. Its colours are
  the design's own and not the pack's, so that the slides look like the design.
- 2026-12-22: A doc shows an artboard as a picture with a link back to it. It does not play there: a page in a
  doc of doc-canvas may not run the modules an artboard is made of. A live block can follow when doc-canvas
  runs on the shared engine.
- 2026-12-22: Several files exported on the page download as one `.zip`, since a browser asks before it takes
  many. A secret stops an export there too, and the person who sees where it is can let it go along.
- 2026-12-22: A copy for review leaves out the comments that are in the design already, open suggestions and
  the notes on the canvas. They were said among the people of the project.
- 2026-12-22: What a reviewer says in a copy never sets Claude to work, also when it says `@claude`. Somebody
  in the project reads it first and asks.
- 2026-12-22: Somebody who may edit a design outside the project gets the `.zip`. A copy is to look at, with or
  without comments.
- 2026-12-22: A copy asks for a name before the first comment and keeps comments in the browser. The file the
  reviewer saves is what comes back, since the copy reaches no network.
- 2026-12-22: A reference that Claude adds is there at once, also in a design that was approved. It is
  material beside the design and changes no artboard.
- 2026-12-22: A right click selects what is under it and opens a menu with the usual commands and their keys.
  A click inside something that is selected is about that, so a card can be picked first and then acted on.
- 2026-12-22: Fields, words being typed and a design that is played keep the browser's own menu, for its
  spelling help and because a prototype is to behave as the product would.
- 2026-12-22: Pasting from a menu makes the browser ask once whether the page may read the clipboard. When it
  may not, the canvas says so and names the keys, which always work.
- 2026-12-22: Ask Claude in a menu opens the same card as a comment, already set to go to Claude. It does not
  change what the person chose for their other comments.
- 2026-12-22: A press outside a right-click menu only closes it. The canvas acts on the press and not on the
  click, so the whole press is held back.
- 2026-12-22: A finger goes 12 pixels before it drags, and a mouse or a pen 3. A finger is never quite still,
  and with 3 a long press moved what it was on instead of opening the menu.
- 2026-12-22: `convert_board` is a tool of its own beside `export`. An export is a file to send away, and a
  conversion is something new to work on in the project.
- 2026-12-22: A conversion keeps every word of the board and adds as few as it can. Sentences, titles that
  say something and real controls are Claude's to write afterwards, with the person.
- 2026-12-22: A deck keeps the board's colours only as the fill of shapes. Lines, words and type sizes are
  the pack's, so another pack can take over.
- 2026-12-22: Wireframes take the steps of a flow as screens, or the sections when arrows lead from one
  section to another. `screens` chooses the other.
- 2026-12-22: The pictures of the README come from a script on the real engine and a made-up project, and
  CI takes them on every pull request without comparing them. A README that shows what no longer works then
  fails, and a small difference in how text is drawn does not.
- 2026-12-22: The history is what git has. The studio reads it and never commits, checks out or fetches, so
  the person's repository is only ever changed by them. What is not committed shows as what is new now.
- 2026-12-22: A version touched an artboard when its code, name, size, kit or tweak values changed, or a
  file it shows. Moving it on the canvas is left out, since it looks the same.
- 2026-12-22: A version is drawn with the kit as it is now. The kit it was made with may be a package that
  is no longer installed.
- 2026-12-22: A version comes back artboard by artboard and not all at once. All of a design can already be
  taken back with git, and a saved exploration keeps one to return to.
- 2026-12-22: A person who brings back an artboard from a version gets a suggestion too, signed with their
  name. They see it in place, beside what is there now, before anything is replaced. Its tweak values are
  not part of it.
- 2026-12-22: Two versions show side by side with only the artboards that differ, since most commits touch
  one of many.
- 2026-12-22: Exports of a board show what is on it and not what is suggested or said about it, with 40
  units of room around it. They are light unless dark is asked for, whatever the page shows.
- 2026-12-22: The top bar has nine controls, since the review state and Claude's edits are both settings of
  the review and people need to see them. All that changes how the canvas is shown is in the View menu.
- 2026-12-22: A press beside a panel that lies over the canvas closes it and also does what it does on the
  canvas, so picking another element takes one press and not two.
- 2026-12-22: Export opens its dialog at once. The other ways to share are in a small menu beside it.
- 2026-12-22: Designs and boards share one home page, since a project has a few of each and both begin the
  same way. It behaves as the page of all decks in deck-canvas does.
- 2026-12-22: A design or board that begins on the home page goes in `designs/` or `boards/`, in a folder named
  after its title. Renaming it later leaves the folder, so links and git history stay whole.
- 2026-12-22: The picture of a design on the home page is one artboard and not all of them, which would be
  too small to know it by.
- 2026-12-22: An artboard is an animation when it says how long it runs, in `animation`. A video needs an end,
  and only who made the artboard knows where that is.
- 2026-12-22: A video is made picture by picture with the artboard's time standing still in between, not by
  filming the screen. It has every picture on any computer, and needs no permission to share a screen.
- 2026-12-22: A video is H.264, which plays everywhere. A browser that cannot encode it makes VP9 or AV1, and
  the answer says so. It has 30 pictures a second unless told otherwise, and is as sharp as brings its long
  side near 1920 pixels.
- 2026-12-22: Videos have no sound yet. The skill says so before somebody relies on it.
- 2026-12-22: A video shows motion even when the person who exports it has turned motion off for their own
  screen, since others will watch it.
- 2026-12-22: `mediabunny` writes the MP4. It is under the MPL 2.0, which allows it in a product as long as its
  own files stay open, and it replaces a library under a freer licence that is no longer kept up.
- 2026-12-22: Escape while words are typed on an artboard saves them, as it does on a board. Losing words is
  worse than an undo, which brings the old ones back.
- 2026-12-23: One plugin holds the engine for Linux and the one for Windows, so there is one thing to install.
  What it starts, `scripts/design-canvas-engine`, is a few lines of shell that all canvas plugins share
  and that say once when no engine can run. Windows starts the `.exe` of that name beside it, and needs no shell.
- 2026-12-23: Names that Windows keeps for itself, such as `aux`, are given to nothing new on any system, so a
  design made on Linux opens on Windows. What has one already is still read.
- 2026-12-22: An empty design offers sizes for a first artboard, and an empty board offers the templates that
  Claude uses, from the same files. What a person starts with is their own, so it loses the mark that
  Claude made it.
- 2026-12-22: The mark beside an artboard's name counts what is wrong. Missing states are not counted, because
  nearly every new screen has some. The properties offer them, and Shift+F and Claude still list them.
- 2026-12-22: What an empty canvas offers can be closed, and leaves for good once something was made. This
  browser remembers it for each design and board. After that one line says how to begin.
- 2026-12-22: The status bar offers to follow Claude on a board only while Claude is at work. Shift+F and the
  command menu have it at any time.
- 2026-12-22: Claude's name tag stays inside the window. At an edge it moves to another side of what it marks,
  and it lies over that only when it fills the window.
- 2026-12-22: Ctrl or Command with Enter adds the next note, since that is the key people know from other
  whiteboards. Escape or a press elsewhere ends the writing, and Tab still leaves the words.
- 2026-12-22: The next note goes to the right, past what is there. In a section it fills the rows, and the
  section grows, unless something under it would then come to be in it.
- 2026-12-22: The words of a note are as large as it has room for, in steps, up to an eighth of its shorter
  side. The size is worked out and not stored, so a note has the same fields as before and notes that
  Claude writes are set the same way. Shapes and loose text keep one size, so that diagrams stay even.
- 2026-12-22: The page and the engine choose that size by one list of letter widths, not by measuring, so
  that an export always has the size the page shows.
- 2026-12-22: `L` on a board draws an arrow without heads. A line is no kind of its own, so it can be bound to
  items and given heads later.
- 2026-12-22: A layer goes by its words, then by what it is. Component names from the code show nowhere on
  the page, and a drawn shape is told from a box by having a fill and nothing in it.
- 2026-12-22: A field with nothing written says what comes out, in the kit's name for it and in grey. Its
  empty choice is "Default", which takes away what was written.
- 2026-12-22: The bar over a selection has text size, color and fill. The buttons that move an element in its
  flow and select what holds it went into its More menu, since both have keys.
- 2026-12-22: Two of the kit's colors that look the same in both themes are one swatch with both names.
- 2026-12-22: The name of a narrow artboard goes on past its edge as far as nothing is there, and comes before
  its findings and its Play button.
- 2026-12-22: People read "color", spelled the American way, on the page, in findings and in the README.
- 2026-12-22: Insert is one panel for components and pictures, first on the right of the top bar. What is pressed goes
  after what is selected, else on the selected artboard, else on the one nearest to the middle of the window.
- 2026-12-22: A pasted or chosen picture goes onto an artboard when one in view can take it, and only else beside
  the artboards. Holding Alt while dropping still keeps it as a reference.
- 2026-12-22: An artboard's background is the fill of the element around everything on it, so the code stays plain
  React. Setting it makes that element as high as the artboard when it is not.
- 2026-12-22: "See every component" opens Insert. Making a design of the kit is a button of its own that says so,
  and the checker does not judge the artboards it makes.
- 2026-12-22: Words on an artboard are written into the code while they are typed, 0.4 seconds after the last
  letter, and undo as one. While the canvas is away they stay on the page and are written once it is back, on
  boards too. The browser asks before such a page is closed.
- 2026-12-22: Undo Claude's last change (Alt+Z) takes back everything Claude changed directly for one request,
  suggestions included. Comments and the review state are records, so they stay. The steps last as long as the
  engine runs; version history has what is older.
- 2026-12-23: Two fingers on a touch screen move and scale the canvas, and what the first one had begun is given
  up. The browser's own zoom would scale the panels too.
- 2026-12-23: What is selected has one blue in both themes, not the accent, since artboards can be light or dark
  in either.
- 2026-12-23: Handing off is Alt+Shift+C, since Alt+Shift+B sends to the back in every canvas. Ctrl+/ shows the
  keys, Alt+M comments on the selection and Alt+Shift+A asks Claude, as in the other canvases.
- 2026-12-23: What the check says is written for code. The page puts it in the words of its own menus, and leaves
  the line out.
- 2026-12-23: A screen whose name says that it only presents, such as a landing page, is not asked for its empty,
  loading and error states.
- 2026-12-23: Where a component has a setting of its own for something, such as its size, the style for the same
  thing shows only when one is written.
- 2026-12-23: The view keeps all artboards in sight while Claude adds them, until the person moves it.
- 2026-12-23: A request that Claude has not begun after 45 seconds says so in its card, and what to do.
- 2026-12-22: What is only suggested on a board makes no room by moving anything. A new item goes in a gap of
  its section, or the section grows over nothing, and when it can't, the item goes clear of everything below
  it. The section grows with the suggestion, not as one of its own.
- 2026-12-22: Words on a board have five named sizes, and any other by the corner of words alone, by a key or
  from Claude. A note goes on fitting its words until it is given a size.
- 2026-12-22: A letter typed on one selected item writes in it, after the words that are there, so that nothing
  is lost. Enter still selects all of them. On several items and on none, a letter is a tool.
- 2026-12-22: What is pasted or added goes where the pointer is, and beside what it would cover. "Paste here"
  in the menu is exact, since the person chose the place.
- 2026-12-22: Arrows share a line only when they end at the same place. One that goes the other way takes a
  longer way round first.
- 2026-12-22: A copied element carries the code of its artboard, so a paste can bring along what it imports. One
  that takes something else from the code around it, such as a row of a loop, is not pasted where that is
  missing, and the page says what is missing.
- 2026-12-22: Words pasted from another program become one text without their formatting, since a design's looks
  come from its kit.
- 2026-12-22: Layer order is the order in the code. Something drawn goes under what stands in the flow with
  `zIndex: -1`, and what holds both is then `isolation: isolate`, so that it stays above the background.
- 2026-12-22: A press picks the outermost group or table row, a double click goes one further in, and Ctrl or
  Command with a press picks the element itself. A box that only lays out what it holds is not a group.
- 2026-12-22: Alt with the arrows moves the layer that has the keyboard: up and down among its neighbors, left out
  of what holds it, and right into what comes before it.
- 2026-12-22: Deleting on the home page asks nothing first, since it can be taken back: by Undo, or from the
  list of deleted ones at any later time. That list is never emptied by itself. It is on this computer only,
  because the plugin's folder is not in git.
- 2026-12-22: A copy of a design or board has what it shows, and not its comments, suggestions, explorations or
  review, which are about the first one.
- 2026-12-22: A card on the home page has our menu though it is a link, with opening in a new tab in it. Other
  links, fields and marked words keep the browser's own menu everywhere.
- 2026-12-23: Something small for a finger is on the list of what the check found and not counted beside the
  artboard's name, since the usual button of a kit is. Like missing states, it would mark every plain page.
- 2026-12-23: Whoever works on an artboard with an open suggestion works on it as it is now. It shows what is
  suggested again once nothing on it is selected.
- 2026-12-23: What is selected is dragged from anywhere on it, so a press on something inside it waits: it picks
  that when it ends without a drag. Something that cannot be dragged does not hold a press back.
- 2026-12-23: After a delete nothing is selected, not the artboard around it. What is pasted or added next still
  goes on that artboard, until something else is selected.
- 2026-12-23: Alt and a drag copies elements and artboards, as the key is when the drag ends. On a reference card
  Alt keeps its older meaning: the card moves and is not put on an artboard.
- 2026-12-23: An artboard that cannot be drawn says so in plain words. What the compiler said is behind "What is
  wrong", since only someone who reads the code can use it.
- 2026-12-23: A request to repair a damaged file is kept in memory and not in a file of the project. After a restart
  of Claude Code the page still says what is wrong, and the person can ask again.
- 2026-12-23: The page of all designs and boards has the command menu and the list of keys of the canvas, with its own
  commands. Those for one design or board are for the one that has the keyboard, so nothing is deleted by a key
  while none has it.
- 2026-12-23: Notes, shapes and sections have the same colours in light and dark, on the page, in exports and on
  covers, since people name notes by their colour. Only the board around them follows the theme, and the words
  that lie on it with nothing behind them. An arrow of no colour has one that is seen on both.
- 2026-12-23: Whether Alt is held when a drag ends decides if it copies or moves. The copies show on the way.
- 2026-12-23: Alt+L joins two items by keyboard: with two selected at once, and with one it asks for the other.
  Choosing Arrow in the command menu with one item selected does the same, since a drawn arrow needs a pointer.
- 2026-12-23: The arrow keys move an item on a board by 1 and with Shift by 10, and with Ctrl or Command they
  change its size by as much. Pictures, stickers and drawings keep their proportions.
- 2026-12-23: A note put down near the edge of a section goes wholly inside it and clear of its title. One that
  is dragged onto the title goes to just below it, unless Ctrl or Command is held.
- 2026-12-23: Wireframes made of a board are called after it with "wireframes" behind, so that two files in the
  list do not share a name.
- 2026-12-23: A color list shows each color once, by how it looks in the theme on show. Of several names it
  writes the one that is likely for the place: a text color for words, a surface for a fill, a line for an outline.
- 2026-12-23: Any color can be chosen, and the page says when it is not in the kit. One that is the same as a
  color of the kit is written by the kit's name. The color field is our own, since the browser's looks and works
  differently on each system.
- 2026-12-23: An outline is written as one `border`, so its color, thickness and line cannot drift apart.
- 2026-12-23: A replaced picture keeps its place and size, and the new one is cropped to fill them.
- 2026-12-23: An added picture is at most half as wide and half as tall as an artboard on which things lie freely,
  and goes beside what is there unless the person pointed to a place.
- 2026-12-23: Letters that a design's fonts do not have are drawn in exports as the page shows them. The renderer
  brings Greek, Cyrillic, arrows, signs and emoji, and takes other scripts from the fonts of the computer. The
  export dialog says openly which characters became boxes, because a person may send the file on without a look.
- 2026-12-23: A press on a toolbar or the dock gives the keyboard back to the canvas, so the next arrow key moves
  what is selected and does not press the button again. Whoever goes there with Tab stays there.
- 2026-12-23: Claude's edits to one artboard with different reasons stay one suggestion with several changes. Each is
  accepted or rejected by itself, and the preview shows them together. One that builds on another says so rather
  than take that one along.
- 2026-12-23: Words typed while the canvas is away stay on show and are written once it is back. They are not kept
  past closing the tab, which the browser asks about first.
- 2026-12-23: A text size or a space can be any number of pixels. One that the kit has is written by its name, in
  the component's own setting where there is one. Any other is a style over it, and the check points it out.
- 2026-12-23: Spaces are named by their pixels, with the kit's step after them, since a bare step says nothing.
- 2026-12-23: A padding chosen by hand is for all four sides, so it takes the place of the side paddings, apart
  from one that code works out.
- 2026-12-23: An arrow let go within 16 pixels of an item is attached to it, and the item lights up before. With
  Ctrl or Command held it ends where it is let go.
- 2026-12-23: The title of a section stays inside it, where Claude's layouts leave room for it, and shows over
  a picture or an empty shape on it, but never over words that lie there.
- 2026-12-23: The bar over a selection goes above or below it, wherever it covers nothing, but not so far that
  it seems to belong to something else.
- 2026-12-23: Colors, text sizes, shapes, line styles and templates are commands too. The command menu lists them
  once something is typed, since the whole list would be long.
- 2026-12-23: A template can be added to a board that has something on it. It goes beside that.
- 2026-12-23: The top bar folds by what fits and not by the width of the window, since titles differ in length. It
  folds until 240 pixels of the title show, and cuts a longer title rather than take more buttons away. In the
  narrowest windows, under the 720 pixels that the standard asks for, Export goes into the menu last.
- 2026-12-23: "Claude has seen this." is said once a tool has given the request to Claude, and not when Claude is only
  woken for it. That Claude is not listening is said after five seconds, since a new comment takes a moment to
  arrive in the engine.
- 2026-12-23: Accept and Reject are words on the card of a suggestion where it has 300 pixels for them.
- 2026-12-23: The first list of a right-click menu has at most twelve choices. What is used least is under More,
  and what goes together has a name of its own, such as Order, Text or Prototype.
- 2026-12-23: Several things that are selected keep their proportions to each other when they get another size.
  What lies in the flow only changes its size, since the flow says where it goes.
- 2026-12-23: Undo Claude's last change is dimmed while Claude has changed nothing that can be taken back, and
  works when the page cannot tell.
- 2026-12-23: Pages, pictures and videos of an artboard are named after it as people call it, not by its id.
  Those with the same name have the id too, so that no file takes the place of another.
- 2026-12-23: Alt+Z takes back what the person accepted last when that is newer than what Claude changed at once.
  What was only suggested goes before what was made for the same request. A note says what went, with Redo.
- 2026-12-23: While the main file of an open design or board cannot be read, the page says "Not saved" and why.
  Claude can repair the file, or the person saves what is open over it. The damaged file is kept in
  `.design-canvas/removed/damaged/`. A file that a newer version wrote is never saved over.
- 2026-12-23: The colors to choose from show what the selected things are drawn in: the strong shade for a line,
  the fill for a note. For lines and loose words, `white` in the file is called Automatic, and says whether that
  is black, white or gray where it is. An arrow of no color is black on the light board.
- 2026-12-23: The dots beside an item move along its side to be clear of an arrow that is there.
- 2026-12-23: The pictures of the home page are kept in the plugin's folder, the last one of each design and
  board. It shows at once, also in the next session, while a newer one is drawn. One is drawn again after any
  change, and after four hours, since a design can show the date or a component of the app that has changed.
- 2026-12-23: After a comment is posted, the keyboard is in its reply field, so a second thought can be typed at
  once. With nothing typed there, one Escape closes the card.
- 2026-12-23: A home page with nothing to list stands in the middle of the window, as in the shared design system,
  with a drawing of a design and a board and two examples of what to say to Claude.
- 2026-12-23: What looks like one thing is picked as one too: a card, button or other component of the kit that
  holds something, a box that lies freely, and a box with a fill, an outline or a shadow. A box over 60 percent of
  its artboard is the page and not a thing on it, unless it is a card. Parts such as a card's header are not things
  of their own.
- 2026-12-23: Enter makes a new line in words on an artboard, also in one-line parts such as a button. Escape, a
  press outside, and Ctrl or Command with Enter end typing.
- 2026-12-23: The command menu starts with what suits the selection, under Selection. Those commands are left out of
  the groups below, so that each is there once.
- 2026-12-23: An exported file is named after the title of the design or board, in small letters with hyphens
  as before, and letters of every script stay. A title with no letters gives way to the folder's name.
- 2026-12-23: Open suggestions stay out of exports, and the dialog counts those about what is chosen before the
  person exports. A suggestion with several changes counts once, as on the canvas.
- 2026-12-23: A picture says that something may look different only when it is on the artboard, and by its words.
  The CSS behind that goes to Claude alone, with `look`.
- 2026-12-23: Ctrl+Z is always about the person's own last step, also right after Alt+Z. Ctrl+Shift+Z makes again
  what either of them took back last. A step whose words Claude or somebody else has changed since is left alone,
  the page says so, and it can be undone once their change is gone.
- 2026-12-23: Alt+Z leaves an artboard that Claude made when the person has written in it since. One they only
  moved or renamed goes.
- 2026-12-23: A suggestion for something the person changed too leaves that part out and says so, with a button to
  ask Claude again. The rest can be accepted.
- 2026-12-23: The kit panel has the place of the properties until it is closed or the page is loaded again, as
  the version history does. It was kept for every design, and took the properties away in all of them.
- 2026-12-23: A `.zip` of several exported files has `pages`, `pictures` or `videos` in its name. The design files
  keep the plain title.
- 2026-12-23: What is inserted or pasted without a place goes to the middle of the artboard, or straight below what
  stands there. It is moved there once it is drawn, since its size is not known before, in the same step to undo.
- 2026-12-23: A style of `inherit` is shown as what it comes to, and is not called off the kit. A group in the flow
  has some, so that it goes on with the layout around it.
- 2026-12-23: Beside the name of an artboard that cannot be drawn there is always a sign, and the words only where
  they fit whole. From afar the artboard says it itself.
- 2026-12-23: Words on a board read from the side that their first letter says, all of them at once, and so does the
  title of a section. Names and dates under a note stand on the same side.
- 2026-12-23: A curved arrow between two sides that face each other goes to the left of its way. A straight line would be
  no curve, and one back would lie on it.
- 2026-12-23: The toolbar of a selection keeps off comments, suggestions and the titles of sections. Where all is taken
  on a board, it goes where it covers least.
- 2026-12-23: The search of the home page reads the words that a design shows from its code: texts, strings that are
  kept in the code such as a list of names, and the props that hold words. A prop with one word that chooses a look
  does not count, so that searching for "secondary" does not find every button.
- 2026-12-23: Escape in a new comment or a reply closes the card and keeps the words, for the next new comment or in
  the thread. Cancel drops them. This takes the place of the first Escape emptying the field.
- 2026-12-23: Without an artboard that is picked, the menu of a version offers to bring back those it touched, four
  by name and the rest by comparing.
- 2026-12-23: `Saved` means that the words are in the files, not only that the engine has them. The page asks the engine
  to write about every 0.7 seconds while something is not, so somebody who types without a pause sees `Saving`.
- 2026-12-23: What the page changed is made again after the engine stopped, also when it had confirmed the change but
  not written it. The page says that something is lost only when the engine never had it and somebody else changed the
  same thing.
- 2026-12-23: Ctrl+Enter on a board goes on to the next empty note of the section, or right beside, before it adds one. It
  does not go back to empty ones before the note. From a shape it goes to an empty one that its arrow leads to.
- 2026-12-23: Finding on a board looks through words, descriptions of pictures and names of owners, in the order that Tab
  goes. The match is selected, and the view moves only as far as it takes, or closer where words are too small to read.
- 2026-12-23: Wireframes of a board leave out notes and texts that nobody wrote in, unless an arrow leads on from them. A blank
  shape stays, as a sketch of something. The choice promises links only where arrows join items.
- 2026-12-23: The label of a link lies on its line where no artboard, name or other label is, and is an icon where its
  words have no room. The words show once somebody is at it.
- 2026-12-23: Suggestions that a person made, such as an artboard brought back, are marked in the color of what is
  selected and with a pencil, since clay is only Claude's.
- 2026-12-23: A board has versions as a design does, from its git commits, each with a picture and how many items came,
  changed and went. Bringing one back changes the whole board at once, in a step that Undo takes back, since a
  suggestion for each item would be too many to answer. Its comments stay as they are.
- 2026-12-23: Ctrl+F in a design finds the words that show on the artboards, also those that a loop or a component
  writes, and those in the names of artboards and on sticky notes. What is cut off or hidden is left out. Each
  element counts once, however often it has the words. An artboard that shows a suggestion is searched as
  suggested, and going to words there keeps it on show. The view goes closer only where the words would be too
  small to read.
- 2026-12-23: Enter in the title field of the home page makes what was asked for last, a design or a board, and that
  button is the filled one.
- 2026-12-23: The buttons that ask Claude to repair something are plain ones, so that their icon can have Claude's
  color, which cannot be read on a filled button.
- 2026-12-23: Whatever has no button of the design system around it says more with `data-hint`, and one tooltip for
  the page shows it (`Hint.tsx`). `title` is refused by the linter, except on a frame, whose name it is.
- 2026-12-23: A pin that would cover the name of an artboard goes to the nearest place that does not. A toolbar
  stays beside a panel that lies over the canvas, or as far beside it as the window lets it.
- 2026-12-23: Of several texts in an element, the one under the pointer is typed over, and the first with the
  keyboard. Words that are a setting lead to its field, and those that code works out offer to ask Claude.
- 2026-12-23: Something inserted without a place goes at the end of the screen's main part, past its bars and never
  into a card, a grid or a row, and the artboard is picked with it.
- 2026-12-23: In a flow, what no arrow joins is laid out in rows: a section of notes stays a grid, and the notes beside a
  flow in a section are together. Whole sections go below the flow, or beside one that is taller than wide, as many in
  a row as make all of it most like a screen.
- 2026-12-23: Space and then a letter on a selected item puts a space between its words and what is typed. Space held
  down still moves the board, and a space alone writes nothing.
- 2026-12-23: A note has a thin edge in the darker shade of its color, half see-through, so that notes of one color that
  overlap can be told apart. From afar the page leaves it out, with the shadow.
- 2026-12-23: The name of an artboard close under another is as small as the room between them, and makes way only
  where it would be less than 12 pixels high and the canvas is zoomed out.
- 2026-12-23: A drag from an empty spot of an artboard selects the things it touches: a card or a group as one, and
  never what only lays them out. The main area of a screen counts as empty until it is selected. From beside an
  artboard it does the same, unless it goes around all of it or reaches a second one, which selects artboards.
- 2026-12-23: An icon is only chosen from the grid of the kit's icons, never typed, so a wrong name cannot be made by
  hand. One that is in the file already shows as "Not in this kit" at the field. The everyday words are the page's
  own (`iconWords.ts`), by the names that common icon sets share. Any other icon is found by its name.
- 2026-12-23: Lists, numbers and dates are changed by hand where they are written in the artboard's own file, in a
  constant or in the props. What a function, a filter or a file of data gives is left to Claude. A number stays one: other
  words in its place are not taken, and the page says so.
- 2026-12-23: Taking a series out of a chart leaves its numbers in the rows, since other parts of the design can use
  them. A chart takes up to six series, as many as the kit has colors for. The last row of a list stays.
- 2026-12-23: A day chosen in a month that the calendar does not show turns the calendar to that month, in the same
  step to undo.
- 2026-12-23: The engine that CI tries on Windows is less optimized than the one that ships. One build then serves
  the program and its tests, which saves about ten minutes on each run. A release has to try the shipped one.
- 2026-12-23: On a board the toolbar goes to the nearest free place around the selection, also beside it. With none
  free it covers something that is not selected. Zooming to a selection leaves room above it for the toolbar, and for
  the name of an artboard.
- 2026-12-23: A double-click, Enter, the bar and the menu lead to the field for whatever a component is drawn from: its
  list, its date, or the one text or number that it makes its words of. Words under the pointer that have a field of
  their own come first. The notice about words from elsewhere is only for what no field changes.
- 2026-12-23: The next note goes on with the columns and the space of the notes that are there. When its section has to
  grow and something lies below, everything below in the same place moves down as far as the section grows, as it does
  when Claude arranges a board, and the sections around it grow too. All of it is one step to undo with the note.
- 2026-12-23: The title of a section is never under 12 pixels on the screen. From far away it grows up over the edge of
  the section, on a tab of its color, and is cut to the width of the section. Exports keep the usual size.
- 2026-12-28: "All files" leads to the shared page of every kind of file, also from a link to something that is not
  there and from a file that cannot be opened. Our own page of designs and boards stays for an engine from
  before it, and for what was deleted there earlier, at the address `/?list`.
- 2026-12-28: With no room for the words "All files", the grid icon is there in their place, and never beside them.
- 2026-12-28: The command menu is the shared one. What suits the selection comes as its first group of commands, below
  the files opened last.
- 2026-12-28: The name a person gives a layer is a `data-name` in the code, so it stays with the element when it
  moves or is copied. The layer goes by it before its words, and an empty name takes it back.
- 2026-12-28: A new comment that is closed before it is sent stays at its pin, one for each place, until it is sent or
  canceled. It is on this page only, so leaving asks first.
- 2026-12-28: Groups on a board are one deep: grouping two groups makes one. A press picks the group, a double-click one
  thing in it. Aligning a group with other things moves it as one.
- 2026-12-28: What is locked on a board is out of the way of the pointer: a drag over it selects what lies on it. Claude's
  changes to it are put back. A section takes along what is in it, locked or not.
- 2026-12-28: Several things on a board keep their proportions when they are resized together, words included, so nothing in
  them has to be laid out again. Only the corners do it.
- 2026-12-28: A deck cannot be exported where deck-canvas is not running, since nothing here would open it. A doc can, since
  it is Markdown.
- 2026-12-28: The picture of a phone or a tablet on All files is the whole artboard, and that of a long page its top.
- 2026-12-28: A suggestion's card goes beside or over what it changes when it would cover it, and stays under the artboard
  otherwise.
- 2026-12-28: What is small to press has a quiet mark beside the artboard's name, with no count on it. Missing
  states still have none.
- 2026-12-28: Comments and replies that are not sent stay in the browser. Their tab has them after a reload, and
  once it is closed the next tab that opens the same canvas has them. Two open tabs never have the same ones, since
  they could be sent twice. A rewording that is not saved is not kept.
- 2026-12-28: Undo while words are typed on a board is the browser's own, as in any field. After that it is the
  board's.
- 2026-12-28: Cells and lists that are pasted on a board become a note each, up to 200. Longer lines, or parts with
  an empty line between, are read together, so they stay one note.
- 2026-12-28: A web address on a board opens with Ctrl (Command on a Mac) and a press, or from More in the menu. A
  press alone picks the item, as anywhere else on the board.
- 2026-12-28: A new text on an artboard goes away when nothing is written in it, as an empty note does.
- 2026-12-28: What somebody is writing in on the canvas is theirs until they are done. When it is removed
  meanwhile it comes back with their words, and when others write in it both keep their words. Where both changed the
  same word theirs win. A note says so and has Undo. In a design the words go in a text where the element was.
- 2026-12-28: Comments from a copy come in while a suggestion is open on their artboard or its code has an
  error. They are at their place then, and bringing the same file in again puts them on their elements.
- 2026-12-28: Columns pasted into the data of a chart become series, up to six.
- 2026-12-28: While the canvas has stopped, a key for a command says why nothing happens, the bar over a
  selection is gone, and the tools that make something are faint.
- 2026-12-28: One word in a design with another look is a `span` with a style, and is what is selected then. The bar
  over marked words has bold, italic and underline. Lists are left out: in a design a list is a stack of rows from
  the kit, and on a board it is a note for each line.
- 2026-12-28: On a board some words can be bold, and not italic or underlined. A note is short, and a line under words
  says that they are a link. While its words are written, the field shows all of them in one weight.
- 2026-12-28: What is inserted or pasted without a place goes below the last thing on the artboard, and first at its
  top, not in its middle: people build from the top down. Once the bottom is full it goes to the nearest place with
  room.
- 2026-12-28: Free words without a width get `max-content` when they are moved to where they would break, or grouped, or the width they have
  when they already ran over several lines. Without it the browser breaks them near the edge.
- 2026-12-28: A look that is set for a whole text counts for all of its words, also for one that was bold by itself.
- 2026-12-28: The keyboard goes through a board section by section, and hears which section each thing is in. Things
  without words also say their number, or several would have the same name.
- 2026-12-28: The outline of a group in a design is around what it holds, not the box its style gives it. Its fields and its
  corners change what is in it, as they do on a board.
- 2026-12-28: Only the suggestion the person is at has a card that may cover other work. The others have a mark where theirs
  would, which leads to the card.
- 2026-12-28: Words from a set of sample data are changed in the set that shows, and the other sets keep theirs.
- 2026-12-28: Undoing a copy, a paste or an insert picks what was picked before it.
- 2026-12-28: What is dropped on a board lies on top of what it was dropped on, unless something smaller lies on it. Moving
  with the keys leaves the order as it is.
- 2026-12-28: "Accept all" on a suggestion of which some changes no longer fit accepts the others as one step, and leaves
  those open.
- 2026-12-28: Undo of a delete picks what came back, unless something else is picked by then.
- 2026-12-28: While a comment is open, the toolbar of the selection is away. The card of a suggestion shows by itself only
  while half of its artboard is in view, and says the artboard's name when the person is at it and it is not.
- 2026-12-28: Undo of a copy or a state of an artboard picks what it was made of. When a panel comes to be about something
  else, the canvas gets the keyboard.
- 2026-12-28: A sticky note in a design is copied, cut and pasted with the clipboard that carries artboards. It has no color
  of its own: a colored note belongs on a board.
- 2026-12-28: Taking back a move or making it again keeps what was picked. Where that is gone nothing is picked, never the
  whole artboard, since the next key would be for it.
- 2026-12-28: A heading keeps its line breaks on a PowerPoint slide (`HEADING` in `pptx.rs`), so that another font does not
  push it onto what is below. Longer words still wrap there.
- 2026-12-28: A double click on words puts the caret where it was pressed. Enter still picks all of them.
- 2026-12-28: An artboard with a suggestion still shows what is there now while the person works on it, and the card says so.
- 2026-12-28: Something dragged goes into the smallest box under the pointer that has room for it, never into another of
  its own kind (`landing.ts`), since a card is dragged past other cards far more often than into one.
- 2026-12-28: The review state is beside the title, since it says something about the file, and the command menu is in the
  View menu and on `Ctrl+K`. That leaves eight controls on the right of the top bar.
- 2026-12-28: Tab ends typing on an artboard and keeps the element selected. The artboard's own fields are for playing it.
- 2026-12-28: One thing by itself goes into a card whatever its width, and a button or the like into any row that is high
  enough (`fits` in `landing.ts`). Words by themselves never go into a row, so that a heading can be dragged past buttons.
- 2026-12-28: Something dropped between the parts of a card goes on in one of them when the card itself has no padding at
  its sides (`isInner` in `insert.ts`), before all in its content.
- 2026-12-28: What lies freely goes into a card or a filled box that it is dropped on and was not over before. Dropped
  beside every artboard, something in the flow stays where it was.
- 2026-12-28: What is dragged follows the pointer from where it was at the press, also when Claude moves it meanwhile. The
  person's place counts in the end.
- 2026-12-28: Escape after one click selects nothing, not the artboard, since the next key would be for all of it. It goes
  out a step only where somebody went in.
- 2026-12-28: A line of words is one text, also with bold words or links in it, and is written with `setWords`. In a
  design, Ctrl+B with nothing marked is for what is typed next, as in a word processor. On a board it is for all of
  the item, since a note has one text and is often bold as a whole.
- 2026-12-28: On a board the bold words are drawn over the field while somebody writes, with letters as wide as the
  others, since a plain field has one weight and the caret has to be where the letters are.
- 2026-12-28: A press between several selected things holds them all. Without a drag it lets them go.
- 2026-12-28: What Claude adds to a section goes in the first free place there, with the margins and gaps that the
  section has already, and not on an arrow. Notes that a person placed never move for it.
- 2026-12-28: A letter typed on a selected arrow writes its label, as on any other item, also right after it was
  drawn: whoever draws an arrow often says next what it is for.
- 2026-12-28: Copies of several free things go on top of all of them together, as pasting puts them.
- 2026-12-29: A new row of a list begins empty: a copy of the row beside it with its words taken out and its numbers at 0.
  What only the code reads, such as the color of a status, stays as it was.
- 2026-12-29: Something that goes on below the edge of its artboard is told quietly, with no count, since a screen that
  scrolls is often drawn so on purpose. What is placed freely does not count, as it can run off the edge by design.
- 2026-12-29: Undo joins two people's changes of one text by whole words. It leaves a step undone only when both changed
  the same words, or when it is a value or code.
- 2026-12-29: What a control starts with and what it is held at are one setting in the properties. The second is shown,
  as a fixed value, only where the file has it.
- 2026-12-29: Delete on a cell of a table empties it, and Duplicate copies its whole column, so a table never gets a row
  with fewer or more cells than the others. Rows and columns go from the Table menu.
- 2026-12-29: Bold, italic and underlined buttons are partly on when only some of the words look that way. A press then
  gives it to all of them.
- 2026-12-29: A shape on a board gets wider so that no word in it breaks, to both sides, so that it stays in line. A very
  long word, such as a web address, still breaks. A sticky note keeps its size and makes its words smaller.
- 2026-12-29: Of the looks of pasted words, bold, italic, underlined and links stay. Colors, fonts and sizes do not, since
  those come from the kit.
- 2026-12-29: While something is not in a version yet and the version history is open, the list is read again every few
  seconds. A commit is made outside the canvas, which nothing tells the page.
- 2026-12-29: Days are typed as people write them, with a month to pick from, in place of the browser's own field. A
  date with slashes is read with the month first, unless the first number is no month. One with points has the day
  first.
- 2026-12-29: A new row or column of a table opens its first cell for typing, and Tab goes on to the next. Undo in one
  where nothing was typed takes the row back.
- 2026-12-29: Words in a group of a design keep their size when it gets larger or smaller, since their sizes come from the
  kit. On a board they go along.
- 2026-12-29: A sticker on a note goes along when the note moves.
- 2026-12-29: The browser asks before a page closes on a comment that is not sent only where it could not be kept.
- 2026-12-29: After a restart of the canvas, Undo says once that what came before cannot be undone.
- 2026-12-29: Stickers are shapes of the plugin's own, one file for the page and the exports, and not the emoji of the
  computer, so that a board looks the same everywhere.
- 2026-12-29: Notes that Claude adds to a section with items in it go on its rows, and take the edge and the gaps that are
  there.
- 2026-12-29: With nothing picked, presenting begins where the exported prototype does. The arrow keys and Page Up and
  Page Down go through the artboards in their order, whether or not a link leads there, but not through the states.
- 2026-12-29: The slides of a PowerPoint file have the size of the largest artboard, since all have to have one size and a
  wide screen on a slide made for a phone cannot be read.
- 2026-12-29: A comment on one of the things that a loop draws says which one it is, by its number, its words and those of
  its row. The words are those of when it was written, and nothing looks for them again.
- 2026-12-29: The checks in Rust, in the browser and on Windows run when a pull request gets the label `ready to merge`, not at
  each push, since they are nearly all of what CI costs and the same tests run on one's own machine before. What
  passed is remembered by a hash of the files that a job reads (`plan` in `.github/workflows/ci.yml`), so a second run
  does only what failed or changed. A push to main that has the same files as its pull request runs none.
- 2026-12-29: A comment on a row that a loop draws is on the row whose words have more than half in common with those it had,
  wherever that is now. With none, it is the one in the same place while there are as many rows as before. Otherwise the
  thread says that what it was on is gone.
- 2026-12-29: In a window as low as one at 400%, zooming to something large shows its beginning at half its size or more, not
  all of it too small to read, and the tools make way for the bar of what is selected. They are still in Insert, in
  the command menu and on their keys.
- 2026-12-29: The next suggestion on a board is the next one as the board is read: along a row, and then the row below.
- 2026-12-29: Undo never leaves an empty window. When a template is taken back the board goes to where the person was
  before it, and when nothing at all is left in view, in a design or on a board, everything is shown.
- 2026-12-29: A comment's pin never lies on another artboard than its own. Zoomed out that puts it over the edge of its own.
- 2026-12-29: A state that is added is still a copy of its screen, and a message says so and offers to ask Claude. Sample
  data is not chosen for it, since what the page shows is not kept in the design.
- 2026-12-29: Undo and redo work in a field of the panels and in the table of a chart as long as nothing is being typed there.
  While something is, they are the browser's and take back the typing. A field that belongs to a value it began with,
  such as another color, closes with them.
- 2026-12-29: In a low window, as at 200%, the next suggestion shows what it changes and not all of its artboard. In one as low
  as at 400% its card stands alone at the bottom: the tools, the bar of the selection and the review bar make way.
- 2026-12-29: When the table of a chart would lie over the chart, the view moves the chart beside it, smaller where it has
  to be, and stays there.
- 2026-12-29: What is inserted with the content, body or footer of a card selected goes into it, at the end. What is pasted
  goes after it, since that is mostly a copy of it.
- 2026-12-29: What is selected in a layout moves together, in the order that it has in the code. The one under the
  pointer says where it can land, and all of it has to have room there. What a loop makes or what is written in another
  component stays, on its own artboard.
- 2026-12-29: A row of artboards that nobody placed ends after five desktop screens or ten phones, and the next one starts
  below everything. Zoom to fit goes below 5% when all of a design needs it. Zooming by hand does not.
- 2026-12-29: In a window as low as at 400% zoom only one card shows, that of the only suggestion or of the one a person
  is at. The tools come back once something on an artboard is selected.
- 2026-12-29: Words that a shape or a note has no room for end with "…", on the page and in exports. Diamonds and triangles
  are laid out with the real widths of letters, so that this happens only when a person makes one smaller.
- 2026-12-29: A picture that is placed freely can be wider than its artboard or its group: a wider one gets `maxWidth: none`,
  since kits keep pictures within what holds them. In the flow they stay within it.
- 2026-12-29: The bar to find words with, the words it shows and the cards of suggestions are never under a toolbar. With no
  room beside them the toolbar stays away, and its actions are in the menus.
- 2026-12-29: The search of all files leaves out names of icons and labels that are only read aloud, since nobody sees them.
- 2026-12-29: The pin of a comment is where the press was on what is wider than 240 or higher than 120, and goes along with it.
  On what is smaller it stays at the top right corner, where it covers nothing. This changes the line of 2026-12-22.
- 2026-12-29: On a board, what a press would select has a thin outline under the pointer, and all of a group has it. An arrow
  has a glow in the color of the selection and keeps its own color. Locked things have none.
- 2026-12-29: The name of an artboard ends at the edge of the window, so showing all artboards has them in the middle.
- 2026-12-29: Ids that a comment or a link writes into the code are no change in the history. A new link from an artboard is.
- 2026-12-29: Cells that are pasted into the name of a series fill the table, from its first column when they name the rows.
- 2026-12-29: An export draws the sample data that the canvas shows, which the page sends along as `samples`, and Claude can name
  it too. A tab keeps which set shows through a reload. It is still in no file. Slides that follow the design have the first set.
- 2026-12-29: The mark of the check counts what does not follow the kit. Its name, its tooltip and its list also count what is
  good to know, in the same words. Each line names its element, and shows it while the pointer or the keyboard is on the line.
- 2026-12-29: A value the kit cannot have stays in its field, with the reason below it, until it is put right or Escape is pressed.
- 2026-12-29: While something is dragged on a board its arrows keep off the others, so that they do not jump on the drop.
- 2026-12-29: The menu key opens what a right click opens on whatever has the keyboard, a button of the bars included. Links and
  text fields keep the browser's menu, which a page cannot open itself.
- 2026-12-29: What is copied from an artboard with tweaks has their values written out where it is pasted, unless that is the
  same artboard, where it follows them too.
- 2026-12-29: A fill that code works out, such as a tint or a gradient, has the swatch that the artboard draws. The page has
  other values for the same names.
- 2026-12-29: A line height shows and is typed as a share of the size of the words, from 0.5 to 5. A color of the kit is
  suggested by its tint before its lightness, so that a gray gets a gray, and for a background the grays of the kit count too.
- 2026-12-29: A state stands 120 pixels below its screen, so that the label of a link between them has room. A new row does too.
- 2026-12-29: A screen of another size plays in the middle of where the first one is, and hides the names that it covers.
- 2026-12-29: An artboard that is wider than it is high counts as a tablet only at the size of a known one. Others are windows.
- 2026-12-29: A color of the kit is mixed in the same panel as any other color, and not in the browser's own picker.
- 2026-12-29: A line and a stroke have the color of the words where they are drawn, so nothing about it is in their code.
- 2026-12-29: In exported slides an element is called what people call it. A picture says its `alt`, `aria-label`, `title` or
  `label`. One without any is said to be what it is, such as a chart, or else is marked as decoration, which a screen reader
  passes over.
- 2026-12-29: Our own page of designs and boards is no longer in the command menu, so there is one page of files. It leads
  to "All files" where there is such a page.
- 2026-12-29: **Fit height to content** moves what is below the artboard down as far as it needs, in the same step to undo.
- 2026-12-29: While words are typed below the edge of an artboard it shows them, with a dashed line where it ends. The
  artboard keeps its height until **Fit height to content**.
- 2026-12-29: Comparing begins with what differs, for a saved direction as for a version. The rest is one line.
- 2026-12-29: A saved direction can be renamed and deleted. A deleted one is kept as a deleted design is.
- 2026-12-29: The title of an exported slide is the heading of the first level, or else the largest words, and a number only
  where there are no words.
- 2026-12-29: A decision in a flow is a question with a button for each answer, on the wireframe of the screen before
  it. It is no screen of its own.
- 2026-12-29: What is copied in a design is a picture on a board, drawn as it was then. Loose words are still a note.
- 2026-12-29: A component that finds no room on its artboard goes below everything, and the artboard gets higher in
  the same step. It lies over
  something else only when that is as high as the artboard is.
- 2026-12-29: Words typed on an artboard get `dir` from their first letter, as on a board. One that a person chose
  against the words stays.
- 2026-12-29: Where git's name for a person is empty or Claude's own, what they write is signed "Someone", and the page
  says "You" to them. So nothing that a person decided reads as Claude's. Two people without a name in git cannot be
  told apart, so each sees the other's comments as "You". The page does not make up an identity for them: git's name
  is the one that a project's files already have.
- 2026-12-30: A copy of an artboard, or of an element, gets the links that lead out of it. Among artboards that are
  copied together, the copies lead to each other, as the best design editors have it.
- 2026-12-30: Words from a list that begin in Hebrew or Arabic give their element `dir="auto"` when they are typed, so
  that each row goes the way its own words do.
- 2026-12-30: A comment on several artboards names all of them in `artboards` and the first also in `artboard`, so an
  older version still shows it there.
- 2026-12-29: `/design-canvas:new` draws a flow in full at once, with its links and the states of its main screen, and
  wireframes only when somebody asks for them. The empty artboards come first, so the flow can still be stopped early.
- 2026-12-29: The brief on an empty canvas goes the way of a request from the page of all files (`/api/home/ask`), so
  Claude hears of it alike and one card says how it stands. Files go along as copies that git leaves out. Claude puts
  the ones it draws from on the canvas itself.
- 2026-12-29: The field of a brief does not take the keyboard by itself, so that the keys of the tools work at once.
- 2026-12-29: Files that are dropped on an empty design count as nothing drawn yet: the brief stays, below them.
- 2026-12-29: A template can be put on a board that is there and has nothing on it, since a person can make the board
  before they ask for a retro.
- 2026-12-29: A note that Claude adds to a section gets the color that all notes there have, unless it says another.
- 2026-12-30: What people read calls Claude "AI": on the page, in the files' names of authors, in exports, and in the
  description of the plugin. "Ask Claude" is "Ask AI", and `@ai` in a comment asks it. "Claude Code" stays where the
  app is meant. The files keep `claude` as the kind of an author and in `toClaude` and `by`, and so do the names in the
  code, so no file changes and older ones read the same: a name of "Claude" in them shows as AI, and `@claude` still asks.
  The command menu finds the commands by the old name too. Parts that come from canvas-design, the color, and the two
  headings of the README that all canvases share change there.
- 2026-12-30: The lines of a board's arrows go by the board alone, so they are the same after a reload, in the pictures
  and on the page of all files. Each keeps off those found before it, in one order that the page and the engine share: the
  answers of a decision first, then the arrows between things that are nearest to each other.
- 2026-12-30: A prototype begins on the first artboard with links that is linked to by none but those that it leads to
  itself, so a link back to the first screen does not rule it out. The dialog lets the person choose another, and names the
  artboards that cannot be reached from there.
- 2026-12-30: The starter kit's second chart color is a gold and its fifth an olive green, and its scale of two directions
  goes from gold to blue. The orange they replace looked like the clay that means AI. Beside the blue of the first series
  gold is also easier to tell apart for people who are color-blind.
- 2026-12-30: What is pasted or inserted while the main area of a screen is picked, or its sidebar, goes into the main
  area after the last thing there. Beside it, it would be one more column of the screen.
- 2026-12-30: A component written in an artboard and used in it is picked as one, around the elements that it draws. The
  frame finds it in what React drew, and tells its box beside theirs. What lies around an element otherwise, such as a hint, stays
  out of the way, as before.
- 2026-12-30: A style is not written on a component whose code leaves it out, and the notice offers to ask AI. The
  frame reads that from the component itself. When its code does not tell, the style is written as before.
- 2026-12-30: Deleting a saved direction is a step to undo among the others, though its files are beside the design.
- 2026-12-30: Making a layer larger than a limit written on it, such as `maxWidth`, lifts that limit in the same step,
  since the size that was asked for would not show otherwise.
- 2026-12-30: The title of a section keeps the size of its letters and is cut short where there is no room. A shape that
  ends a full row gets the next one right below it, so the arrow between them stays short.
- 2026-12-30: No scrollbar is drawn along the edge of an artboard, on the canvas or while it plays. What goes over the
  side is cut off, and a screen longer than its artboard still scrolls. Lists inside a screen keep their own.
- 2026-12-30: PowerPoint cuts nothing off at the edge of a smaller artboard. Where something goes over it, a box in the
  color of the slide lies on top beside the artboard.
- 2026-12-30: Asking the AI for something twice shows the question that waits already, with where it stands, and makes no
  second one. That goes for missing states, a hand-off and a repair.
- 2026-12-30: A diamond, triangle or ellipse whose words need more room gets wider as well as higher, so it keeps its form.
- 2026-12-30: What people read says "saved direction". In the files and the tools it stays `exploration`.
- 2026-12-30: What is placed freely counts as below the edge of an artboard when it is past the edge altogether, and words
  when most of them are. A picture that runs off a poster still does not, nor does a sheet that slides in from there.
- 2026-12-30: An arrow back to a decision takes a corner that no answer leaves by, also where that is a longer way, and
  does not go through the words on another arrow.
- 2026-12-30: The pen lets go of what was selected, and does not select its strokes, so the next one can begin on them.
- 2026-12-30: Pasted numbers can have a percent sign, a decimal comma or a dash where there is none. A comma before three
  digits stands between thousands, unless another number in the same paste has one before its fraction.
- 2026-12-30: A shape grows around its middle as it is written in, and an arrow between two that are nearly in line is
  drawn straight.
- 2026-12-30: A decision that was recorded in words can be undone, edited and deleted, by who recorded it, and one of the
  AI's can be deleted by anyone. The entries of the review state stay, as they say what was approved when.
- 2026-12-30: A change to the kit is a step of the page's own undo as well, in its turn. Before, Ctrl+Z on the canvas
  passed it over and took back the change before it. The buttons in the panel take back changes to the kit only.
- 2026-12-30: What is inserted, pasted or duplicated in the layout of an artboard makes it higher when it does not fit
  any more, in the same step of the undo, and the page says so. It then shows what it cut off before as well, since what
  was added can be among that. What lies freely can stand over the edge on purpose, so it makes nothing higher.
- 2026-12-30: Comments that come back and cannot be attached yet name their artboards, and say whether a suggestion or
  an error is in the way, since what the person has to do differs.
- 2026-12-30: Deleting one comment of a thread asks first, as deleting the thread does, since no undo brings it back.
- 2026-12-30: What is pasted or duplicated comes into view, as what is inserted does.
- 2026-12-30: `THIRD-PARTY-NOTICES.txt` at the root has every license of what others made, for the plugin and for the
  source alike. `scripts/plugin.mjs` writes it, and CI fails when it is out of date.
- 2026-12-30: On a board, what a person puts down by hand counts what is only suggested as there: the next note, a paste
  and a new or copied artboard keep off it, and a section gets the room that it shows for it. A suggestion goes along
  when its section is moved.
- 2026-12-30: A press on an item that other words are suggested for picks the item and shows the card. Moving the item
  keeps the suggested words on show, and changing it in another way shows it as it is.
- 2026-12-30: In a window at 400% zoom a board opens on its first section or item at a size to read, and the review bar
  has only the way to the suggestions, whose cards have the buttons.
- 2026-12-30: words in a note go down to 8 pixels before the note grows, and what is under it then moves down. The size of the note is what people chose, and a note that grows would cover the next one. One long text that is pasted makes a larger note instead, since nobody chose its size yet.
- 2026-12-30: on a selected item every character begins to write, but `[`, `]` and `?`, and Shift with 1 or 2, which are shown as keys of commands.
- 2026-12-30: what is pasted or inserted goes into the flow of an artboard, and is placed freely only when it would come to lie on what somebody placed freely. Moving that would undo their choice.
- 2026-12-30: "Bring back", in the versions and in saved directions, brings an artboard back with its links, its tweaks, its states and its place. What cannot come back, such as a link to an artboard that is gone, is said on the button. An artboard that came back without them looked whole and was not.
- 2026-12-30: a copy of a copy is called "Inbox copy 2", so that no two artboards have one name in the menus.
- 2026-12-30: the command menu puts what has the typed words in its name first, artboards and sections too, then files, then what is found by other words.
- 2026-12-30: the check marks labels with spaced letters and animations without an end. Both are only the starter kit's rules, so a kit of one's own can leave them out.
- 2026-12-30: the top bar is the shared one of all canvases (`CanvasBar`). The state of a design is chosen in the menu beside Review, where every canvas has it, and the list of decisions opens from there. A board has the same bar, without states, and with its kinds of items under Insert.
- 2026-12-30: suggestions have the keys that every canvas has. The older ones (`]`, `[`, `Ctrl+Enter`, `Ctrl+Backspace`) go on working where they did.
- 2026-12-30: a prototype and a presentation never begin on a state or a variant while there is a screen, and a state that leads to a screen does not make that screen a later one. A copy has the links of its screen and nothing leads to it, so it looked like the start.
- 2026-12-30: what is dropped into a box that lies freely, holds nothing and lays nothing out, such as a drawn rectangle, stays where it is let go. Into a card with something in it, it goes in line with that.
- 2026-12-30: a line on a board ends at the hyphens, dashes, question marks and three dots inside a word where the browser ends it, so that words look the same while they are written and after.
- 2026-12-30: with nothing selected, "Ask AI" asks about the middle of what is in view. The AI menu says that the AI is not listening only after it was asked twice, since it stops for a moment each time it has read something.
- 2026-12-30: people read "the AI" in a sentence and "AI" on a button, a menu and a tag, as in all the canvases.
- 2026-12-30: the AI's mark of a suggested arrow stands over the start of the arrow's words, and a comment on an arrow
  has its pin at the end of them and its glow around them. An arrow without words has both halfway along it. At a
  corner of all that an arrow spans, as with other items, they lay on its words or in the shape beside it.
- 2026-12-31: Ctrl+Z while words are written takes back the typing first and then goes on with the step before, as
  Undo in the top bar does. The browser's own undo stops at the words, which looked as if nothing was left.
- 2026-12-31: the frame tells which icon a component draws by itself (`icon` of a node, from `data-icon` on the kit's
  icon), so that its setting shows that one while none is chosen. A kit without `data-icon` gets "Its own".
- 2026-12-31: a table, a chart or a list that is copied to another artboard brings its data along, as values at the top
  of that file, with the sample data that was showing. One item of a list is still refused alone, since its words are
  the list's.
- 2026-12-31: a link goes when the element it starts on is deleted, in the same step, so undo brings both back. A link
  whose start went in another way, such as by the AI, is a finding, and a press on it removes the link.
- 2026-12-31: a shape can be drawn from outside an artboard. It belongs to the artboard that it covers most, and a side
  that comes near the edge of the artboard goes to it. Ctrl draws without that, as in a drag.
- 2026-12-31: after a suggestion is accepted or rejected, the next one opens, on boards too, as in a review of changes.
- 2026-12-30: The plugin is released by hand, with the Release workflow, to a `release` branch that the marketplace
  canvas-suite leads to. It is not published on every merge, since each release adds both engines, some 130 MB, to
  the repository for good. The version is that of `plugin.json` with the number of the run as its last part.
- 2026-12-30: The plugin is put together, tried and published by the scripts that all canvases share. They
  also look for the names that must stay out.
- 2026-12-31: a new note keeps clear of what the AI only suggests, as if that lay there already. A shape or a section that
  a person draws goes where it was drawn, over it.
- 2026-12-31: artboards of one size all have the mark of the check beside their names, or none has. The one with the
  least room decides, so that the last in a row does not look like the only one with a fault.
- 2026-12-31: the Insert menu of a board has the shapes and the stickers as pictures, not behind another menu. What is
  chosen in a menu or a panel is in the command menu too, once people type a word for it.
- 2026-12-31: The words of an arrow never hide it. They stand on the line where 16 pixels of that show on both sides, and
  otherwise beside it, off items and other lines. A flow and a tree that are laid out leave room for them on the line.
- 2026-12-31: The lines from an item to several others that nothing else leads to leave it as one and turn off close to
  it, so that a tree looks regular. Where another line is in the way, one takes a way of its own. The answers of a decision
  still have a corner each.
- 2026-12-31: A line keeps off all lines near it, not only those on the same items, and an extra turn is worth not to
  cross one. Little steps on its way are taken out.
- 2026-12-31: Steps in a flow stay in the order they were given in where an arrow leads back to an earlier one.
- 2026-12-31: Of two arrows between the same two items, the one that was there keeps its line and the later one goes around. The later one gets a higher `z`, since ids say nothing about time. Where neither is higher, the one that leads down or to the right keeps its line.
- 2026-12-31: A free end of an arrow points the way that the line mostly goes, and a line that is up to 24 pixels off level or upright is straight, since a hand cannot do better.
- 2026-12-31: Variants and states of a visual are visuals too, when they are presented or pasted without it.
- 2026-12-31: One paste makes at most 1,000 notes on a board. More comes as one note, and the page says why. Bold words stay bold. A board shows links only as addresses, so the address behind a pasted link goes on a line of its own, when there is only one.
- 2026-12-31: The card of a suggestion on a board covers no words when there is room beside, above or below. With none, it keeps off the other suggestions first.
- 2026-12-31: Accepting or rejecting what is out of view, with no suggestion to go on to, brings it into view, so that nothing changes unseen.
- 2026-12-31: A part of the kit whose behavior has to know the direction reads it from the page around it when it appears and when that changes, so an artboard needs no other setting than `dir`. A sheet keeps the side that its code names.
- 2026-12-31: An element that only holds a dialog, a menu or a panel that is open has its frame round what is open, without handles or a size, and is called what that is.
- 2026-12-31: Words the AI puts on a board without a width are as wide as their longest line, up to 30 times their size, so that a heading stays on one line. With a place of their own, they are only when nothing is in the way. When they are the first of what is added, wider than the rest and a line or two high, the rest stands below them.
- 2026-12-31: On an artboard, Insert leaves a margin beside a component that says how wide it is. Only one that says `full`, such as a top bar, goes up to the edges.
- 2026-12-31: The words of an arrow between two items that are too close for them go below both, or above when below is taken or a longer way, and the arrow goes with them. That is also so when it was drawn from a side, since the two sides face each other then. A straight or curved arrow stays as it is.
- 2026-12-31: In the panel, the thickness and the line of an outline that comes from the kit are as faint as its color. A new question to the AI has the sparkle from the start, and loses it when the tick is taken out.
- 2026-12-31: What opens from the bar over a selection, such as its colors, opens under or over the bar, and past the selection when that would cover it. The card of a suggestion covers anything before a word that it changes, and a note anything before a name.
- 2026-12-31: The sign on a broken artboard seen from afar has a ground of its own, in the colors of the theme, since an artboard can have any color.
- 2026-12-31: The review bar goes away while the comment tool is on, since the line that says what a press does stands in its place, and it comes back once the tool is put down. That lasts for one press, and moving the bar up would move the cards of the suggestions as well.
- 2026-12-31: The View menu of a design has what shows on the artboards (links, layout guides, dark, wireframes and widths) in a submenu, so that it is one of twelve entries. The panels stay at the top, since they are what people come to it for.
