// Several artboards at once, what goes along with a copy, and words in rows that a loop draws.
import { expect, type Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { test, type Engine } from './engine';

const ROWS = `import { Button, Field, FieldLabel, Input, Nav, NavItem, Stack, Table, TableBody, TableCell, TableRow } from '@kit';
const rules = [
  { id: 'a', rule: 'Quiet after ten', who: 'Everyone' },
  { id: 'b', rule: 'Boots off', who: 'Guests' },
];
export default function Rules() {
  return (
    <Stack gap={4}>
      <Nav aria-label="Main">
        <NavItem icon="calendar" badge="2">My nights</NavItem>
        <NavItem icon="users">My party</NavItem>
      </Nav>
      <Table>
        <TableBody>
          {rules.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.rule}</TableCell>
              <TableCell>{r.who}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Field>
        <FieldLabel optional>Why now?</FieldLabel>
        <Input placeholder="Reason" />
      </Field>
      <Stack direction="row" gap={2}>
        <Button data-dc-id="back">Back</Button>
        <Button data-dc-id="go-on" variant="secondary">Go on</Button>
      </Stack>
    </Stack>
  );
}
`;

/** Three artboards beside each other, the first with `source`, in full view. */
async function make(engine: Engine, canvas: Canvas, page: Page, source = ROWS) {
  await engine.call('add_artboard', {
    artboards: ['Rules', 'Next', 'Last'].map((name, i) => ({
      name,
      x: 4000 + i * 800,
      y: 0,
      width: 700,
      height: 560,
      ...(i === 0 ? { source } : {}),
    })),
  });
  await expect(page.locator('iframe[title="Rules"]')).toBeAttached();
  await canvas.layers.getByRole('treeitem', { name: 'Rules', exact: true }).click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(500);
}
const wide = async (canvas: Canvas, page: Page) => {
  await canvas.layers.getByRole('treeitem', { name: 'Rules', exact: true }).click();
  await canvas.layers
    .getByRole('treeitem', { name: 'Last', exact: true })
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
};
const flows = (engine: Engine) =>
  (engine.manifest().flows ?? []) as {
    id: string;
    from: { artboard: string; element?: string };
    to: string;
  }[];
const boards = (engine: Engine) => engine.manifest().artboards as { id: string; name: string }[];

test('Shift and a press pick several artboards, which can be asked about together', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await wide(canvas, page);
  const picked = () => canvas.layers.locator('[role=treeitem][aria-selected=true]').allInnerTexts();
  const count = async () => (await picked()).length;
  await canvas.label('Rules').click();
  await canvas.label('Next').click({ modifiers: ['Shift'] });
  await expect.poll(count).toBe(2);
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await canvas.at('Last', 350, 540)));
  await expect.poll(count).toBe(3);
  // Once more takes it out.
  await page.mouse.click(...(await canvas.at('Next', 350, 540)));
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await picked()).join()).toMatch(/Rules.*Last/s);
  expect(await count()).toBe(2);

  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar.getByRole('button', { name: 'Comment' })).toBeVisible();
  await canvas.label('Rules').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /Ask AI/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+a');
  const card = page.locator('.dz-thread');
  await expect(card).toContainText('2 artboards');
  await page.keyboard.type('Make these consistent');
  await page.keyboard.press('Control+Enter');
  await expect(card.getByText('Make these consistent')).toBeVisible();
  await expect
    .poll(async () => {
      const said = JSON.parse(await engine.call('get_feedback', {})) as {
        structuredContent: { requests: { artboards?: { artboard: string }[] }[] };
      };
      const { requests } = said.structuredContent;
      return requests.map((r) => r.artboards?.map((a) => a.artboard));
    })
    .toContainEqual(['rules', 'last']);
});

