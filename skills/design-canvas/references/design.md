# Designing well

Read this before you decide a layout. The kit already settles colour, type and components. What is left
is the part people judge: what is on the screen, in what order, and what happens when things go wrong.

## Start from the job

Before any layout, finish this sentence: "Someone opens this screen to ___, and leaves when ___." The
first half names the primary content. The second names the primary action. If you cannot finish it, ask.

Then list what the person needs in order to do that job, most needed first. That list is the hierarchy.
Anything that is not on it needs a reason to be on the screen.

## Hierarchy

- **One thing is first.** Decide what the eye should land on, and give it size, weight or space. Two
  things shouting cancel out.
- **One primary button in a view.** Everything else is secondary, quiet or in a menu.
- **Use the cheapest signal that works**: position, then space, then weight, then size, then colour. A
  box around something is the last resort, not the first.
- **Group by nearness.** The space inside a group is clearly smaller than the space between groups. If a
  divider is needed to tell two groups apart, the spacing is wrong.
- **Align to few edges.** Count the left edges on the screen. Every extra one needs a reason.

## Density

Match the density to how often the screen is used. Someone who works through eighty requests a day wants
rows they can scan, with the figures lined up on the right. Someone who comes once a year wants one
question at a time. A tool full of large cards with one number in each is slow to use, however calm it
looks.

## Choosing a layout

| The person is                     | Start from                                              |
| --------------------------------- | ------------------------------------------------------- |
| Working through many like items   | A table or list, with the detail beside it              |
| Comparing a few options           | Columns with the same rows in the same order            |
| Filling in something short        | One column, labels above fields, the button at the end  |
| Filling in something long         | Steps, with what is done and what is left in view       |
| Checking whether something is off | The exceptions first, then the totals                   |
| Deciding on one thing             | The facts the decision turns on, with the action beside |
| Reading                           | One column of 60 to 75 characters                       |

On a narrow screen, do not shrink the wide layout. Decide again what comes first, and move the rest
behind a tap. Keep the main action within reach of a thumb.

## Signs of a generated design

These are the choices nobody made. Look for them in your own work, and replace each with a decision. They are
defaults: when the person asks for one of these, or their kit has it, do it as they want.

- three equal cards in a row, each with an icon, a heading and two lines;
- a gradient, a glow or a glass effect that means nothing;
- a row of big numbers at the top that nobody asked for and no action follows from;
- a thick colored stripe down the left edge of a card or a note;
- a small label in spaced capitals over every heading, "01" and "02" beside them, or dots between words;
- anything that pulses, floats or shimmers without end, but for a spinner while something is under way;
- everything centred, or everything in a rounded box inside another rounded box;
- an icon beside every label, or an emoji as an icon;
- a heading such as "Welcome back" or "Everything you need in one place";
- the same amount of space everywhere, so nothing belongs to anything.

## Words

The words are part of the design. Write them properly the first time.

- Buttons say what happens: "Approve request", not "Submit". The next screen uses the same verb.
- Headings name the thing or the state: "4 requests waiting for you".
- An error says what went wrong and what to do: "The receipt is larger than 10 MB. Choose a smaller
  file." It does not blame, and it does not say "Oops".
- An empty state says what will appear here, and offers the first step.
- Sentence case. No exclamation marks.

## States

| State    | What it has to answer                                                              |
| -------- | ---------------------------------------------------------------------------------- |
| Empty    | Is this normal, and what do I do first? Tell "nothing yet" from "nothing matches". |
| Loading  | What is coming, and in what shape? Hold the layout so nothing jumps.               |
| Error    | What failed, is my work safe, and what now? Keep what still works on the screen.   |
| Overflow | A long name, 2,000 rows, a seven-figure amount. What truncates, and what wraps?    |
| Partial  | One item failed out of ten. Which one, and can I retry only that?                  |
| Done     | Did it work, and what is next? Offer a way back when the action can be undone.     |

## Accessibility

These are requirements, not polish:

- Text reaches a contrast of 4.5:1 with what is behind it, and large text and meaningful marks 3:1. In
  the kit's pairs this is already true, so use a surface with its own text token.
- Colour is never the only signal. A late request also says "Late".
- Every control can be reached and used from the keyboard, in the order it reads, with visible focus.
- Targets are at least 24 by 24 pixels, and 44 by 44 on touch screens.
- Every field has a visible label. A placeholder is not a label.
- Use the element that does the job: a button for an action, a link to go somewhere, headings in order.
- Motion explains a change, and stops when the person has asked for less motion.

## Variations

When someone wants options, make them differ in the idea, not the finish. Change what comes first, how
the work is split across screens, or what the person does by hand. Give each a name that says its idea,
such as "Triage by risk" or "One at a time", and say in one line who it suits. If two options would get
the same feedback, drop one.
