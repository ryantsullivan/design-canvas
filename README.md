<img src="assets/icon.png" width="72" alt="">

# design-canvas

Design screens, flows and clickable prototypes with an AI, in a live canvas in your browser. design-canvas is a
plugin that works with Claude Code. You and the AI work on the same design at the same time: you in the browser, the AI
through its tools. Every artboard is a real React component in your repository, and a design exports as a
prototype, pictures, a PDF, slides, a video or a folder to build the feature from.

It is for people who design products and people who build them.

![Three desktop screens and a phone screen of an approvals app on the canvas, with the layers on the left and the properties on the right](assets/readme/canvas.png)

The app and the people in these pictures are made up.

## Install

There is no packaged release yet, so you build the plugin once from this repository. You need Rust
(stable), Node.js 22.18 or later, and pnpm 10.

```sh
cd ~
git clone https://github.com/ryantsullivan/design-canvas.git
cd design-canvas
pnpm install
pnpm -C canvas build
cargo build --locked --release -p design-canvas
node scripts/plugin.mjs assemble --require-built --web canvas/dist --engine target/release/design-canvas-engine
```

The plugin is now in `out/plugin`. Start Claude Code with it, in the project you want to design in:

```sh
cd ~/my-project
claude --plugin-dir "$HOME/design-canvas/out/plugin"
```

`--plugin-dir` loads the plugin for that session, so pass it each time. To check that it works, type `/mcp`:
the plugin's `engine` server is listed as connected.

On Windows, the same commands work in PowerShell, one line at a time. Rust asks for the Visual Studio C++ Build
Tools when they are missing. WSL and Git Bash are not needed.

It needs Claude Code on Linux or on Windows 10 or later, on 64-bit x86, and a browser. On Windows, use Claude
Code 2.1.296 or newer (`claude update`), since older ones stop the engine at once when a session ends, and a
change made in the last second may be lost. It fetches nothing from the network when it runs. To update it, run
`git pull` in the folder you cloned and build it again.

## Your first design

1. Say what you want, in your own words or with the command:

   ```text
   /design-canvas:new an approvals inbox for team leads, on desktop and phone
   ```

2. The AI asks up to three questions when something important is missing, and gives you a link that starts
   with `http://127.0.0.1:4420`. Open it in your browser.
3. The AI makes the first draft and aims to have it nearly done: every screen of a flow in full, linked, with
   what its main screen looks like when it is empty or fails. Ask for wireframes to settle the structure first.
4. Click anything to select it, and double-click words to edit them. Press `C` and click to comment.
5. Press `Ctrl+Shift+E` to export it, for example as a prototype that plays offline.

The AI can start from a sketch, a screenshot, a document or your app's own code. You can also begin on the canvas:
**All files** at the top left leads to every file of the project, and **New file** there starts a design or a board.
An empty one asks what it is for: write a sentence, add files if you have some, and press **Ask AI for a draft**.
A file that you drop on an empty design goes along too. To begin by hand, take an artboard in a common size, a
template or a tool.

![An empty design with a brief for a lake swim in the field, a file to go along, and artboards to begin with by hand](assets/readme/brief.png)

## What it does

### Work with the AI on the same designs

Select, drag, resize, align and retype. Everything you do is written into the artboard's code, without
asking the AI. The toolbar at the bottom draws text, shapes, lines, notes and new artboards.
Double-click words to type over them, also beside an icon. In a card or a table each double-click goes one step
further in: to the row, to its words, and then into them. The caret goes where you press. Where they are a setting,
such as the label of a figure, a double-click leads to its field in the properties.
Mark some of the words while you type to make just those bold, italic or underlined, from the bar over them or with
`Ctrl+B`, `Ctrl+I` and `Ctrl+U`, and go on typing. With the whole text selected, the same keys are for all of it. The properties also
have the line height and the spacing of the letters. When two people type in the same words, both keep theirs, and
each can undo their own.