test('copies of an artboard and of a button keep their links', async ({ engine, canvas, page }) => {
  await make(engine, canvas, page);
  const link = (from: { from: string; element?: string }, to: string) =>
    engine.call('link', { links: [{ ...from, to }] });
  await link({ from: 'rules', element: 'go-on' }, 'next');
  await link({ from: 'next' }, 'rules');
  await expect.poll(() => flows(engine).filter((f) => f.to === 'next').length).toBe(1);
  await wide(canvas, page);
  await canvas.label('Rules').click();
  await page.keyboard.press('Control+d');
  const from = (id: string) => flows(engine).filter((f) => f.from.artboard === id);
  await expect
    .poll(() => from('rules-2').map((f) => [f.from.element, f.to]))
    .toEqual([['go-on', 'next']]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => from('rules-2').length).toBe(0);
  // Of two that lead to each other, the copies do too.
  await canvas.label('Rules').click();
  await canvas.label('Next').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => from('next-2').map((f) => f.to)).toEqual(['rules-2']);
  expect(from('rules-2').map((f) => f.to)).toEqual(['next-2']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => boards(engine).some((b) => b.id === 'next-2')).toBe(false);

  // A button alone, in one step to undo, also through the clipboard.
  const button = canvas.frame('Rules').getByRole('button', { name: 'Go on' });
  const pick = async () => {
    const [x, y] = await button.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [b.x + b.width / 2, b.y + 4];
    });
    await page.keyboard.down('Control');
    await page.mouse.click(...(await canvas.at('Rules', x!, y!)));
    await page.keyboard.up('Control');
  };
  for (const keys of [['Control+d'], ['Control+c', 'Control+v']]) {
    await pick();
    for (const key of keys) await page.keyboard.press(key);
    await expect(button).toHaveCount(2);
    await expect.poll(() => from('rules').map((f) => f.to)).toEqual(['next', 'next']);
    const [a, b] = from('rules').map((f) => f.from.element);
    expect(a).not.toBe(b);
    for (const id of [a, b]) expect(engine.source('rules')).toContain(`data-dc-id="${id}"`);
    await page.keyboard.press('Control+z');
    await expect(button).toHaveCount(1);
    await expect.poll(() => from('rules').length).toBe(1);
  }
});

test('what is cut goes back where it was', async ({ engine, canvas, page }) => {
  await make(engine, canvas, page);
  await engine.call('link', { links: [{ from: 'rules', element: 'back', to: 'next' }] });
  await expect.poll(() => flows(engine).some((f) => f.from.element === 'back')).toBe(true);
  const names = () => canvas.frame('Rules').getByRole('button').allInnerTexts();
  const order = () => names().then((all) => all.filter((n) => /Back|Go on/.test(n)));
  expect(await order()).toEqual(['Back', 'Go on']);
  const back = canvas.frame('Rules').getByRole('button', { name: 'Back' });
  const width = await back.evaluate((el) => el.getBoundingClientRect().width);
  const [x, y] = await back.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [b.x + b.width / 2, b.y + 4];
  });
  await page.keyboard.down('Control');
  await page.mouse.click(...(await canvas.at('Rules', x!, y!)));
  await page.keyboard.up('Control');
  await page.keyboard.press('Control+x');
  await expect.poll(order).toEqual(['Go on']);
  await page.keyboard.press('Control+v');
  await expect.poll(order).toEqual(['Back', 'Go on']);
  expect(await back.evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(width, 0);
  // It has its one link still.
  expect(flows(engine).filter((f) => f.from.artboard === 'rules')).toHaveLength(1);
});

test('a badge and “Optional” stay out of the words that are typed', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  const frame = canvas.frame('Rules');
  const open = async (words: string) => {
    const [x, y] = await frame
      .getByText(words, { exact: false })
      .first()
      .evaluate((el) => {
        const b = el.getBoundingClientRect();
        return [b.x + 12, b.y + b.height / 2];
      });
    await page.keyboard.down('Control');
    await page.mouse.click(...(await canvas.at('Rules', x!, y!)));
    await page.keyboard.up('Control');
    await page.keyboard.press('Enter');
    await expect(frame.locator('[data-dc-retyping]')).toBeFocused();
  };
  await open('My nights');
  await expect(frame.locator('[data-dc-retyping]')).toHaveText('My nights');
  await expect(frame.locator('.k-nav-item, nav a, nav button').first()).toContainText('2');
  await page.keyboard.press('End');
  await page.keyboard.type(' out');
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('rules')).toContain('>My nights out</NavItem>');
  await open('Why now?');
  await expect(frame.locator('[data-dc-retyping]')).toHaveText('Why now?');
  await page.keyboard.press('End');
  await page.keyboard.type(' Or later');
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('rules')).toContain('>Why now? Or later</FieldLabel>');
});

test('words in a repeated row have the settings of text, and go the way they go', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  const cells = canvas.frame('Rules').locator('td');
  const press = async (i: number) => {
    const [x, y] = await cells.nth(i).evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [b.x + 20, b.y + b.height / 2];
    });
    await page.keyboard.down('Control');
    await page.mouse.click(...(await canvas.at('Rules', x!, y!)));
    await page.keyboard.up('Control');
  };
  await press(2);
  await expect(canvas.properties.getByRole('group', { name: 'Text alignment' })).toBeVisible();
  await page.keyboard.press('Control+b');
  await expect(cells.nth(0)).toHaveCSS('font-weight', /^[67]00$/);
  await expect(cells.nth(2)).toHaveCSS('font-weight', /^[67]00$/);
  await page.keyboard.press('Enter');
  await expect(canvas.frame('Rules').locator('[data-dc-retyping]')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('בלי נעליים? (2)');
  await expect(cells.nth(2)).toHaveCSS('direction', 'rtl');
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('rules')).toContain('dir="auto"');
  await expect(cells.nth(2)).toHaveCSS('direction', 'rtl');
  await expect(cells.nth(0)).toHaveCSS('direction', 'ltr');
  await expect(canvas.properties.getByRole('group', { name: 'Direction' })).toBeVisible();
});

