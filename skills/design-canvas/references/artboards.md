# Writing artboards

An artboard is one React component that the person can also edit by hand. The rules below keep it that
way. An artboard that breaks them may still draw, but dragging and retyping can stop working on it.

## The file

```tsx
import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Row,
  Stack,
} from '@kit';

export default function ReviewRequest() {
  return (
    <Stack gap={5} padding={6}>
      <Card>
        <CardHeader>
          <CardTitle>Team offsite, Leeds</CardTitle>
          <CardAction>
            <Badge>Due today</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>£1,240.00 from Priya Raman</CardContent>
      </Card>
      <Row gap={2} justify="end">
        <Button variant="secondary">Ask a question</Button>
        <Button>Approve request</Button>
      </Row>
    </Stack>
  );
}
```

- **One default export**, a component named for the artboard. It takes no props, apart from the values of
  its tweaks and its `sample`.
- **Keep `export const tweaks` and the props that go with it** when an artboard has them. They are the
  sliders and switches the person tunes it with, and `canvas.json` holds the values they chose. Use
  each prop as it comes, never only as the first value of a `useState`, which later changes pass by.
- **Import from `@kit`**, from `react`, pictures from `../assets/`, and the app's own components from
  `@repo/`. Nothing else is available but the libraries for motion and 3D in `motion-and-media.md`, and
  nothing is fetched from the network. `@kit` is whichever kit the design uses.
- **Use the app's own component when it has one**, instead of drawing it again. `find_components` finds
  them, and gives the `import` line for each and the app's stylesheets. Import the component, and never
  copy its code into the artboard. If it looks bare, import the app's stylesheet too.
- **Style through props first**, and with a token such as `var(--color-surface)` when no prop does it.
- **Check names and props in the kit's `components/catalog.json`** before you use a component. It has an
  example of each. A component that you remember from another library may differ here.
- **Read the kit's `guide.md`** once in a session, and `rules.json` when a check complains.

## Layout

- Lay out with `Stack`, `Row` and `Grid`. Set `gap`, `padding`, `align` and `justify` on them. Space is a
  step on the kit's scale, from 0 to 8, not a number of pixels.
- Space belongs to the parent. Do not put margins on children, because then a drag cannot reorder them
  cleanly.
- Free placement is for visuals, such as a poster. On a screen, everything sits in the flow.
- The artboard's size is in `canvas.json`. Fill it, and do not set it again in the component.

## Keep it easy to edit by hand

- **Write text as plain text in the JSX**, so that a double click can change it. Text built from pieces,
  such as `{count + ' requests'}`, cannot be retyped on the canvas.
- **Keep sample data as plain literals in the artboard's file**: the rows of a chart, `new Date(2030, 4, 14)`,
  and lists that a `map` shows with `{row.name}`. The person can then change them by hand. What a function or a
  filter makes of them cannot be.
- **Write repeated items out** when there are up to about five and each may change by hand. Use a `map`
  over sample data for a long table or list.
- **Show little and far too much with `samples`**, not with more artboards. Export two to four sets by
  name, the everyday one first, and take the chosen one as a prop:
  `export const samples = { few: [...], many: [...] }` and `function Inbox({ sample = samples.few })`.
  The person switches between them on the canvas.
- **Name parts for what they are.** The layers list shows these names, so a component called
  `RequestDetails` helps the person, and `Section2` does not.
- **Keep one artboard under about 200 lines.** Past that, the screen usually holds too much.
- **Keep a `data-dc-id` that is already there.** The canvas writes one when a flow or a comment points at
  the element. You do not need to add them yourself.
- **Go from screen to screen with `link`**, not with code. It ties a button to the artboard it opens.
  The person plays the flow with the Play button above an artboard.
- **Keep behaviour small**: `useState` for a tab, a menu or a filter is fine. Do not build the app.

## When a write is refused

The answer says why. Read the source again if you are not sure what is there, fix the cause and send it
once more.

A mistake in the code itself does not refuse the write. The answer lists it under `errors`, with its
line, and the artboard does not draw until it is fixed. Fix the cause. Do not remove a part of the design
to make an error go away, unless you say so.
