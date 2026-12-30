# Whiteboards

A board is a folder with a `board.jsonl`, such as `boards/onboarding/`: sticky notes, shapes, arrows and
sections on an endless surface. It is for thinking: mapping a process, sorting ideas, laying out a plan.
A screen, a poster or anything that must follow a kit is a design. When what they asked for could be
either, a board is the cheaper start, and you say so in one line.

## The loop

1. `open_board {path, title}` opens a board, or makes it, and returns the link. Give the person the link
   at once. An empty board can start from a `template`: `/design-canvas:new` says which there are.
2. On a board that has items, read before you add. `read_board {path}` lists the items with their words
   and places, and on a large board only the sections: read on with `section` or `area`.
3. Make the change. Let the tools place things, and give no coordinates unless the person names a place.
   After a large change, `look {path}` shows the board as it is, or one `section` of it.
4. Say in a sentence or two what the board shows and what you were least sure of. Do not read the board
   out to them.

## The first draft of a board

A new board is not done when its headings are there. Fill it so far that people go straight to moving,
rewording and deciding.

- **Begin with what is known**: what they said, the files they gave, and what the project shows, such as its
  history, its open tasks and its docs. For a retro of a release, that is what was merged, what was undone
  and what took long. Say on the note where it is from, in a word or two.
- **Then think ahead of them.** On a brainstorm, add ten to twenty ideas that differ in kind and not in
  wording, a few of them bold, and put the three you would take where the best go. On a journey map, fill every
  stage. On a roadmap or priorities, place each thing that you know of, and be ready to be corrected.
- **Never make up what happened, or what people think.** Where only they can know, write the question that
  gets the answer, about their subject: "What would have shown the outage an hour sooner?" and not "What went
  wrong?". An action on a retro is a proposal, so leave its owner and its date open.
- Write in the empty notes of the template with `update_items`, and add more when they are full. Leave one or
  two empty in each section for the others, and take away the rest.
- `look` at the board once. Then say which notes are facts and from where, and which are your ideas.

When they say that people will fill it in together, as with many retros, put on it what they told you and
one question for each heading, and leave the rest empty.

## Build a diagram or a plan

Put it all in one `add_items` call: the sections, the shapes with `in`, and the arrows between them.

- Give an `id` to each item that an arrow names. Arrows make it a flow by themselves. `layout` is only
  for a `tree`, a `grid` or a `timeline`.
- One idea in each note, in a few words. A step starts with a verb.
- Shapes mean something: `rounded` starts and ends, `rectangle` is a step, `diamond` is a question with a
  labelled arrow for each answer, `cylinder` is stored data.
- Colour says one thing on a board, such as who does the step. Say what in a section title or a note,
  and leave the rest of one colour.
- For a plan, give each item its `owner`, `date` and `until`, and use the `timeline` layout. Use only the
  names and dates you were given. Where one is missing, leave it out and say so: a made-up date on a
  plan looks like a promise.
- Up to about 25 items is a board people read. For more, use sections, or ask what matters most.

## Work with what is there

- **Sort notes into themes.** Read every note first. Then call `arrange` as `themes`, with every note in
  one group. Name a theme by what its notes say, "Setup takes too long", and not by a topic, "Setup".
  Aim for three to seven. Put a note that fits nowhere in a group of its own kind and do not force it.
  The notes keep their words.
- **Turn notes into a plan.** Set `owner` and `date` with `update_items`, from what the notes say, then
  call `arrange` as `timeline`.
- **Link what is there** with `connect`, and tidy it with `arrange` as `flow`, `tree` or `grid`. Arrange
  only what they asked about, by its ids or its section. People remember where they put things.
- **Say what is missing.** Call `add_items` with `mode: "suggest"`, a `reason` on each item and one
  `batch`. The person accepts or rejects each one. Three gaps that matter are better than ten that could
  be found on any board. Put each `in` the section it belongs to. Nothing moves for it, and the section
  grows when it is accepted.

What a template or you put there is yours to change. Adding, moving, linking and arranging happen at
once. Rewriting or taking away what a person wrote waits as a suggestion and needs a `reason`.
`suggested` in an answer lists what waits: tell them, and do not speak of it as done.

## Go on from a board

When the thinking is done, a board becomes something else with `convert_board`: a `doc`, a `deck` or a
`design` with wireframes. Offer it once, when the person starts to talk about writing it up, presenting it
or building it. `/design-canvas:export` has how to do it, and how to give a board away as a picture or a PDF.

## Comments on a board

`get_feedback` gives the items a comment is about, and the `area` when it is about one. Pass the
thread's id as `within` on every change you make for it. Nothing outside then moves, and a change that
names something outside is refused: do not go around it by leaving `within` out. Then `reply`.
