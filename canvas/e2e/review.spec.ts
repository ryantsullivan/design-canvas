// How far the review of a design is, and the log of what was decided.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Canvas } from './canvas';
import { fromReview } from './bar';

const panel = (canvas: Canvas) => canvas.page.getByRole('complementary', { name: 'Decisions' });
/** Where it stands, beside the title. A draft says nothing. */
const state = (canvas: Canvas) => canvas.page.locator('.dc-bar-state');
const log = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap<string>('decisions').values()]
    .map((text) => JSON.parse(text) as Record<string, unknown>)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

test('a design goes from draft to approved, with who decided what', async ({ canvas, page }) => {
  await expect(state(canvas)).toHaveCount(0);
  await fromReview(page, 'Decisions');
  await expect(canvas.properties).toBeHidden();
  await expect(panel(canvas)).toContainText('Nothing is decided yet');
  await panel(canvas).getByRole('button', { name: 'In review' }).click();
  await expect(state(canvas)).toHaveText('In review');
  // In this design Claude changes things directly, whatever the state, until that is set otherwise.
  await expect(panel(canvas)).not.toContainText('The AI only suggests changes');
  canvas.studio.doc.getMap('canvas').set('mode', '"auto"');
  await expect(panel(canvas)).toContainText('The AI only suggests changes');
  const words = panel(canvas).getByLabel('Record a decision');
  await words.fill('Keep the filters');
  await words.press('Control+Enter');
  await expect(words).toHaveValue('');
  await panel(canvas).getByRole('button', { name: 'Approved' }).click();
  await expect(panel(canvas).getByRole('listitem')).toHaveCount(3);
  await expect(panel(canvas).getByRole('listitem').first()).toContainText('Approved');
  await expect(panel(canvas).getByRole('listitem').first()).toContainText('Ada Osei');
  expect(log(canvas)).toMatchObject([
    { decision: 'Sent for review', by: 'Ada Osei', state: 'in-review' },
    { decision: 'Keep the filters', by: 'Ada Osei' },
    { decision: 'Approved', by: 'Ada Osei', state: 'approved' },
  ]);
  // What was approved when stays. Undo takes back the words that were recorded.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.dz-notice')).toContainText('The change to the decisions is undone.');
  expect(log(canvas)).toMatchObject([{ state: 'in-review' }, { state: 'approved' }]);
  await expect(state(canvas)).toHaveText('Approved');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

  // What is written and not recorded outlives the panel.
  await words.fill('Half a thought');
  await panel(canvas).getByRole('button', { name: 'Close the decisions' }).click();
  await expect(canvas.properties).toBeVisible();
  await fromReview(page, 'Decisions');
  await expect(words).toHaveValue('Half a thought');
});

test('a decision can be edited, deleted and taken back', async ({ canvas, page }) => {
  await page.keyboard.press('Alt+Shift+R');
  const words = panel(canvas).getByLabel('Record a decision');
  await words.fill('Kepe the filters');
  await panel(canvas).getByRole('button', { name: 'Record' }).focus();
  await page.keyboard.press('Enter');
  const entry = panel(canvas).getByRole('listitem').first();
  await expect(entry).toContainText('Kepe the filters');
  // The button is off, and has the keyboard still.
  await expect(panel(canvas).getByRole('button', { name: 'Record' })).toBeFocused();

  await entry.getByRole('button', { name: 'Edit the decision' }).click();
  const field = panel(canvas).getByLabel('Edit the decision');
  await expect(field).toBeFocused();
  await field.fill('Not this');
  await field.press('Escape');
  await expect(entry).toContainText('Kepe the filters');
  await expect(entry).toBeFocused();
  await entry.getByRole('button', { name: 'Edit the decision' }).click();
  // What is being written outlives the panel.
  await field.fill('Keep the filters');
  await page.keyboard.press('Alt+Shift+R');
  await page.keyboard.press('Alt+Shift+R');
  await expect(field).toHaveValue('Keep the filters');
  await field.press('Control+Enter');
  await expect(entry).toBeFocused();
  await expect(entry).toContainText('Keep the filters');
  expect(log(canvas)).toMatchObject([{ decision: 'Keep the filters', by: 'Ada Osei' }]);

  await entry.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(entry).toHaveCount(0);
  await expect(panel(canvas)).toBeFocused();
  await page.locator('.dz-notice').getByRole('button', { name: 'Undo' }).click();
  await expect(entry).toContainText('Keep the filters');
  await page.keyboard.press('Control+z');
  await expect(entry).toContainText('Kepe the filters');
  await page.keyboard.press('Control+z');
  await expect(entry).toHaveCount(0);
});