Double-click a chart to change its data, or a calendar to change its day. The properties show **Data** as a
small table, where you type names and numbers, add rows and series, or paste cells from a spreadsheet, whose further columns become series. A date
and the month of a calendar are chosen there too: type a day as you would write it, or pick it from a month. A
calendar also has a first and a last day and can leave out weekends, and an icon comes from a grid of the kit's icons that you
search by everyday words, such as money or delete. What the design works out by itself has a button to ask
the AI.

**Insert** in the top bar, or `I`, shows every component of the design's kit as a picture: buttons, forms, cards,
charts, dialogs and more. Press one to put it after the last thing on the artboard, or where there is still room once the
bottom is full. On an artboard without any room it goes below, and the artboard gets higher. Or drag it to where it goes. Pictures go in the same way, or drop or paste them, also as the SVG code that drawing apps and icon sites copy. An icon is found there by what it stands for. A picture that lies beside the artboards can be dragged onto one. Select an
artboard to give it a background color. **Replace picture**, in the properties, the bar and the right-click menu,
shows another file in the same place and at the same size.

Right-click a table and choose **Table** to insert or delete a row or a column. That works for the rows of a list in
the code too, where each row has its own data. A new row is empty, ready to type in.

When an artboard holds more than it is high, a quiet mark beside its name says so, and so does the export. **Fit height
to content**, in the properties and the right-click menu, makes it as high as what it holds.

Copy, cut and paste work on elements and whole artboards, within a design and from one design to another, with
what they need from the kit. A table or a chart brings its data along. On a whiteboard they become a picture. Text from another program keeps its bold and italic words and its links. Bring something forward or send it
back when it covers something else.

Drag something into another box, such as a card, and it moves in there. A line shows where it lands, and a label says
in what. Drag it out again the same way, or onto another artboard. What lies freely goes into a card that you drop
it on, and only moves everywhere else. In a rectangle or an ellipse that you drew it stays where you let it go. Hold
Ctrl to only move it.

Drag either end of a line or an arrow to turn it or make it longer. Shift keeps it level, upright or at 45 degrees.

To select several things, drag from an empty spot around them, or hold Shift and press each, artboards too. What you have selected moves from wherever you drag it, and Alt and a drag makes a copy. `Ctrl+D` then makes the next copy as far away again. A copy keeps the links that lead out of it. Arrow keys move it by one
pixel, or by ten with Shift. Several things that are selected get another size together. While you type, press
anything else to select it, or drag it right away. Your words are kept. Enter starts a new line, and Escape or Tab ends
typing. Arabic, Hebrew and other text from right to left goes that way by itself, and **Direction** in the properties turns it.

Double-click an artboard's name or a layer without words of its own to name it, or press `F2` on any. A card, a group or a table row
moves as one, and dragging a corner of a group makes every box and picture in it larger or
smaller, while words keep their size. Double-click to pick
something inside it, and press Escape to come back out. Ctrl and a click picks what is under the pointer right
away. A part that an artboard uses several times, such as a card, is picked, moved, copied and deleted one by one. What
is inside it is the same in all of them, and the properties say so.
Scrolled too far? **Back to content** shows while nothing is in view.
Drag a layer to give it another place, or an artboard to change the order. **Add an artboard** is at the top of the
layers.

The bar over a selection changes the text size, the color and the fill, with the kit's own sizes and colors to choose
from. **Another color** under them mixes any other, and says that it is not in the kit. **Another size** takes any
text size in pixels in the same way, or type the number while the list is open. Gap and padding show pixels and take
any number too, or a sum such as `300+26`. Shapes and boxes can have an outline, with its color, thickness and line. The properties say what is
in use, also when nothing is set, and keep the settings that only matter to the code under More. Layers go by the
words on them, so you find a button by what it says.

The View menu in the top bar shows and hides the panels, links and layout guides, and turns the artboards
dark or into wireframes. The command menu is in it too. In a narrow window, one panel at a time opens over the canvas, and Escape or a
press beside it closes it. The top bar goes by what fits: first the buttons lose their words, then the View menu, which
has three dots then, takes the panels and redo. The title, Insert, undo and Present always stay.

