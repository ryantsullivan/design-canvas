import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Canvas } from './canvas';

const flows = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap('flows').values()].map(
    (f) => JSON.parse(f as string) as Record<string, unknown> & { from: { element?: string } },
  );
const label = (canvas: Canvas, name: RegExp) => canvas.page.getByRole('button', { name });

test('a link is drawn from an element to an artboard, changed, and taken away', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Shift+L');
  await canvas.click('Inbox', 770, 50);
  await expect(canvas.picked).toHaveCount(1);
  const port = (await page.locator('.dz-port').boundingBox())!;
  await page.mouse.move(port.x + 7, port.y + 7);
  await page.mouse.down();
  const [x, y] = await canvas.at('Inbox, phone', 200, 300);
  await page.mouse.move(x - 40, y, { steps: 4 });
  await page.mouse.move(x, y);
  await expect(page.locator('.dz-target')).toHaveCount(1);
  await page.mouse.up();

  const link = label(canvas, /^Link from “Filter” on Inbox to Inbox, phone: Click, instant$/);
  await expect(link).toHaveAttribute('aria-pressed', 'true');
  expect(flows(canvas)).toMatchObject([
    { from: { artboard: 'inbox' }, to: 'inbox-phone', trigger: 'click', transition: 'instant' },
  ]);
  // The id is in the code, so the link stays on its element through later edits.
  expect(canvas.source('inbox')).toContain(`data-dc-id="${flows(canvas)[0]!.from.element}"`);

  await canvas.choose('Moves', 'Push');
  await canvas.choose('On', 'Hover');
  await expect.poll(() => flows(canvas)).toMatchObject([{ trigger: 'hover', transition: 'push' }]);

  // Its end goes to another artboard.
  const end = (await page.locator('.dz-link-end').boundingBox())!;
  // A little beside it is near enough.
  await page.mouse.move(end.x + 7, end.y + 17);
  await page.mouse.down();
  await page.mouse.move(...(await canvas.at('Launch poster', 300, 100)), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => flows(canvas)).toMatchObject([{ to: 'poster', trigger: 'hover' }]);

  await page.keyboard.press('Delete');
  await expect.poll(() => flows(canvas)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => flows(canvas)).toMatchObject([{ to: 'poster' }]);
});

