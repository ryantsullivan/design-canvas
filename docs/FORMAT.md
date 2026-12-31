# Design files

A design is a folder that holds a `canvas.json`, by convention under `designs/`. Everything in it is
plain text that a person, Claude's own edit tools and git can read and change; the canvas merges such
changes into the open page. [`examples/approvals`](../examples/approvals) is a complete small design.

| Path                         | Holds                                                       | Committed |
| ---------------------------- | ----------------------------------------------------------- | --------- |
| `canvas.json`                | What is on the canvas and where: artboards, flows and notes | Yes       |
| `artboards/<id>.tsx`         | One artboard: a React component written against a kit       | Yes       |
| `assets/`                    | Images, video and SVG the artboards use                     | Yes       |
| `references/<id>/`           | One thing the design is drawn from: a sketch, a document    | Yes       |
| `explorations/<name>/`       | A saved direction: a whole design folder of its own         | Yes       |
| `comments/<id>.json`         | One comment thread                                          | Yes       |
| `suggestions/<id>.json`      | One open suggestion                                         | Yes       |
| `review.json`                | How far its review is, and what was decided                 | Yes       |
| `.design-canvas/` (the repo) | Lock, compile cache and other runtime state                 | No        |

## canvas.json

[`schemas/canvas.v1.schema.json`](../schemas/canvas.v1.schema.json) is the schema, and
`crates/design-model` reads and writes the file.

| Field        | Required | What it is                                                                                                                                                                 |
| ------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`    | yes      | `1`. A design with a newer version is not opened, and never written over.                                                                                                  |
| `title`      | yes      | The design's name.                                                                                                                                                         |
| `kit`        | no       | The id of the kit it is drawn with. `starter` when missing. A project locked to a kit draws with that one.                                                                 |
| `mode`       | no       | How Claude's edits land: `auto` (direct until an artboard has content), `suggest` or `direct`.                                                                             |
| `artboards`  | yes      | The artboards, in canvas order: the order of Tab, of the layers panel and of an export.                                                                                    |
| `flows`      | no       | Links between artboards.                                                                                                                                                   |
| `notes`      | no       | Sticky notes on the canvas: `id`, `x`, `y`, `width`, `height`, `text`.                                                                                                     |
| `references` | no       | What the design is drawn from (see [References](#references)).                                                                                                             |
| `tweaks`     | no       | The tweak values that were chosen, by artboard id and then by tweak name. Defaults are not written.                                                                        |
| `savedAt`    | no       | On a saved exploration: when it was saved.                                                                                                                                 |
| `specimen`   | no       | On a design that `kit_specimen` made: the `kit` it shows, where it put each of its `artboards`, which it makes again, and what the `checker` said, which its notes repeat. |

Places and sizes are CSS pixels on the canvas, and `x` and `y` may be negative.

Ids are 1 to 64 lowercase letters, digits and hyphens, starting with a letter or digit, and unique in
their list. A new one is not a name that Windows keeps for itself: `con`, `prn`, `aux`, `nul`, `com1` to
`com9` or `lpt1` to `lpt9`. An id never changes once it is made, since files, flows and comments point at it; rename
an artboard by its `name`.

Fields and values that a version does not know are kept as they are.

### Artboards

| Field             | What it is                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`              | Also names the file, `artboards/<id>.tsx`.                                                                            |
| `name`            | The label above the artboard.                                                                                         |
| `kind`            | `screen` (the default), `state` (a screen when empty, loading and so on), `variant` or `visual` (a fixed-size piece). |
| `x`, `y`          | The top left corner.                                                                                                  |
| `width`, `height` | The frame's size, 1 to 20,000. Content taller than a screen scrolls inside it.                                        |
| `of`              | For a state or a variant: the id of the artboard it belongs to.                                                       |
| `state`           | For a state: `empty`, `loading`, `error`, `overflow` or another short name.                                           |
| `mixes`           | For a variant mixed from others: their ids. Some may be gone by now.                                                  |
| `fidelity`        | `wireframe` draws the kit in its plain grey form. `full` when missing.                                                |
| `cites`           | What it was drawn from: a list of a `reference`, where in it (`at`) and what was taken from it (`used`).              |
| `animation`       | For an artboard that moves by itself: `{ seconds }`, how long a video of it is, 0.1 to 120.                           |

