// Words that go from right to left, and what stays where it is while somebody types.
import { existsSync, readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { fromReview } from './bar';
import { test } from './engine';

const ARABIC = 'الجولة مفتوحة يوم السبت.';

test('words that are typed go the way that their language does', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [{ name: 'Tour', kind: 'visual', x: 3000, y: 0, width: 600, height: 400 }],
  });
  await page.locator('iframe[title="Tour"]').waitFor();
  await page.keyboard.press('Control+0');
  await canvas.label('Tour').click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  const code = () => engine.source('tour');
  await page.keyboard.press('t');
  await page.mouse.click(...(await canvas.at('Tour', 100, 100)));
  const words = canvas.frame('Tour').locator('p');
  await expect(words).toBeFocused();
  await page.keyboard.type(ARABIC, { delay: 20 });
  const open = async () => page.mouse.dblclick(...(await canvas.at('Tour', 150, 98)));
  // Already while they are typed.
  await expect(words).toHaveCSS('direction', 'rtl');
  await page.keyboard.press('Escape');
  await expect.poll(code).toMatch(/<p[^>]*dir="rtl"/);
  await expect(words).toHaveText(ARABIC);
  await expect(words).toHaveCSS('direction', 'rtl');

  // It can be chosen too, and one step takes that back.
  const choice = canvas.properties.getByRole('group', { name: 'Direction' });
  await expect(choice.getByRole('button', { name: 'Right to left' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await choice.getByRole('button', { name: 'Left to right' }).click();
  await expect.poll(code).toMatch(/<p[^>]*dir="ltr"/);
  await expect(words).toHaveCSS('direction', 'ltr');
  // Whoever chose it against the words keeps it.
  await open();
  await expect(words).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' الأحد');
  await page.keyboard.press('Escape');
  await expect.poll(code).toContain('الأحد');
  expect(code()).toMatch(/<p[^>]*dir="ltr"/);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(code).toMatch(/<p[^>]*dir="rtl"/);

  // In another language they turn back.
  await open();
  await expect(words).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Open on Saturday');
  await page.keyboard.press('Escape');
  await expect.poll(code).toContain('Open on Saturday');
  await expect.poll(code).not.toContain('dir=');
  await expect(words).toHaveCSS('direction', 'ltr');
  await expect(choice).toHaveCount(0);

  // Also when the page closes before they are written.
  await open();
  await expect(words).toBeFocused();
  await page.keyboard.press('Control+a');
  // The page's own edits get no answer, so only what it sends when it closes can write them. Nobody closes a
  // page within the few milliseconds that the last letter needs to get from the artboard's frame to the page.
  await page.route(/\/edit\b/, () => {});
  await page.keyboard.type(ARABIC, { delay: 20 });
  await page.waitForTimeout(150);
  expect(code()).toContain('Open on Saturday');
  await page.reload();
  await expect.poll(code).toContain(ARABIC);
  await expect.poll(code).toMatch(/<p[^>]*dir="rtl"/);
});

test('a comment that is being typed stays where it is when Claude suggests something', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  await canvas.frame('Inbox').getByText('Maya Okafor').click();
  await page.keyboard.press('Alt+Shift+a');
  const card = page.locator('.dz-thread');
  await page.keyboard.type('Say who asked');
  await page.keyboard.press('Control+Enter');
  await expect(card.getByText('Say who asked')).toBeVisible();
  await expect(card.getByRole('textbox')).toBeFocused();
  await page.keyboard.type('And when');
  const before = (await card.boundingBox())!;
  await engine.call('propose_edit', {
    artboard: 'inbox',
    find: 'Approve all',
    replace: 'Approve these',
    reason: 'Says which.',
    mode: 'suggest',
  });
  const suggestion = page.locator('.dz-suggestion');
  await expect(suggestion).toBeVisible();
  await page.waitForTimeout(400);
  const after = (await card.boundingBox())!;
  expect([after.x, after.y]).toEqual([before.x, before.y]);
  await expect(card.locator('textarea')).toHaveValue('And when');
  // Once it is sent, nobody types in it and it can make room again.
  await page.keyboard.press('Control+Enter');
  await expect(card.getByText('And when')).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [(await card.boundingBox())!, (await suggestion.boundingBox())!];
      return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      );
    })
    .toBe(false);
  // The person can still move the canvas under it.
  const last = (await card.boundingBox())!;
  await page.mouse.move(400, 700);
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => (await card.boundingBox())!.y).not.toBe(last.y);
});

