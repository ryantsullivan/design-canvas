// The top bar is the one that every canvas has, for a design and for a board, with the same keys.
import { barProblems } from '../../vendor/canvas-design/plugin/bar-check.mjs';
import { claudeMenu, fromReview, reviewButton } from './bar';
import { expect, test } from './canvas';
import { test as real } from './engine';

const shout = (source: string) => source.replace('Requests, sorted', 'Decide faster');

test('the bar of a design is the one that every canvas has', async ({ canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  expect(await barProblems(page, { presents: true })).toEqual([]);
});

real('the bar of a board is too', async ({ engine, page }) => {
  const made = await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  expect(await barProblems(page)).toEqual([]);
});

test('the shared keys go to a suggestion and settle it, and Accept stands before Reject', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'The heading says what the person gains.', shout);
  await expect(reviewButton(page)).toHaveAccessibleName('Review 1: 1 suggestion');
  await page.keyboard.press('Control+Alt+r');
  const card = canvas.card('Launch poster');
  await expect(card.locator('.dc-suggestion-accept, .dc-suggestion-reject')).toHaveText([
    'Accept',
    'Reject',
  ]);
  // Pressed again there are no comments to list, so it stays with the suggestions.
  await reviewButton(page).click();
  await expect(page.getByRole('complementary', { name: 'All comments' })).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.keyboard.press('Control+Alt+Enter');
  await expect(reviewButton(page)).toHaveAccessibleName('Review');
  await expect.poll(() => canvas.source('poster')).toContain('Decide faster');
});

test('the state and the theme are chosen where every canvas has them', async ({ canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  await fromReview(page, 'In review');
  await expect(page.locator('.dc-bar-state')).toHaveText('In review');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Theme' }).press('ArrowRight');
  await page.getByRole('menuitemcheckbox', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the menu of the AI asks with nothing selected, and says when nobody listens', async ({
  canvas,
  page,
}) => {
  let listening = true;
  await page.route('**/api/design/listening?*', (route) => route.fulfill({ json: { listening } }));
  await page.reload();
  await expect(canvas.stage).toBeVisible();
  await claudeMenu(page).click();
  await expect(page.getByRole('menu')).toContainText('The AI is listening');
  // It is about the artboard in the middle of the view, not about a place on the canvas.
  await expect(page.getByRole('menuitem', { name: /^Ask AI/ }).locator('.dz-ask')).toBeVisible();
  await page.getByRole('menuitem', { name: /^Ask AI/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Send to the AI' })).toBeChecked();
  await expect(
    page
      .getByRole('dialog')
      .getByText(/Inbox|Launch poster/)
      .first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  listening = false;
  await expect(claudeMenu(page)).toHaveAccessibleName('AI, not listening', { timeout: 15_000 });
});

test('the command menu settles every suggestion, and finds the theme and the animation', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'The heading says what the person gains.', shout);
  await expect(reviewButton(page)).toHaveAccessibleName('Review 1: 1 suggestion');
  const find = async (words: string) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill(words);
  };
  await find('theme');
  await expect(page.getByRole('option', { name: /^Theme: dark/ })).toBeVisible();
  await page.getByRole('combobox').fill('animation');
  await expect(page.getByRole('option', { name: /length of the animation/ })).toBeVisible();
  await page.getByRole('combobox').fill('suggestions');
  await expect(page.getByRole('option', { name: /^Suggestions and comments/ })).toBeVisible();
  await page.getByRole('combobox').fill('accept all');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'Decide faster');
});