### References

A photo of a sketch, a screenshot or a document that the design is drawn from. It shows as a card on the
canvas and never in an artboard, which can import only from `assets/`.

| Field             | What it is                                                               |
| ----------------- | ------------------------------------------------------------------------ |
| `id`              | Also names its folder, `references/<id>/`.                               |
| `name`            | What the file was called where it came from.                             |
| `kind`            | `picture`, `pdf`, `document` (Word), `slides`, `sheet` or `text`.        |
| `file`            | The file, from the design's folder: `references/<id>/original.<ending>`. |
| `parts`           | How many pages, slides or sheets it has.                                 |
| `x`, `y`          | The top left corner of its card.                                         |
| `width`, `height` | The size of its card.                                                    |

Beside the file, `text.md` has the words of a PDF, Word, PowerPoint or Excel file as Markdown, with what
could not be read in lines that start with `>`. The pictures it names are in `pictures/`. A picture is
kept upright, at most 2,560 pixels on its longest side and without what a camera noted, such as the
place. Documents are kept as they came. A `file` outside the reference's own folder is not opened.

Variants of one artboard are numbered from 1 in canvas order. The number is what people call them by,
and it is not written.

### Flows

`from` names an `artboard` and, for a hotspot smaller than the whole artboard, an `element`. `to` is
the artboard it opens. `trigger` is `click` (the default), `hover` or `delay`, which waits `delay`
milliseconds, 60,000 at most. `transition` is `instant` (the default), `slide`, `fade` or `push`.

Each hotspot has one link for each trigger. When the design is played, the smallest hotspot under the
pointer counts. A link to the artboard the person just came from plays in reverse.

### Explorations

An exploration is a direction that was saved to come back to. `explorations/<id>/` is a design folder with
the `canvas.json`, `artboards/`, `assets/` and `references/` of the design as it was, and it opens by its own
path. Its `title` is the name it was saved under. Comments and open suggestions stay with the design. An exploration
has no explorations of its own.

Bringing one back never takes files away or changes a file in `assets/` that is there. The
references on the canvas stay as they are, since every direction is drawn from the same ones.

## Artboards as code

```tsx
import { Button, Stack, Text } from '@kit';
import photo from '../assets/team.jpg';

export const tweaks = {
  gap: { type: 'slider', label: 'Gap', min: 4, max: 24, step: 4, value: 8 },
};

export default function Welcome({ gap = 8 }) {
  return (
    <Stack style={{ gap }}>
      <Text data-dc-id="greeting">Good morning</Text>
      <img src={photo} alt="The team at lunch" />
      <Button>Start</Button>
    </Stack>
  );
}
```