test('links are made and followed from the properties, with no drag', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  const section = canvas.properties.getByRole('region', { name: 'Links' });
  await canvas.choose('Opens', 'Inbox, phone', section);
  await expect.poll(() => flows(canvas)).toMatchObject([{ id: 'inbox-to-inbox-phone' }]);
  // The keyboard goes on with the link that was made.
  await expect(section.locator('.dz-link-fields :focus')).toHaveCount(1);
  await canvas.choose('On', 'After a delay', section);
  const delay = section.getByRole('textbox', { name: 'Delay in milliseconds' });
  await delay.fill('300');
  await delay.press('Enter');
  await expect.poll(() => flows(canvas)).toMatchObject([{ trigger: 'delay', delay: 300 }]);
  // A second one cannot wait too.
  await canvas.choose('Also opens', 'Launch poster', section);
  await expect.poll(() => flows(canvas)).toHaveLength(2);
  const second = section.getByRole('group', { name: 'Link to Launch poster' });
  await canvas.field('On', second).click();
  await expect(page.getByRole('menuitemradio', { name: 'Click' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'After a delay' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await second.getByRole('button', { name: 'Remove the link to Launch poster' }).click();
  await expect.poll(() => flows(canvas)).toHaveLength(1);

  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-playbar-name')).toHaveText('Inbox, phone');
});

test('with the links in view, the keyboard goes on with a link made in the properties', async ({
  canvas,
}) => {
  await canvas.view('Links');
  await canvas.click('Inbox', 770, 50);
  const section = canvas.properties.getByRole('region', { name: 'Links' });
  await canvas.choose('Opens', 'Inbox, phone', section);
  await expect.poll(() => flows(canvas)).toHaveLength(1);
  await expect(section.locator('.dz-link-fields :focus')).toHaveCount(1);
});

test('links show and hide, and the keyboard picks one', async ({ canvas, page }) => {
  canvas.link('inbox#n0.0.1.0', 'inbox-phone', { transition: 'push' });
  canvas.link('inbox-phone', 'inbox', { transition: 'push' });
  await expect(page.locator('.dz-links')).toHaveCount(0);
  await canvas.view('Links');
  await expect(page.locator('.dz-link-label')).toHaveCount(2);
  const back = label(canvas, /^Link from Inbox, phone to Inbox/);
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(canvas.properties.getByRole('heading', { name: 'Link', exact: true })).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .include('.dz-body')
    .exclude('iframe')
    .analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(back).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Shift+L');
  await expect(page.locator('.dz-links')).toHaveCount(0);
});

test('a link dropped on nothing makes nothing', async ({ canvas, page }) => {
  await page.keyboard.press('Shift+L');
  await canvas.label('Inbox').click();
  const port = (await page.locator('.dz-port').boundingBox())!;
  await page.mouse.move(port.x + 7, port.y + 7);
  await page.mouse.down();
  await page.mouse.move(...(await canvas.at('Inbox', 400, 500)), { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.dz-target')).toHaveCount(0);
  expect(flows(canvas)).toEqual([]);
});

test('on a link, Space pans, a double click types nothing, and a field is saved first', async ({
  canvas,
  page,
}) => {
  canvas.link('poster', 'inbox-phone');
  await page.keyboard.press('Shift+L');
  const label = page.locator('.dz-link-label');
  const place = async () => (await label.boundingBox())!;
  const { x, y, width, height } = await place();
  const middle = [x + width / 2, y + height / 2] as const;
  await page.locator('#dz-stage').focus();
  await page.keyboard.down(' ');
  await page.mouse.move(...middle);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 30, middle[1] + 20, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up(' ');
  expect((await place()).x).toBeCloseTo(x + 30, 0);

  await canvas.click('Launch poster', 100, 300);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await left.fill('60');
  await label.dblclick();
  await expect(label).toHaveAttribute('aria-pressed', 'true');
  await canvas.writes('poster', 'left: 60, top: 240');
});

test('a comment can be placed on a link without picking it', async ({ canvas, page }) => {
  canvas.link('poster', 'inbox-phone');
  await page.keyboard.press('Shift+L');
  const label = page.locator('.dz-link-label');
  const { x, y, width, height } = (await label.boundingBox())!;
  await page.keyboard.press('c');
  await page.mouse.click(x + width / 2, y + height / 2);
  await page.keyboard.type('Is this the way?');
  await expect(page.locator('textarea:focus')).toHaveValue('Is this the way?');
  await expect(label).toHaveAttribute('aria-pressed', 'false');
});

test('the Links view says how the first link is made, and keeps labels off the design', async ({
  canvas,
  page,
}) => {
  const says = page.locator('.dz-no-links');
  await page.keyboard.press('Shift+L');
  await expect(says).toContainText('Select a button or an artboard');
  await canvas.label('Inbox').click();
  await expect(says).toContainText('Drag the blue dot');
  await page.keyboard.press('Escape');
  canvas.link('inbox#n0.0.1.0', 'inbox-phone');
  canvas.link('inbox-phone', 'inbox');
  await expect(says).toHaveCount(0);
  const labels = page.locator('.dz-link-label');
  await expect(labels).toHaveCount(2);
  const [a, b] = await labels.all().then((all) => Promise.all(all.map((l) => l.boundingBox())));
  expect(Math.min(a!.width, a!.height, b!.width, b!.height)).toBeGreaterThanOrEqual(24);
  expect(a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y).toBe(true);
  // Its words show once somebody is at it.
  await labels.first().hover();
  await expect(labels.first()).toHaveText('Click, instant');
  await expect(labels.first().locator('span')).toBeVisible();
});

test('nothing under the bar of the selection is outlined while the pointer is on it', async ({
  canvas,
  page,
}) => {
  await canvas.click('Inbox', 770, 50);
  await expect(canvas.bar).toBeVisible();
  const box = (await canvas.bar.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // From all around it, so that it comes from something that is outlined.
  await page.mouse.move(...(await canvas.at('Inbox', 200, 300)));
  await expect(page.locator('.dz-hovered')).toHaveCount(1);
  await page.mouse.move(x, y, { steps: 5 });
  await expect(page.locator('.dz-hovered')).toHaveCount(0);
});

test('what a link opens is chosen from the artboards only', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  await page.getByRole('button', { name: /^Opens/ }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  const all = page.getByRole('menu').locator('[role^="menuitem"]');
  await expect(all).toHaveText(['Inbox, phone', 'Launch poster']);
  await expect(page.locator('[role^="menuitem"][aria-checked="true"]')).toHaveCount(0);
});

test('the marks of links keep off those of suggestions, from however far', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  const map = canvas.studio.doc.getMap('flows');
  const link = (id: string, from: string, to: string) =>
    map.set(id, JSON.stringify({ from: { artboard: from }, to, trigger: 'click' }));
  link('a', 'inbox', 'poster');
  link('b', 'poster', 'inbox-phone');
  link('c', 'inbox-phone', 'inbox');
  for (const id of ['inbox', 'poster', 'inbox-phone'])
    canvas.suggest(id, 'So.', (source) => source.replace('<h1', '<h1 data-new=""'));
  await page.keyboard.press('Shift+L');
  await expect(page.locator('.dz-link-label')).toHaveCount(3);
  await page.keyboard.press('Shift+1');
  let seen = 0;
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Control+-');
    await page.waitForTimeout(250);
    const boxes = (name: string) =>
      page.locator(name).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()));
    const [labels, marks] = [await boxes('.dz-link-label'), await boxes('.dz-suggestion-mark')];
    seen += marks.length;
    for (const a of labels)
      for (const b of marks)
        expect(
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          `at step ${i}: ${JSON.stringify([a, b])}`,
        ).toBe(true);
  }
  expect(seen).toBeGreaterThan(0);
});

test('a deleted element takes its link along, and undo brings both back', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Shift+L');
  await canvas.click('Inbox', 770, 50);
  const port = (await page.locator('.dz-port').boundingBox())!;
  await page.mouse.move(port.x + 7, port.y + 7);
  await page.mouse.down();
  await page.mouse.move(...(await canvas.at('Inbox, phone', 200, 300)), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => flows(canvas)).toHaveLength(1);
  await page.keyboard.press('Shift+L');
  await canvas.click('Inbox', 770, 50);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('inbox')).not.toContain('Filter');
  await expect.poll(() => flows(canvas)).toEqual([]);
  await page.keyboard.press('Control+z');
  await canvas.writes('inbox', 'Filter');
  await expect.poll(() => flows(canvas)).toHaveLength(1);
});
