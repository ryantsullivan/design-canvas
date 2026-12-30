---
name: kit-from
description: >-
  Make a design kit from what already exists: an app's styles and theme, a folder of brand files, a
  brand guide, a screenshot, or a brief in words. Use when the person wants designs to look like their
  product or brand and no kit does that yet, or types /design-canvas:kit-from.
argument-hint: '[a folder in the repo, brand files, or the look in words]'
---

# Make a kit

Load the `design-canvas` skill first if it is not loaded; it has the rules this one relies on.

What to make it from: $ARGUMENTS

A kit is a folder of colours, type, corners, fonts and a logo that every design can be drawn with. Its
components are the starter kit's, in the new look.

## 1. See what is there

- Call `list_kits`. If a kit for this product is there already, say so and ask whether to change that
  one, which `/design-canvas:kit` does, before you make another. If the project is locked to a kit, say
  that and stop: whoever looks after the project can lift the lock.
- Find where the look is defined: a theme or token file, a Tailwind config, the global stylesheet, the
  font files, the logo. Name those files and folders. Give the whole project (`.`) only when it is one
  small app, since a repo with several apps has several looks. When there are several and nothing says
  which, ask which one.
- If they gave no source at all, ask for one in a single question: a folder, a brand file, or the main
  colour and the feel in a few words.

## 2. Make it

Call `kit_from` with an `id` from the product's name and a `label` as people write it, and:

- **Files in the project** go in `from`. The tool reads styles, themes, tokens, fonts and logos itself,
  so do not copy their values out by hand.
- **Anything else** you read yourself: a brand guide, a screenshot, a file outside the project, a brief.
  Pass what you see as `light`, `dark`, `fonts` and `tokens`. What you pass wins over what is found.
- Pass only what the source says. The tool works out the rest so that it can be read in both themes. A
  value you made up would look like a fact.
- A colour taken from a picture is close and not exact. Say so, and ask for the real value if they have
  it.

If it answers that the folder is not empty, a kit is there. Pass `replace` only when the person wants it
made again, because its tokens, fonts and logo are then replaced.

The answer has `found`, with where each value is from, `guesses`, `errors` and `warnings`. Read `found`
against the source: a colour can come from the wrong place, such as a campaign page. Correct it in the
kit's files. Fix every error before you go on.

`guesses` covers what was missing from the files. It does not cover what you left out yourself: when you
passed only light colours and no files, the dark theme is made from them, and that is a guess as well.

## 3. Write its guide

`guide.md` in the kit is what every later design is made by, and its last section starts out empty. Fill
it from what you saw, in a few lines: how much space there is, how strongly the main colour is used, how
pictures and icons are treated, the tone of the words, and what the product never does. When the source
does not show one of these, leave it out.

## 4. Show it

Call `kit_specimen` with the `kit`. Pass the sentences in `guesses` as `checks`, and one for each thing
that was made up because you did not pass it, such as the dark theme. It makes a design with every
colour, type size and component, and puts the checks above it as notes.

`look` at the boards with the colours and the type, and at one screen in each theme. When something is
plainly wrong, fix it in the kit's files, then call `kit_check` and `kit_specimen` again with the same
`checks`, since the boards name the values they were made with.

Then tell the person, in a few lines:

- the link, on its own line;
- what the kit was made from, and the two or three values that carry the look;
- each guess they should judge, such as a dark theme that was made up, or fonts that are missing. Ask
  for font files only if their licence allows bundling them;
- that they can comment on anything that looks off.

When they answer or comment, change the kit as `/design-canvas:kit` says.

End with one question: whether new designs here should start with this kit. If they say yes, or asked
for that at the start, call `use_kit` with only the `kit`. Do not make it the default unasked, since that
changes what everyone in the project starts with.
