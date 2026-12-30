# Designing with the Starter kit

The look is calm and exact: cool grays, one blue that means "you can act here", generous space, and
type that does most of the work. When a screen feels flat, fix the hierarchy before adding decoration.

`components/catalog.json` lists every component with its props, and names an example in `examples/`
to copy from. `rules.json` is what the checker enforces. This page is the judgment between the two.

## Start a screen

```tsx
import { Button, Heading, Row, Screen, ScreenMain, Stack, Text } from '@kit';

export default function Inbox() {
  return (
    <Screen>
      <ScreenMain>
        <Row justify="between">
          <Stack gap={0}>
            <Heading level={1} size="h3">
              Waiting for you
            </Heading>
            <Text tone="muted">Three requests, oldest first</Text>
          </Stack>
          <Button>New request</Button>
        </Row>
      </ScreenMain>
    </Screen>
  );
}
```

- `Screen` fills the artboard. For a product, put a `ScreenSplit` with a `Sidebar` and a `ScreenMain`
  inside, or a `TopBar` above the content. `examples/screen.tsx` is a whole one.
- For a public page, use `TopBar`, then a `Container` for each band. See `examples/screen-page.tsx`.
- On a phone, use one column, a `TopBar`, and a `Sheet` from the bottom where a desktop has a `Dialog`.
  Give buttons `size="lg"`: a finger needs 44px. The content under the bar takes `padding={5}`, so that it
  lines up with the bar's title.

## Lay things out

- Use `Stack`, `Row` and `Grid`, and set space with `gap` and `padding`. Children carry no margins.
  This also lets a person drag, reorder and respace the design by hand.
- The space scale is 0 to 8: 4, 8, 12, 16, 24, 32, 48 and 64px. Things that belong together sit 1 to 3
  apart, blocks in a card 4, sections of a screen 5 or 6, bands of a public page 7 or 8.
- Give a `Grid` a `minColumn` when it should adapt to the width, and `columns` when it should not.
- Line edges up. A new indent or width needs a reason.

## Color

- Colors come from roles, by component props first and `var(--color-…)` when a prop is not enough.
  Never write a hex value.
- Blue is for the main action, links and what is selected. If three things on a screen are blue, one
  of them is probably not the main thing.
- Green, amber and red report a state, always with a word or an icon beside them.
- `canvas` is behind the page, `surface` holds content, `surface-sunken` is a well inside it,
  `surface-raised` floats above it.
- Check the dark theme as well. The roles change with it; anything written by hand does not.

## Type

- One `h1` a screen. Pick `level` for the outline and `size` for the look.
- Product screens stay between `sm` and `h3`. `display` is for a public page's first line.
- Weight and tone separate a label from its value before size does: `weight="medium"` for the thing,
  `tone="muted"` for what describes it.
- The serif (`font="serif"`, `Prose`) is for reading. It does not go on controls.
- Numbers in a column take `numeric` on the cell, so their digits line up.

## Actions

- One primary button a view. The next is `secondary`, the rest `ghost` or in a `DropdownMenu`.
- Name the action: "Send request", not "Submit" or "OK". The dialog's button repeats its title's verb.
- `danger` is for the last step of removing something, inside an `AlertDialog`. The button that opens
  that dialog is quiet.

## Forms

- Each control sits in a `Field` with a `FieldLabel`. A placeholder is an example, never the label.
- Mark the optional fields, not the required ones.
- An error says what to do: "Use digits only, such as 1200."
- Up to about five choices: `RadioGroup`. More: `Select`. Too many to scan: `Combobox`. A setting that
  takes effect at once: `Switch`. One that waits for Save: `Checkbox`.

## States

A screen is done when it has these beside it:

- Empty: `EmptyState` says what belongs here and offers the first step.
- Loading: `Skeleton` in the shape of what is coming. `Spinner` only for something small.
- Error: `Alert` with `tone="danger"`, what happened and how to go on. Keep what the person typed.
- Overflow: a long name, a hundred rows, a number with nine digits. Use `truncate` with care.

## Data

- `BarChart` compares amounts, `LineChart` shows change over time, `SegmentedBar` splits one whole. A
  single number is a `Stat`.
- Series take the chart colors in order. Keep a series the same color on every chart of a screen.
- Up to six series; fold the rest into "Other".

## Wireframes

Set the artboard's fidelity to `wireframe`. The same components turn gray, flat and square, so
switching back shows the finished look with nothing rewritten.

- `Placeholder` for pictures, `TextLines` for text that does not matter yet, `Block` for an area nobody
  has worked out, `Annotation` for how something behaves.
- Use real words for headings, buttons and navigation from the start. They are the design.
- Before going to full fidelity, replace each `TextLines` and `Block` with the real thing.

## Words

Plain, calm sentences in sentence case, with no exclamation marks. Use believable content: real-looking
names, amounts and dates that agree with each other across the screens.

## Avoid

- Cards inside cards. Use a `Separator`, space, or an `ItemGroup`.
- A row of three identical cards with an icon each, unless there really are three equal things.
- Everything centered. Center an empty state or a short first line; align the rest to the start.
- Gradients, frosted panels, glows, and thick colored edges on boxes.
- An icon on every label. Icons are for navigation, for actions that repeat, and for states.