Right-click an element, an artboard, a link, a note or the empty canvas for a menu of what you can do with it, such
as copy, paste, align, bring to front, group, comment or export. The layers have the same menu, and the rest of
the page has one with undo, comment and the command menu. On a touch screen, press and hold.

Press `Ctrl+F` to find words in a design. Enter goes from one place to the next, selects it and brings it into view.
Artboard names, sticky notes and what the AI suggests are searched too.

You see which artboard the AI is working on, and the AI sees what you selected, so you can say "make this quieter"
about it. When you both change an artboard, the two are merged. When they cannot be, the AI reads your version and
starts from there.

Once an artboard has content, a change from the AI waits as a suggestion with its reason. Look at it before
and after, then accept or reject it. When the AI changed several things, each has its own reason, and you can
take the headline and leave the button. Until then you can go on working on the same artboard: where you
changed the same words, yours stay, that suggestion stays open, and the AI can be asked again. The suggestion you are at has a card, and a
small mark leads to each of the others where its card would cover your work. Review, in the top bar, counts what is
open and goes to the first. In the AI menu beside it you can also have every change suggested, or every change
made at once. `Ctrl+Z` takes back what you did. `Alt+Z` takes back the AI’s last
change, also one that you accepted, and says what went.

![A comment sent to the AI, its answer in the same thread, and its suggestion with the reason and the buttons to accept or reject it](assets/readme/suggestion.png)

A design is a draft, in review or approved, with a list of what was decided. Once it leaves draft, everything
the AI changes is a suggestion. You choose the state, and open the list of decisions, in the menu beside Review. The
state then stands beside the title.

### Ask AI about anything

Press `C` and click anything to write a comment there. Send it to the AI, or write `@ai` in it, and the AI makes
the change and answers in the same thread. Under the comment you read whether it waits for the AI, the AI has seen
it, or the AI is not listening now, and then what to do. A comment that does neither stays for people. One that is
not sent yet is still there when you open the design again. **Ask AI** in the right-click menu, or `Alt+Shift+A`, sends a question
about just what you selected. The AI menu in the top bar has it too, and says when the AI is not listening.

![A comment on the title of a chart that asks the AI to compare it with last year, before it is sent](assets/readme/ask-claude.png)

### Find everything in one place

**All files** at the top left leads to every file of the project, each with a picture, the last changed first: your
designs and whiteboards, and the decks, documents, workbooks and clips of other canvas plugins that are installed.
**New file** starts one from its title. To rename the design you have open, click its title at the top.

Search finds files of every kind by their titles and by what is written in them, and opens a design on the artboard
with those words. `Ctrl+K` finds the same from inside a design or a whiteboard, and lists the files you opened last.

The **…** button on a picture, or a right click, opens a menu to rename, duplicate or delete that file. `Ctrl+D` duplicates the
one that has the keyboard. Undo takes back what you did last, and a deleted one stays under **Deleted** until you put it back.

**Place in another file** in the same menu puts an artboard in a deck or a document of the project, when their canvases
are installed. It follows the design. **Used in** lists the files that show a design, and deleting one asks first.

On All files, **Ask AI** sends a request about any file or about none. The answer comes back on that page. When
the AI is not listening, the page says so and keeps your words. **Waiting for you**, at the top, leads to every file
where the AI left a suggestion or an answer.

![The page of all files: a picture of each design and board, a search, and the buttons to ask the AI and to start a new one](assets/readme/home.png)

### Turn screens into a prototype

Links lead from a button or a row to another artboard. Ask the AI to link the screens, or press `Shift+L`,
select what is pressed and drag its blue dot to the artboard it opens.

![The Flow view, with lines from buttons to the screens they open](assets/readme/flow.png)

Play runs the flow in place, and `Ctrl+Shift+Enter` presents it full screen,
where the arrow keys go from screen to screen. When you export the prototype, you choose the screen that it begins on
and see which screens no link leads to.

### See every width