test('a group takes the place of its topmost element', async ({ engine, canvas, page }) => {
  await make(
    engine,
    canvas,
    page,
    `export default function Poster() {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div style={{ position: 'absolute', left: 30, top: 40, width: 120, height: 120, background: 'blue' }} />
      <div style={{ position: 'absolute', left: 200, top: 40, width: 340, height: 200, background: 'gray' }} />
      <h1 style={{ position: 'absolute', left: 230, top: 90, margin: 0, fontSize: 40, width: 280 }}>Twelve huts</h1>
    </div>
  );
}
`,
  );
  const onTop = () =>
    canvas
      .frame('Rules')
      .getByRole('heading')
      .evaluate((h) => {
        const b = h.getBoundingClientRect();
        return document.elementsFromPoint(b.x + 20, b.y + 20)[0]?.textContent;
      });
  // The topmost first, which makes no difference.
  await page.mouse.click(...(await canvas.at('Rules', 260, 115)));
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await canvas.at('Rules', 80, 100)));
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+g');
  const code = () => engine.source('rules').replace(/\s+/g, ' ');
  await expect.poll(code).toMatch(/gray[^]*blue[^]*Twelve huts/);
  await expect.poll(onTop).toBe('Twelve huts');
  await page.keyboard.press('Control+Shift+g');
  await page.waitForTimeout(500);
  expect(code()).toMatch(/gray[^]*blue[^]*Twelve huts/);
  expect(await onTop()).toBe('Twelve huts');
});