test('a double click on the name of an artboard in the layers renames it', async ({
  engine,
  canvas,
  page,
}) => {
  const row = canvas.layers.getByRole('treeitem', { name: 'Launch poster' });
  const wide = async () => (await page.locator('iframe[title="Inbox"]').boundingBox())!.width;
  const before = await wide();
  await row.locator('.dz-layer-name').dblclick();
  await expect(page.getByRole('textbox', { name: 'Artboard name' })).toBeFocused();
  await page.keyboard.type('Inspections');
  await page.keyboard.press('Enter');
  const named = () => (engine.manifest().artboards as { name: string }[]).map((a) => a.name);
  await expect.poll(named).toContain('Inspections');
  expect(await wide()).toBe(before);
  // Emptied, it keeps its name, and so does Escape.
  const now = canvas.layers.getByRole('treeitem', { name: 'Inspections' });
  await expect(now).toBeFocused();
  for (const keys of [
    ['Backspace', 'Enter'],
    ['x', 'Escape'],
  ]) {
    await page.keyboard.press('F2');
    for (const key of keys) await page.keyboard.press(key);
    await expect(page.getByRole('textbox', { name: 'Artboard name' })).toHaveCount(0);
  }
  expect(named()).toContain('Inspections');
  // Left without a letter typed, it writes nothing over a name that it got meanwhile.
  await page.keyboard.press('F2');
  await expect(page.getByRole('textbox', { name: 'Artboard name' })).toBeFocused();
  await engine.call('update_artboard', { artboard: 'poster', name: 'Checks' });
  await expect.poll(named).toContain('Checks');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(named()).toContain('Checks');
  const later = canvas.layers.getByRole('treeitem', { name: 'Checks' });
  // Its icon shows it whole.
  await later.locator('svg').last().dblclick();
  await expect.poll(wide).not.toBe(before);
});

test('what a person decides is not signed by Claude, whatever git calls them', async ({
  engine,
  canvas,
  page,
}) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  const me = await page.waitForFunction(async () => (await fetch('/api/design/me')).json());
  expect(((await me.jsonValue()) as { name: string }).name).not.toMatch(/^claude$/i);
  await page.route('**/api/design/me', (route) => route.fulfill({ json: { name: 'Someone' } }));
  await page.reload();
  await fromReview(page, 'Decisions');
  const field = page.getByLabel('Record a decision');
  await field.fill('One column on phones');
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.locator('.dz-review-log')).toContainText('You, just now');
  const kept = engine.at('designs/approvals/review.json');
  await expect.poll(() => existsSync(kept) && readFileSync(kept, 'utf8')).toContain('"Someone"');
});

test('the name of an artboard starts at the edge of the panel, whichever way it goes', async ({
  engine,
  canvas,
}) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  await engine.call('update_artboard', {
    path: 'designs/approvals',
    artboard: 'inbox',
    name: 'الجولة',
  });
  await canvas.label('الجولة').click();
  const heading = canvas.properties.getByRole('heading', { name: 'الجولة' });
  await expect(heading).toBeVisible();
  const [name, panel] = await heading.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [range.getBoundingClientRect().x, el.getBoundingClientRect().x];
  });
  expect(name! - panel!).toBeLessThan(20);
});