Press `W` to see the selected screen as it is on a phone, a tablet and a desktop, side by side. The widths are the
breakpoints of the kit and the screen's own, and each one can be used.

### Draw every state

A screen also needs to work when it is empty, loading or failing. Ask the AI to add those states, or add them from the
properties. Sample data can be switched on the canvas, so you see a screen with a few rows and with far too many. An export has
the set you are looking at.

![A phone inbox beside its empty, loading and error states, which the properties list](assets/readme/states.png)

### Explore other directions

Ask for "three other directions" and they appear beside the original, numbered. "Mix 1 and 3" makes another.
The AI can also add controls, such as a slider for the space or a switch for the background, so you can try values
yourself. A whole direction can be saved by name, compared, renamed, deleted and brought back, also with undo.

![A launch card with three numbered variants beside it, and its tweaks: a slider, a list and a checkbox](assets/readme/variants.png)

### Check a design

A checker holds each artboard to its kit. It points out colors and components that are not the kit's, text
that is hard to read, controls that are too small, missing states and links that lead nowhere.

### Add motion, film and 3D

An artboard can animate, play a film of your project, run a shader or show a 3D scene. Ask the AI for the effect
you want. The libraries come with the plugin, so nothing is fetched, and an exported page plays offline too. The AI
cannot see a film, a shader or a 3D scene for itself, so look at those on the canvas.

### Go back to an earlier version

Press `Shift+H` for the versions of a design or a board, which are its git commits. Compare any two side by side. **Bring back**, in
the menu of a version or beside an artboard you compare, puts one artboard as it was then on the canvas as a
suggestion, with its links, tweaks and states. On a board you see a picture of each version, and **Bring back** puts all of it back, which you can undo.
You can also ask the AI what changed.

### Think on a whiteboard

A whiteboard has sticky notes, shapes, arrows and sections, and shows pictures and plays videos. Start from a
retro, a brainstorm, a journey map, a roadmap or a priorities grid, or ask the AI for a draft of one: it fills in
what it knows, adds ideas, and asks on a note what only you can say. The AI can also map out a process,
sort notes into themes, turn them into a timeline and suggest what is missing. Arrows stay attached when
you move things. Paste cells or a list, and each one
becomes a note, up to 1,000 at a time, with its bold words still bold. An artboard, or a part of one, that you copy in a design is pasted as a picture. A web address is underlined, and `Ctrl` with a press opens it. Right-click an item or the empty board to copy, paste, color, align or add something right
there.

The titles of sections stay large enough to read when you zoom out, and are cut short where there is no room. The board stays where you are while the AI works,
and says when something changed out of view. With nothing
selected, press `Shift+F` to follow the AI. What it suggests shows with a dashed line and moves nothing of yours. What you add
keeps off it, and a section takes it along. **Insert** in the top bar has every shape and sticker as a picture.

Notes are quick to write in a row. Double-click the empty board for the first one, and press `Ctrl+Enter` for
the next one beside it. In a section they fill its rows, the empty notes of a template first, and the
section grows and moves what is below it when it is full. After a
shape, the same key adds the next one with an arrow to it. Press `Ctrl+F` to find words on the board and go from
match to match. A few words are large in a note, and get smaller as you write more, so that the note keeps its size. Select a note or an arrow
and type to go on writing in it. The bar over a selection has a text size and bold, and
`Ctrl+B` makes only the words bold that you marked while writing. Dragging a corner of a text makes its
words larger. With a tool on, you see what a press will put down. `R`, `O` and `L` draw a rectangle, an
ellipse and a line, as in a design.

Hold Alt while you drag to leave the original where it is and take a copy. To join two items with an arrow, drag
from a dot beside one to the other, or press `Alt+L`, choose with Tab and press Enter. Let go near an item, and the arrow is attached to it. What you write on an arrow stands on its line, or beside it where the line is short. The arrow keys move what
is selected by one pixel, and by ten with Shift. With `Ctrl` they change its size.