test('that a layer repeats is said where there is room for the word, and never cut', async ({
  canvas,
  engine,
  page,
}) => {
  const deep = (n: number, inner: string): string =>
    n ? `<div>${deep(n - 1, inner)}</div>` : inner;
  const row = `{['a', 'b'].map((x) => <section key={x}><b>Day</b><i>Night</i></section>)}`;
  const source = `export default function Rows() { return <main><nav>${row}</nav>${deep(6, row)}</main>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Rows', id: 'rows', source }] });
  await canvas.frame('Rows').getByText('Day').last().waitFor();
  await canvas.label('Rows').click();
  await page.keyboard.press('Escape');
  const word = page.locator('.dz-layers .dz-layer-kind', { hasText: 'repeats' });
  const folds = page.locator('.dz-layers .dz-fold:not([data-open]):has(svg)');
  await page.getByRole('treeitem', { name: 'Rows' }).locator('.dz-fold').click();
  await expect(async () => {
    if (await folds.count()) await folds.last().click({ timeout: 500 });
    await expect(word).toHaveCount(2, { timeout: 200 });
  }).toPass();
  const shown = await word.evaluateAll((all) =>
    all.map((el) => {
      const at = el.getBoundingClientRect();
      const said = el.parentElement!.getBoundingClientRect();
      if (at.top >= said.bottom) return 'left out';
      return at.right <= said.right + 0.5 && el.scrollWidth <= el.clientWidth + 1 ? 'whole' : 'cut';
    }),
  );
  expect(shown).toEqual(['whole', 'left out']);
});

test('several artboards move from inside one of them, and a press there picks what it is on', async ({
  canvas,
  engine,
  page,
}) => {
  const source = `import { Button, Stack } from '@kit';
export default function S() { return <Stack gap={4} padding={5}><h1>Words</h1><Button>Go on</Button></Stack>; }`;
  await engine.call('add_artboard', {
    artboards: ['Left', 'Right'].map((name, i) => ({
      ...{ name, id: name.toLowerCase(), source, width: 400, height: 400 },
      ...{ x: 5000 + 500 * i, y: 0 },
    })),
  });
  await canvas.frame('Right').getByText('Words').waitFor();
  const both = async () => {
    await page.keyboard.press('Escape');
    await canvas.label('Left').click();
    await canvas.label('Right').click({ modifiers: ['Shift'] });
  };
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(400);
  await both();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  const xs = () =>
    ['left', 'right'].map(
      (id) =>
        (engine.manifest().artboards as { id: string; x: number }[]).find((a) => a.id === id)!.x,
    );
  // From a part with nothing on it, and from a button.
  for (const [x, y] of [
    [200, 330],
    [60, 100],
  ] as const) {
    await both();
    const before = xs();
    const [from, down] = await canvas.at('Left', x, y);
    await page.mouse.move(from, down);
    await page.mouse.down();
    await page.mouse.move(from + 40, down + 10, { steps: 4 });
    await page.mouse.move(from + 90, down + 10, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => xs()[0]! - before[0]!).toBeGreaterThan(50);
    expect(xs()[1]! - xs()[0]!).toBe(500);
    await page.keyboard.press('Control+z');
    await expect.poll(xs).toEqual(before);
  }
  await both();
  await page.mouse.click(...(await canvas.at('Left', 60, 40)));
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.properties.getByRole('heading', { level: 2 }).first()).toHaveText(
    'Heading 1',
  );
});

test('a button dropped just under another one with an icon goes after it', async ({
  canvas,
  engine,
  page,
}) => {
  const source = `import { Button, Icon, Row } from '@kit';
export default function S() { return <Row><Button>Print</Button><Button><Icon name="plus" />Enter</Button></Row>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Acts', id: 'acts', source }] });
  await canvas.frame('Acts').getByText('Enter').waitFor();
  await canvas.label('Acts').click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  const icon = canvas.frame('Acts').locator('svg').first();
  await icon.waitFor();
  const at = (await icon.boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await page.keyboard.up('Control');
  const row = (name: string) => page.getByRole('treeitem', { name }).last();
  await expect(row('Plus')).toBeVisible();
  const code = () => engine.source('acts').replace(/\s+/g, ' ');
  // Also on what is in it, at the top and at the bottom of that.
  for (const [name, down] of [
    ['Enter', 22],
    ['Plus', 5],
    ['Plus', 22],
  ] as const) {
    const print = (await row('Print').boundingBox())!;
    const to = (await row(name).boundingBox())!;
    await page.mouse.move(print.x + 100, print.y + 12);
    await page.mouse.down();
    for (const y of [print.y + 24, to.y + 2, to.y + down])
      await page.mouse.move(print.x + 100, y, { steps: 3 });
    await page.mouse.up();
    await expect.poll(code).toMatch(/Enter ?<\/Button> ?<Button>Print<\/Button>/);
    await page.keyboard.press('Control+z');
    await expect.poll(code).toMatch(/<Row> ?<Button>Print<\/Button>/);
    await expect(row('Print')).toBeVisible();
  }
});

test('a button goes into a group of buttons from the layers', async ({ canvas, engine, page }) => {
  const source = `import { Button, ButtonGroup, Row } from '@kit';
export default function S() { return <Row><ButtonGroup><Button>One</Button></ButtonGroup><Button>Two</Button></Row>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Acts', id: 'acts', source }] });
  const two = canvas.frame('Acts').getByText('Two');
  await two.waitFor();
  await canvas.label('Acts').click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  const at = (await two.boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  const row = page.getByRole('treeitem', { name: 'Two' });
  await row.focus();
  await row.press('Alt+ArrowRight');
  await expect
    .poll(() => engine.source('acts').replace(/\s+/g, ' '))
    .toMatch(/<Button>Two<\/Button> ?<\/ButtonGroup>/);
});

test('a dialog that is inserted is framed where it is seen, and called what it is', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await page.keyboard.press('i');
  await page.keyboard.type('Dialog');
  await page
    .getByRole('dialog', { name: 'Insert' })
    .getByRole('button', { name: 'Dialog', exact: true })
    .click();
  const dialog = canvas.frame('Rules').getByRole('dialog');
  await expect(dialog).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await expect(panel.getByRole('heading', { name: 'Dialog', exact: true })).toBeVisible();
  const far = async () => {
    const [a, b] = [(await dialog.boundingBox())!, (await canvas.picked.boundingBox())!];
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width));
  };
  await expect.poll(far).toBeLessThan(4);
  const bar = (await page.getByRole('toolbar', { name: 'Selection' }).boundingBox())!;
  const at = (await dialog.boundingBox())!;
  expect(bar.y >= at.y + at.height || bar.y + bar.height <= at.y).toBe(true);
});

test('a card with an open dialog in it is still framed as a card', async ({
  engine,
  canvas,
  page,
}) => {
  const source = `import { Card, Dialog, DialogContent, DialogTitle, Stack } from '@kit';
const Settings = () => (
  <Card style={{ width: 300, height: 90 }}>
    <Dialog defaultOpen><DialogContent><DialogTitle>Leave?</DialogTitle></DialogContent></Dialog>
  </Card>
);
export default () => (
  <Stack><Settings data-dc-id="settings" /></Stack>
);
`;
  await make(engine, canvas, page, source);
  await expect(canvas.frame('Rules').getByRole('dialog')).toBeVisible();
  await canvas.layers.getByRole('treeitem', { name: 'Rules', exact: true }).press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { name: /Settings/ }).click();
  const card = canvas.frame('Rules').locator('.k-card');
  const far = async () => {
    const [a, b] = [(await card.boundingBox())!, (await canvas.picked.boundingBox())!];
    return Math.max(
      Math.abs(a.x - b.x),
      Math.abs(a.width - b.width),
      Math.abs(a.height - b.height),
    );
  };
  await expect.poll(far).toBeLessThan(4);
});