test('nobody rewrites what somebody else decided, or that it was approved', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Alt+Shift+R');
  const { doc } = canvas.studio;
  const put = (day: number, more: object) => {
    const date = `2026-01-0${day}T00:00:00.000Z`;
    doc.getMap('decisions').set(date, JSON.stringify({ date, ...more }));
  };
  put(1, { decision: 'Ship on Friday', by: 'Bo Lind' });
  put(2, { decision: 'Approved', by: 'Ada Osei', state: 'approved' });
  put(3, { decision: 'Use the short form', by: 'AI' });
  const entry = (text: string) => panel(canvas).getByRole('listitem').filter({ hasText: text });
  await expect(entry('Ship on Friday')).toBeVisible();
  await expect(entry('Ship on Friday').getByRole('button')).toHaveCount(0);
  await expect(entry('Approved').getByRole('button')).toHaveCount(0);
  await expect(entry('Use the short form').getByRole('button')).toHaveCount(1);
  await entry('Use the short form').getByRole('button', { name: 'Delete the decision' }).click();
  await expect(entry('Use the short form')).toHaveCount(0);
  await expect(entry('Approved')).toBeFocused();

  // What is being written in one stays as another is opened.
  put(4, { decision: 'Four', by: 'Ada Osei' });
  put(5, { decision: 'Five', by: 'Ada Osei' });
  const edit = panel(canvas).getByRole('button', { name: 'Edit the decision' });
  await expect(edit).toHaveCount(2);
  await edit.first().click();
  await panel(canvas).getByRole('textbox', { name: 'Edit the decision' }).fill('Five, and more');
  await edit.last().click();
  await expect(panel(canvas).locator('.dz-review-log textarea').first()).toHaveValue(
    'Five, and more',
  );
  await expect(panel(canvas).locator('.dz-review-log textarea')).toHaveCount(2);
});

test('what Claude or someone else decides shows at once', async ({ canvas, page }) => {
  await page.keyboard.press('Alt+Shift+R');
  const { doc } = canvas.studio;
  doc.transact(() => {
    const date = '2099-01-01T00:00:00.000Z';
    doc.getMap('review').set('state', '"approved"');
    const said = { date, decision: 'Ship it', by: 'Claude', state: 'approved' };
    doc.getMap('decisions').set(date, JSON.stringify(said));
  });
  await expect(state(canvas)).toHaveText('Approved');
  await expect(panel(canvas).getByRole('listitem')).toContainText('Ship it');
  // The files from before it was called AI have "Claude".
  await expect(panel(canvas).getByRole('listitem')).toContainText(/^Ship it\s*AI, /);
  // A clock that is ahead does not put the next one before it.
  await panel(canvas).getByRole('button', { name: 'Draft' }).click();
  await expect(panel(canvas).getByRole('listitem').first()).toContainText('Back to draft');
});

test('the review shares its place with the kit and can be used by everyone', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Alt+Shift+K');
  await expect(canvas.kit).toBeVisible();
  await page.keyboard.press('Alt+Shift+R');
  await expect(canvas.kit).toBeHidden();
  await panel(canvas).getByRole('button', { name: 'In review' }).click();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    // Colors fade into those of the other theme.
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations().map(({ finished }) => finished)),
    );
    const found = await new AxeBuilder({ page })
      .include('.dz-properties')
      .include('.dz-top')
      .analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
  await canvas.view('Kit');
  await expect(canvas.kit).toBeVisible();
  await expect(panel(canvas)).toBeHidden();
});