Select several things and drag a corner to make them larger or smaller together, words included. `Ctrl+G` groups
them, so that a press on one picks them all, and `Ctrl+Shift+G` takes the group apart. Double-click to write in one
of them. `Ctrl+Shift+L` locks what the rest lies on: it stays put, you can drag over it to select what is on it, and
the AI leaves it alone. Click it to unlock it.

Notes, shapes and sections have the same colors in light and dark, so "the yellow ones" means the same to
everyone.

![A whiteboard with a launch plan as linked steps, a section of open questions, and a note that the AI suggests with a dashed line around it](assets/readme/board.png)

Start one with `/design-canvas:new board`, or from **All files**.
An empty board offers its templates, and one undo takes a template away again. Later they are in the menu of a
right click on the board, and a template then goes beside what is there.

When the thinking is done, the Export button makes something of the board, or of one section of it: a picture,
a PDF, a document, slides, or wireframes to go on designing with, linked where arrows join their
screens. Documents and slides open in doc-canvas and deck-canvas, with the board's words and shapes there to
edit. You can also ask the AI, such as "turn this board into slides".

### Bring in what you have

Give the AI a photo of a sketch, a screenshot, or a PDF, Word, PowerPoint or Excel file, or drop it on the
canvas. It stays beside the design as a reference, and each artboard says what it took from it.

### Use your app's own components

When the project has a React app, artboards can use its real components. Say "use our `Badge` here": the AI looks
up what the app has and imports it, so there is no copy to keep in step. The app is not built or started, and a
change in it shows the next time the artboard is drawn. One that takes no size or colors from outside says so when
you try to change them. With Tailwind, build the app's stylesheet first, since
the canvas does not run Tailwind.

### Hand off to code

When a design is finished, choose "Hand off to Claude Code" under Export, or use `/design-canvas:handoff`.
The AI writes a folder, such as `handoff/approvals/`, that the real feature is built from: the code of every
screen, the links between them, their states, the values you chose, what was decided, and a list for each
screen of what must be true when it is done. Pictures of each screen in light and dark show what the result
should look like.

Ask the AI to build it right away, or copy the folder to your product's repository and start there. A session
without this plugin can build from it too.

### Export

Press `Ctrl+Shift+E`, or choose the first entry under Export, to download the whole design, or only the artboard you selected.
You can also ask the AI, or use `/design-canvas:export`.

![The export dialog open over the canvas, with the formats to choose from](assets/readme/export.png)

| Format         | What you get                                                                      |
| -------------- | --------------------------------------------------------------------------------- |
| Prototype      | One HTML file that plays the linked artboards offline                             |
| Pages          | An HTML file for each artboard, which works offline                               |
| Copy to review | One HTML file to comment in. The comments can be brought back into the design     |
| PNG            | A picture of each artboard                                                        |
| PDF            | A document with sharp shapes, text to search and links that work                  |
| PowerPoint     | Slides as large as the largest artboard, with text and shapes to edit, and links  |
| Video          | An MP4 of each artboard that moves, for a post, a talk or a page. It has no sound |
| Design files   | The design's folder in a `.zip`, with the prototype, for another project          |
| Deck           | Slides for deck-canvas                                                            |

For a video, say how long the artboard runs in its properties, or ask the AI for one. The open canvas records it
picture by picture, so it comes out smooth on a slow computer too. You can go on working meanwhile.

The AI can also put artboards in a doc-canvas document as pictures, or keep one live on a deck-canvas slide, which
follows when the design changes. Both plugins have to be running in the project.