- One default export: a component that fills the frame.
- It may import from `@kit` (the design's kit, whichever it is), `react`, `../assets/`, `@repo/` and the libraries for motion
  and 3D that come with the canvas: `motion/react`, `three`, and the parts of `three/addons` that
  [`libraries.json`](../canvas/libs/libraries.json) names.
- `@repo/` and the path of a file from the root of the project is a component of the app that the design
  is for: `import { Badge } from '@repo/src/Badge';`. The ending of the file can be left out. What is
  imported is named, and there is no `..` in the path. A stylesheet of the whole app is imported without
  a name: `import '@repo/src/app.css';`. The component is used as it is in the app, never copied here.
- Colours, type and spacing come from the kit's components and tokens, never from raw values.
- `tweaks` declares the controls the tweaks panel shows, by name. Each has a `type`, a `label` and a
  default `value`, and its name is one a prop can have, so not `key`. `slider` adds `min`, `max`, a
  `step` that `value` stands on, and an optional `unit`; `select` adds
  `options`, a list of words or numbers; `color` and `toggle` add nothing. The component gets each
  value as a prop of that name: the one in `canvas.json` when the control still offers it, and
  otherwise the default. A number comes without its unit, which is only shown. A tweak that is not
  written like this has no control, and the engine warns Claude about it. A tweak changes the props of
  an artboard that is already drawn, so code uses them as they come, and never only as the start of a
  `useState`.
- `samples` holds sets of sample data by name, the everyday one first. The component gets the one the
  person looks at as the prop `sample`, and its own default for that prop is the first set, so it also
  draws where nobody chose. So no tweak is called `sample`. Which set shows is each person's own and is
  not saved. An export draws the set that the person looks at, or the one that `samples` names.
- An element is known by its `data-dc-id`. The compiler gives every element one, and an id worked out
  by the compiler can change when the code around it does. So before anything is stored about an
  element (a flow, a comment), its id is written into the source as a literal `data-dc-id`, and from
  then on it stays. A written id is unique in its artboard.

An artboard whose code does not compile still opens, with the error in the margin.

## Comments

Each thread is a file of its own, `comments/<id>.json`, so two threads never conflict in git.
[`schemas/comment.v1.schema.json`](../schemas/comment.v1.schema.json) is the schema.

| Field      | What it is                                                                                                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`  | `1`. A thread with a newer version is not shown, and never written over.                                                                                                                                                                |
| `anchor`   | What it is about: an `artboard`, its `elements` by `data-dc-id`, the words it `quote`s and its pin `at`. On a large element `within` is where in it the pin is, from its top left corner; without it the pin is at the top right corner |
| `status`   | `open` (when missing) or `resolved`                                                                                                                                                                                                     |
| `comments` | Oldest first: `id`, `author` (`kind` is `person` or `claude`, and a `name`, which is `AI` for Claude), `body`, `createdAt`, `toClaude`                                                                                                  |

About several artboards at once, `artboards` has the ids of all of them, `artboard` is the first and there are no
`elements`.

When a loop draws an element several times, the anchor's `copies` say which of them is meant:
`{ "element": "state", "n": 4, "of": 6, "words": "Late", "row": "Grey Heron B4 Late" }`, the fourth of six. The
numbers are those of when it was written, so the words tell more once the list has changed. Of many, only the first
twenty have their words, and when all of them are meant there are no `copies`. The page finds the row again by these words.

A comment that was worded differently later has `editedAt`, a time like `createdAt`.

A thread with no `artboard` is about the whole design. `at` is measured from the artboard's top left
corner, or on the canvas when there is no artboard. A thread outlives the element or the artboard it
is on, since what was said still counts.

A thread waits on Claude when it is open, its last comment is a person's, and it was addressed to
Claude: that comment or the first one has `toClaude` or says `@ai` (`@claude` in older files), or Claude already took part.

A comment that came back from an exported copy has `via: "copy"`. It addresses nobody, so it does
not wait on Claude, makes no answer to it wait, and does not take back what was asked in the thread.
Somebody in the project can ask Claude in the same thread.

### Comments from a copy

The page of a copy for review saves what was said in one JSON file, which `import_comments` reads. It has
`format` (`design-canvas-comments`), `version` (`1`), the `copy` it was made on, the `title`, the
`threads` with their `id`, `anchor` and `comments` as above, and `sources`: the code of the artboards
whose elements they are on, as it was when the copy was made. An element's id is followed from that code
to the code there is now, and then written into it. When the element is gone, the thread keeps its words
and its place. So it does while the id cannot be written, because a suggestion is open on the artboard or
its code has an error; bringing the file in again later puts it on its element. A thread or a comment that is here already is not added again, but one with a later
`editedAt` is changed. One that was deleted here comes back.

## Suggestions

A change of Claude's that waits for the person, or an artboard that a person brings back from a version, is a file of its own, `suggestions/<id>.json`, and is
about one artboard. [`schemas/suggestion.v1.schema.json`](../schemas/suggestion.v1.schema.json) is the
schema. The file is there while the suggestion is open. Accepting or rejecting it takes it away.

| Field       | What it is                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `version`   | `1`                                                                                                        |
| `author`    | As in a comment                                                                                            |
| `createdAt` | When it was last changed                                                                                   |
| `reason`    | Why, in a sentence for the person                                                                          |
| `batch`     | The same short name on suggestions that belong together                                                    |
| `from`      | The commit it brings the artboard back from, on one that a person made                                     |
| `artboard`  | The id of the artboard it changes, adds or removes                                                         |
| `before`    | The artboard it was made for: its `board`, as in `canvas.json`, and its `source`. Missing when it adds one |
| `after`     | The artboard as suggested, in the same shape. Missing when it removes it                                   |
| `steps`     | The changes before the last one, oldest first, each with its `reason` and the artboard `after` it          |
| `with`      | What goes with an artboard that is brought back, as below                                                  |

Accepting one merges the change from `before` to `after` into the artboard as it is by then, so what
the person changed meanwhile stays. When both changed the same words or value in the code, or the same field of
the board, that part stays as it is and the rest can still be accepted on the canvas. When that leaves nothing, the
suggestion is stale and cannot be accepted.

An artboard that is brought back has more in `with`. `links` are the links from it as they were, which take the
place of those it has, and `tweaks` its chosen values by name. When the artboard was gone, `links` also has those to
it, `states` the ids of the artboards that were its states, and `earlier` the ids of those that stood before it in the
order. Accepting it puts them in too: a link only when both its ends are there and nothing else is linked from the
same spot, and a state only when it belongs to no other artboard by then.

Claude has at most one open suggestion for an artboard, and changes it further rather than add another.
A change with another `reason` than the one before it goes in `steps`, up to 20, so the person can accept or
reject each by itself. Settling one makes the others anew without it. One that changes what another one made
can only be accepted after it. A new or removed artboard is always one change.
The design's `mode` decides what becomes one:

| `mode`    | What is a suggestion                                                                                                                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`    | Every change once the design has left draft (see [Review](#review)). Before that, a change to the code of an artboard that has content, and its removal. New artboards, empty ones, code that does not parse, and names, places and sizes change at once |
| `suggest` | Every change                                                                                                                                                                                                                                             |
| `direct`  | None, unless Claude asks for one                                                                                                                                                                                                                         |

## Review

`review.json` says how far the review of a design is and what was decided. doc-canvas keeps the same
file for a doc. [`schemas/review.v1.schema.json`](../schemas/review.v1.schema.json) is the schema. A design without
the file is a draft that nothing was decided about.

| Field       | What it is                                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`     | `draft` (when missing), `in-review` or `approved`                                                                                                                |
| `reviewers` | The names of the people asked to look at it                                                                                                                      |
| `decisions` | The log, oldest first: `date`, `decision`, `by`, which is a person's name or `AI` (`Claude` in older files), and `state` when the design got another one with it |

Every change of the state is an entry of the log, and such an entry stays. One without a `state` can be written anew
or taken out.

## Boards

A board is a whiteboard: sticky notes, shapes, arrows and sections, placed freely. It is a folder that
holds a `board.jsonl`, by convention under `boards/`, and it is data, never code.
[`examples/onboarding`](../examples/onboarding) is a complete small board.

| Path                    | Holds                                    | Committed |
| ----------------------- | ---------------------------------------- | --------- |
| `board.jsonl`           | The board and its items, one on a line   | Yes       |
| `assets/`               | The images and videos on it              | Yes       |
| `comments/<id>.json`    | One comment thread, as in a design       | Yes       |
| `suggestions/<id>.json` | One open suggestion, about a single item | Yes       |

The first line of `board.jsonl` is the board itself: `type` is `board`, `version` is `1`, and `title`,
`kit` and `mode` are as in `canvas.json`. Each other line is one item, sorted by `id`, so moving a note
changes one line. The file is read in any order, and an item written by hand may leave its place and size
out. [`schemas/board.v1.schema.json`](../schemas/board.v1.schema.json) is the schema of a line. Ids and
what a version does not know are treated as in a design.

Every item has an `id` and a `type`. All but arrows have `x`, `y`, `width` and `height`, in CSS pixels.

| `type`    | What it is    | Its own fields                                                                                                                                       |
| --------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `note`    | A sticky note |                                                                                                                                                      |
| `shape`   | A shape       | `shape`: `rectangle` (the default), `rounded`, `ellipse`, `diamond`, `triangle`, `parallelogram`, `hexagon` or `cylinder`                            |
| `text`    | Words alone   |                                                                                                                                                      |
| `arrow`   | A link        | `from` and `to`; `route`: `elbow` (the default), `straight` or `curved`, which always bows; `heads`: `end` (the default), `both` or `none`; `dashed` |
| `section` | A titled area |                                                                                                                                                      |
| `image`   | A picture     | `src`, a file in `assets/`, and `alt`                                                                                                                |
| `video`   | A local video | `src` and `alt`                                                                                                                                      |
| `stroke`  | A drawn line  | `points`, each `[x, y]` from its top left corner                                                                                                     |
| `sticker` | A reaction    | `sticker`, its name, such as `thumbs-up`                                                                                                             |

These fields can be on any of them:

| Field           | What it is                                                                                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`          | The words in it, the title of a section or the label of an arrow                                                                                                                                                                                                           |
| `fontSize`      | On a note, a shape or words alone: how large the words are, from 8 to 512                                                                                                                                                                                                  |
| `bold`          | `true` when the words of a note, a shape or words alone are bold                                                                                                                                                                                                           |
| `boldWords`     | When only some of those words are bold: a list of `words`, each with `nth` when it is not the first place in the text where they are. Words that are not in the text are passed over                                                                                       |
| `color`         | `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`, `green`, `grey` or `white`. The same in light and dark, but for words that lie on the board itself. For an arrow, a drawing and loose words, `white` stands for no color of its own: black on the light board |
| `owner`         | Who does it, on a plan                                                                                                                                                                                                                                                     |
| `date`, `until` | When it starts or is due, and when it ends, as `YYYY-MM-DD`                                                                                                                                                                                                                |
| `group`         | The same on items that are picked and moved together. It means nothing else, and an item is in one group at most                                                                                                                                                           |
| `locked`        | `true` when a person locked it. Then neither they nor Claude can move, change or remove it until they unlock it                                                                                                                                                            |
| `z`             | A higher one is drawn over the others of its layer. 0 when missing. Of two arrows between the same two items, the lower one keeps its line and the other goes around it                                                                                                    |
| `by`            | `claude` on an item Claude made. It goes when a person changes the item's words                                                                                                                                                                                            |

The lanes and headings that a timeline layout makes also have a `timeline`, the same on all of one
timeline, so that laying it out again replaces them.

- **The size of words.** With a `fontSize`, words have that size. Without one, the words of a note are
  drawn as large as it has room for, worked out from its `text`, `width`, `height`, `bold` and `boldWords` and not
  stored, and other words are 16.
- **Arrows.** Each end names an `item`, and maybe the `side` it stays on, or a place, `x` and `y`. Only
  the binding is stored. The line is worked out as it is drawn, so an arrow follows its items. When an
  item goes, the arrows bound to it go too.
- **Sections.** An item belongs to the smallest section that holds its middle, and a section only to a
  larger one. Nothing is stored about it. Moving a section moves what is in it.
- **Groups and locks.** Both are for the hand: the page picks a group as one, and leaves what is locked
  where it is. A layout by Claude goes around neither. What it would have changed of a locked item is put
  back, and its answer names it in `locked`.
- **Layers.** Sections are at the back, larger ones first, then arrows, then everything else by `z` and
  `id`.

A comment on a board names items in its anchor's `elements`, and may be about an `area` with `x`, `y`,
`width` and `height`. It has no `artboard`, and `at` is on the board.

A suggestion on a board has an `item` in place of `artboard`, and `before` and `after` are that item.
[`schemas/board-suggestion.v1.schema.json`](../schemas/board-suggestion.v1.schema.json) is the schema.

When the item is in a section that has to be larger to hold it, the suggestion has a `section`: its `id`,
and the `x`, `y`, `width` and `height` it needs. The section grows to that when the suggestion is
accepted, and is not a suggestion of its own. It never gets smaller by it, and it is left as it is when
it was moved away meanwhile.

## The live design

An open design is one Yjs document, `design:<folder>`, on the engine's WebSocket. Values are JSON
strings, so the page reads them with `JSON.parse`, and two writers collide only on the same item.

| Root map      | Key                  | Value                                                                                                                             |
| ------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `canvas`      | a field's name       | That field of `canvas.json`: `version`, `title`, `kit`, `mode` and any this version does not know. `artboards` is the list of ids |
| `artboards`   | artboard id          | The artboard's entry, with its `id`                                                                                               |
| `sources`     | artboard id          | A `Y.Text` with the artboard's TSX                                                                                                |
| `flows`       | flow id              | The flow, with its `id`                                                                                                           |
| `notes`       | note id              | The note, with its `id`                                                                                                           |
| `references`  | reference id         | The reference, with its `id`                                                                                                      |
| `tweaks`      | `<artboard>/<name>`  | The chosen value                                                                                                                  |
| `threads`     | thread id            | The thread's `anchor` and `status`                                                                                                |
| `comments`    | `<thread>/<comment>` | One comment                                                                                                                       |
| `suggestions` | suggestion id        | The suggestion, without its `version`                                                                                             |
| `review`      | a field's name       | That field of `review.json`, but for `decisions`                                                                                  |
| `decisions`   | its `date`           | One decision. One with the same `date` as another before it has `#2` after the date, and so on                                    |

- `artboards` decides what exists and the list under `artboards` in `canvas` only the order: an artboard missing from
  the list goes last, and a listed id with no artboard is passed over.
- Add an artboard's source, its entry and its place in the list in one transaction, and take all
  three away in one.
- A thread shows its comments by `createdAt` and then `id`. To delete a thread, take away its entry
  and its comments in one transaction. One with no comments has no file.
- Change a source with the smallest text edit that does it, never by replacing the `Y.Text`, so edits
  by two people merge.

The engine saves half a second after the last change, and writes only the files whose content
changed.

Each page shares what the person has selected in its awareness state, for `get_selection`:
`{ "selection": { "artboard": "inbox", "elements": ["first-request"], "quote": "3 days", "at": 1766300000000 } }`.
`elements` may be empty, `quote` is optional, `copies` are as in the anchor of a comment, `references` has the ids of the references that are picked,
and `at` is in milliseconds since 1970.

Claude's own state says what it is doing, and goes 20 seconds after its last tool:
`{ "user": { "name": "AI", "kind": "claude" }, "status": "Editing Inbox", "artboard": "inbox", "elements": ["first-request"] }`.
`status` is one short line. Without `artboard` it is about the whole design, and without `elements` about
the whole artboard. For a comment on something that a loop draws several times, `at` has the comment's place on the
artboard, which says which of the copies it is.

## The live board

An open board is one Yjs document, `board:<folder>`, with values as JSON strings, as in a design.

| Root map      | Key                  | Value                                              |
| ------------- | -------------------- | -------------------------------------------------- |
| `board`       | a field's name       | That field of the board's own line, without `type` |
| `items`       | item id              | The item, with its `id`                            |
| `threads`     | thread id            | The thread's `anchor` and `status`                 |
| `comments`    | `<thread>/<comment>` | One comment                                        |
| `suggestions` | suggestion id        | The suggestion, without its `version`              |

Take an item and the arrows bound to it away in one transaction. A page shares what is selected in its
awareness state as `{ "selection": { "items": ["invite"], "at": 1766300000000 } }`.

Claude's own state has what it is doing, for the status bar, and where it last changed the board, for a
page that follows it:
`{ "user": { "name": "AI", "kind": "claude" }, "status": "Adding to the board", "view": { "x": 0, "y": 0, "width": 640, "height": 400, "at": 1766300000000 } }`.