test('what is dragged or moved goes to the side it is on', async ({ engine, canvas, page }) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Row',
        width: 600,
        height: 300,
        source: `import { Button, Row, Screen } from '@kit';

export default function Buttons() {
  return (
    <Screen dir="rtl" style={{ padding: 40 }}>
      <Row gap={3}><Button>Alpha</Button><Button>Beta</Button><Button>Gamma</Button></Row>
    </Screen>
  );
}
`,
      },
    ],
  });
  const frame = canvas.frame('Row');
  await frame.getByText('Alpha').waitFor();
  await canvas.label('Row').click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  const order = () =>
    (engine.source('row').match(/<Button>\w+/g) ?? []).join().replace(/<Button>/g, '');
  const box = async (name: string) => (await frame.getByRole('button', { name }).boundingBox())!;

  // The first one is on the right.
  const [alpha, beta] = [await box('Alpha'), await box('Beta')];
  expect(alpha.x).toBeGreaterThan(beta.x);
  await page.mouse.move(beta.x + beta.width / 2, beta.y + beta.height / 2);
  await page.mouse.down();
  await page.mouse.move(beta.x + beta.width / 2 + 10, beta.y + beta.height / 2, { steps: 3 });
  await page.mouse.move(alpha.x + alpha.width - 3, alpha.y + alpha.height / 2, { steps: 8 });
  const line = (await page.locator('.dz-drop').boundingBox())!;
  expect(line.x).toBeGreaterThan(alpha.x + alpha.width - 1);
  await page.mouse.up();
  await expect.poll(order).toBe('Beta,Alpha,Gamma');

  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(order).toBe('Alpha,Beta,Gamma');
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(order).toBe('Beta,Alpha,Gamma');

  // The menu goes by the order, and shows the key that does the same.
  await page.locator('.dz-floating').getByRole('button', { name: 'More', exact: true }).click();
  const back = page.getByRole('menuitem', { name: 'Move on one place' });
  await expect(back).toContainText('Alt←');
  await back.click();
  await expect.poll(order).toBe('Alpha,Beta,Gamma');
});

test('the parts of the kit go from right to left with the screen they are on', async ({
  engine,
  canvas,
}) => {
  const source = `import { Calendar, Pagination, Screen, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Tabs, TabsList, TabsTrigger } from '@kit';
export default () => (
  <Screen dir="rtl">
    <Switch defaultChecked aria-label="الأسماء" />
    <Tabs defaultValue="a"><TabsList><TabsTrigger value="a">اليوم</TabsTrigger><TabsTrigger value="b">غداً</TabsTrigger></TabsList></Tabs>
    <Select defaultValue="a"><SelectTrigger aria-label="القاعة"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">الأولى</SelectItem></SelectContent></Select>
    <Pagination page={2} pages={8} />
    <Calendar />
  </Screen>
);
`;
  await engine.call('add_artboard', {
    artboards: [{ name: 'Parts', kind: 'screen', x: 4000, y: 0, width: 600, height: 800, source }],
  });
  const on = canvas.frame('Parts');
  const left = (what: string) =>
    on.locator(what).evaluate((el) => Math.round(el.getBoundingClientRect().left));
  await expect(on.getByRole('tab', { name: 'غداً' })).toBeAttached();
  expect(await left('[role=tab]:nth-child(1)')).toBeGreaterThan(
    await left('[role=tab]:nth-child(2)'),
  );
  // On, the thumb is at the far end inside the switch, which is the left.
  const thumb = (await left('.k-switch-thumb')) - (await left('.k-switch'));
  expect(thumb).toBeGreaterThanOrEqual(1);
  expect(thumb).toBeLessThan(6);
  expect(await left('[role=combobox] svg')).toBeLessThan(100);
  const back = (name: string) => on.getByRole('button', { name }).first();
  const x = async (name: string) => (await back(name).boundingBox())!.x;
  expect(await x('Previous page')).toBeGreaterThan(await x('Next page'));
  const title = on.locator('.k-calendar-title');
  expect((await title.boundingBox())!.x).toBeGreaterThan(
    (await on.locator('.k-calendar-nav').boundingBox())!.x + 20,
  );
});
