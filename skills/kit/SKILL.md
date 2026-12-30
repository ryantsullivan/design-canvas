---
name: kit
description: >-
  Work with the design kits of a project: see which there are, choose one for a design or for the whole
  project, change a kit's colours, type or guide, check it, and export it as a plugin others can
  install. Use when the person asks about a kit or brand look they already have, or types
  /design-canvas:kit.
argument-hint: '[list | use | change | check | export] [which kit]'
---

# Work with kits

Load the `design-canvas` skill first if it is not loaded; it has the rules this one relies on.

What the person asked for: $ARGUMENTS

Start with `list_kits`. It says which kits there are, which one is the project's default, where each is,
and what is wrong with one. With no request, tell the person that in a few lines and stop. To make a kit
from an app, brand files or a brief, use `/design-canvas:kit-from`.

A project can be locked to one kit. The tools then refuse to choose or change kits. Say so, and that
whoever looks after the project can take `locked` out of `.canvas/config.json`. Do not take it out
yourself.

## Choose one

- For one design, call `use_kit` with the `kit` and the design's `path`. Then call `check` on the design,
  because its code was written for another kit, and fix or report what no longer fits.
- For the whole project, call `use_kit` with only the `kit`. New designs start with it, and the designs
  there are keep theirs. Do this only when they asked for the project, since it changes what everyone
  starts with.

## Change one

Only a kit in the project can be changed. One from an installed plugin is changed where it is made. The
starter kit is not changed either: make a kit from it with `/design-canvas:kit-from`.

1. Read the kit's `kit.json`. It names its files: colours by theme, and type, corners and sizes in a base
   file. `guide.md` says how a design gets the look, and `rules.json` what the checker enforces.
2. Edit the value where it is defined. Change both themes when a colour changes, or say why one stays.
   Keep the names of tokens: designs and apps use them, and a new name breaks each of them.
3. Call `kit_check`. Fix the errors. Tell the person about a warning you leave, such as two colours that
   are hard to read on each other. `breaking` and `gone` say what the next export would break: put a
   token back unless they meant to remove it.
4. Call `kit_specimen` again if the kit has a specimen, so that they see the change. Their comments and
   moved boards stay, and so do the notes above the boards when you leave `checks` out. Once the person has
   judged a guess, pass `checks` with only those still open. Give the link the first time.

A comment on a specimen is about the kit: change the kit, not the specimen's artboards, which are made
new each time.

## Export one

1. Call `kit_export` with `preview: true`. It says what the next version would be and why, and writes
   nothing.
2. When something is `breaking` or `gone`, stop and tell the person: what breaks, the version it leads
   to, and for each token that is gone, the places in `used` and what to use `instead`. Offer to change
   those places, and wait for their answer.
3. When nothing breaks, or they agreed, call it again without `preview`. Without `to`, the plugin goes
   to a folder that git ignores, so ask where it should live if they mean to share it from the repo.
4. Give them the version, the folder and the `install` lines as they are. Nothing has been published:
   others can install it once the folder is somewhere they can reach.