A whiteboard has its own Export button, described under [Think on a whiteboard](#think-on-a-whiteboard).

Suggestions that are still open are not in an export, and the dialog says how many that leaves out. Presenting
full screen says so too. A file gets the name of the design or the board, and several come in one `.zip` that
says what they are, such as `launch-plan-pictures.zip`. When a picture may look different from the canvas, the
dialog names what to look at.

Exports are written to `.design-canvas/exports/`, apart from decks and pictures for documents, which go among
your project's files. An export stops when it finds something that looks like a password or a key.

### Your own brand

A design is made of the components, colors and type of a kit. The plugin comes with a neutral starter kit,
and `/design-canvas:kit-from` makes one from your app's styles or your brand files. The Kit panel shows
every color and size, and a kit made in your project can be changed right there.

![The Kit panel with the starter kit's colors, beside the same screens in the dark theme](assets/readme/kit.png)

### Light and dark

The canvas follows your system's setting, or the one you pick under Theme in the View menu. Every canvas on the same
address then uses it. Artboards do not: they show the light theme of their
kit until you press `Alt+Shift+D`, which switches them between light and dark.

![The canvas in the dark theme](assets/readme/dark.png)

## Commands

You do not need the commands. Asking in plain words works as well.

| Command                   | What it does                                                                   |
| ------------------------- | ------------------------------------------------------------------------------ |
| `/design-canvas:new`      | Starts a screen, a flow, a prototype, a visual or a whiteboard                 |
| `/design-canvas:variants` | Puts other directions beside an artboard, and mixes them                       |
| `/design-canvas:review`   | Has a reviewer that did not make the design go through all of it               |
| `/design-canvas:export`   | Makes files of a design to send, present or review                             |
| `/design-canvas:handoff`  | Writes a finished design as a folder to build the real feature from            |
| `/design-canvas:kit-from` | Makes a kit from an app, brand files or a description                          |
| `/design-canvas:kit`      | Shows, chooses, changes, checks and exports kits                               |
| `/design-canvas:watch`    | Stays with the canvas and handles comments, where they do not wake Claude Code |

### Keys

Press `Ctrl+K` for the command menu, which finds every command, setting, shape and sticker, and every file of the project,
and `Ctrl+/` for all the keys. Use Command instead of Ctrl on a Mac.

| Key                | What it does                    |
| ------------------ | ------------------------------- |
| `Ctrl+K`           | Search every command and file   |
| `Ctrl+F`           | Find words on the canvas        |
| `C`                | Comment                         |
| `Alt+Shift+A`      | Ask AI about the selection      |
| `Alt+Z`            | Undo the AI’s last change       |
| `Ctrl+Alt+R`       | Suggestions and comments        |
| `Shift+F10`        | Open the right-click menu       |
| `Ctrl+Enter`       | Write the next whiteboard note  |
| `Alt+Enter`        | Play from the selected artboard |
| `Ctrl+Shift+Enter` | Present full screen             |
| `Alt+Shift+D`      | Switch between light and dark   |

## Where a design is kept

A design is a folder of plain text, by convention under `designs/`. A whiteboard is one under `boards/`.

| File                    | What it holds                                                      |
| ----------------------- | ------------------------------------------------------------------ |
| `canvas.json`           | What is on the canvas and where                                    |
| `artboards/<id>.tsx`    | One artboard, a React component                                    |
| `assets/`               | The images, films and drawings that the artboards use              |
| `references/<id>/`      | What the design is drawn from, such as a sketch or a document      |
| `explorations/<name>/`  | A saved direction, which is a whole design of its own              |
| `comments/<id>.json`    | One comment thread                                                 |
| `suggestions/<id>.json` | One open suggestion                                                |
| `review.json`           | Whether it is a draft, in review or approved, and what was decided |
| `board.jsonl`           | A whiteboard and everything on it, one item on a line              |

Commit the folder to keep its history, and share it as you share your code. The `.design-canvas/` folder of the
project holds only exports and working files, and does not need to be committed.

## Good to know

- **It is new.** It is still being built, and new parts arrive often.
- **It runs on 64-bit x86, on Linux and on Windows 10 or later.** The browser can be on another machine when the
  port is forwarded to it, as with a sandboxed, ephemeral cloud dev environment.
- **Names on Windows have rules of their own.** Names that differ only in capitals are the same design, and a name
  cannot hold characters such as `:` or `?`.
- **In WSL, it runs as on Linux.** Keep the project in the Linux home folder there, and not under `/mnt/c`, where
  the canvas does not notice changes.
- **The canvas is not a shared online space.** Other people get a design through git or an export.
- **The link is private.** The canvas answers only at 127.0.0.1, and its link holds a key. Do not pass it on.
- **The canvas sends nothing anywhere.** What the AI reads goes to its model, as in any Claude Code session.
- **A file you bring in can be at most 50 MB.**
- **The AI can miss an effect that you see.** It looks at a design through a renderer of its own, not a browser. It
  says so when it knows.
- **A video has no sound**, and a PDF or a PowerPoint slide does not move.

## When something is wrong

- **The link does not open, or the page says that it has no key, or an old one.** The canvas runs only while the
  Claude Code session does, and each session has a new link. Ask it to open the design for a new one.
- **The link opens nothing in a cloud environment.** Forward the port in the link. It is 4420, or another when that
  one is taken or a canvas plugin such as deck-canvas opened first.
- **I need another port.** Set `DESIGN_CANVAS_PORT` before you start Claude Code.
- **The AI changed what I was writing in.** Your words stay, and a note says so. Undo in the note gives you
  the AI's change instead.
- **The canvas stopped while I was typing.** Keep the page open. What was not in the files yet stays there, and is
  saved once the canvas is back. `Saved` in the top bar means that everything is in your project's files.
- **I am offline.** The canvas goes on working, and so do your edits. The AI needs a connection.
- **A comment waits and the AI does not answer.** Write anything in the session, or run `/design-canvas:watch`.
- **An artboard says that it cannot be drawn.** Something in its code is wrong. Press **Ask AI to repair it**
  there, or undo the AI’s last change. The design's other artboards are not affected.
- **A design or whiteboard cannot be opened.** One of its files is damaged, or has both sides of a git merge in it. The
  page says which, and has a button to ask the AI to repair it. It opens by itself once that is done.
- **It says "Not saved".** The file of the open design or whiteboard was damaged, such as by a git merge. Keep the
  page open. Ask the AI to repair the file with the button there, or save what is open over it. The damaged file is
  kept.
- **An export cannot be saved on Windows.** Close the file in the other program, such as PowerPoint, and export it
  again.
- **It says that the engine binary is missing.** Build and assemble the plugin again, with `--engine` and
  `--require-built`.
- **It says that the engine cannot run on this machine.** It needs 64-bit x86 with Linux or Windows, and
  on Linux a build made on this machine or an older system.

<!-- source-only -->

## Develop

One local process does everything: the shared canvas engine (Rust, vendored from canvas-design) with
the design module is the stdio MCP server and also serves the canvas on 127.0.0.1.

```sh
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
pnpm install && pnpm check
cargo build -p design-canvas && pnpm -C canvas test:e2e   # the canvas in Chromium
pnpm -C canvas build && pnpm -C canvas stand-in   # the canvas on a sample design, without the engine
cargo build -p design-canvas && pnpm pictures   # take the pictures on this page again
```

- [`docs/FORMAT.md`](https://github.com/ryantsullivan/design-canvas/blob/main/docs/FORMAT.md): the design folder and the live document, with an example in
  [`examples/`](https://github.com/ryantsullivan/design-canvas/tree/main/examples)
- [`docs/ARCHITECTURE.md`](https://github.com/ryantsullivan/design-canvas/blob/main/docs/ARCHITECTURE.md): how the parts fit, and the tools
- [`docs/DECISIONS.md`](https://github.com/ryantsullivan/design-canvas/blob/main/docs/DECISIONS.md): defaults chosen along the way
- [`docs/PARITY.md`](https://github.com/ryantsullivan/design-canvas/blob/main/docs/PARITY.md): what is proven to work today

<!-- /source-only -->

## License

design-canvas is under the MIT license, in `LICENSE`. What comes with it keeps the license it has. All of those are in
`THIRD-PARTY-NOTICES.txt`. The ones of the libraries that artboards can use are also in `web/libs/LICENSES.txt`, and those of
the starter kit's fonts and icons are beside them.
