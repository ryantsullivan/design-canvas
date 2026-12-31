// A main file that cannot be read while its design or board is open, on the real engine.
import { renameSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { CLAUDE } from './canvas';
import { DESIGN, test } from './engine';

const CONFLICT = '<<<<<<< ours\n{}\n=======\n{ }\n>>>>>>> theirs\n';

test('says that a design is not saved, and saves it over the damaged file', async ({
  engine,
  canvas,
  page,
}) => {
  await page.goto(engine.url);
  const says = page.locator('.dc-connection');
  await expect(says).toHaveText('Saved');
  engine.put(`${DESIGN}/canvas.json`, CONFLICT);
  await canvas.label('Launch poster').click();
  await page.keyboard.press('ArrowRight');
  await expect(says).toHaveText('Not saved');
  const notice = page.locator('.dz-unsaved');
  await expect(notice).toContainText('canvas.json still has both sides of a git merge in it.');
  const { violations } = await new AxeBuilder({ page }).include('.dc-connection-banner').analyze();
  expect(violations).toEqual([]);
  // The page is not left without a word while that is so.
  const asked = page.waitForEvent('dialog');
  void page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();

  const ask = notice.getByRole('button', { name: 'Ask AI to repair it' });
  await expect(ask.locator('svg')).toHaveCSS('color', CLAUDE);
  await ask.click();
  await expect(notice).toContainText('Waiting for the AI to repair it.');
  expect(await engine.call('get_feedback', {})).toContain('canvas.json');
  await notice.getByRole('button', { name: 'Save this design over it' }).click();
  await expect(says).toHaveText('Saved');
  await expect(notice).toHaveCount(0);
  await expect(page.locator('.dz-notice')).toContainText('The damaged file is kept as');
  expect(JSON.stringify(engine.manifest())).toContain('Launch poster');
});

test('a board that is repaired by somebody else is saved again by itself', async ({
  engine,
  page,
}) => {
  const path = 'boards/plan';
  const made = await engine.call('open_board', { path });
  const note = { type: 'note', text: 'First' };
  await engine.call('add_items', { path, items: [note] });
  await expect.poll(() => engine.file(`${path}/board.jsonl`)).toContain('First');
  const good = engine.file(`${path}/board.jsonl`);
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  const says = page.locator('.dc-connection');
  await expect(says).toHaveText('Saved');
  engine.put(`${path}/board.jsonl`, CONFLICT);
  const box = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 80, box.y + 80);
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect(says).toHaveText('Not saved');
  await expect(page.locator('.dz-unsaved')).toContainText('board.jsonl');
  engine.put(`${path}/board.jsonl`, good);
  await expect(says).toHaveText('Saved');
  await expect(page.locator('.dz-unsaved')).toHaveCount(0);
  await expect
    .poll(() => engine.file(`${path}/board.jsonl`))
    .toMatch(/First[\s\S]*Mine|Mine[\s\S]*First/);
});

test('what Claude changed out of view is said below that a board is not saved', async ({
  engine,
  page,
}) => {
  const path = 'boards/plan';
  const made = await engine.call('open_board', { path });
  await engine.call('add_items', { path, items: [{ type: 'note', text: 'First' }] });
  await expect.poll(() => engine.file(`${path}/board.jsonl`)).toContain('First');
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  const says = page.locator('.dc-connection');
  await expect(says).toHaveText('Saved');
  engine.put(`${path}/board.jsonl`, CONFLICT);
  const stage = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(stage.x + 80, stage.y + 80);
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect(says).toHaveText('Not saved');
  // It lands on the board, and Claude hears that it is not in the file.
  const far = engine.call('add_items', { path, items: [{ text: 'Far', x: 9000, y: 3000 }] });
  await expect(far).rejects.toThrow('not saved yet');
  const there = page.getByRole('button', { name: /The AI changed something out of view/ });
  await expect(there).toBeVisible();
  const notice = page.locator('.dc-connection-banner', { has: page.locator('.dz-unsaved') });
  await expect(notice).toBeVisible();
  const [upper, lower] = [(await notice.boundingBox())!, (await there.boundingBox())!];
  expect(lower.y).toBeGreaterThanOrEqual(upper.y + upper.height);
  // In a narrow window both are whole, and below the bar that finds words.
  await page.setViewportSize({ width: 560, height: 800 });
  await page.keyboard.press('Control+f');
  const find = page.locator('.dz-find');
  await expect(find).toBeVisible();
  for (const it of [notice, there]) {
    const box = (await it.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(560);
    const bar = (await find.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
  // Nothing is over it: a real press works.
  await there.click();
  await expect(there).toHaveCount(0);
});

test('goes on saying so when the canvas stops', async ({ engine, canvas, page }) => {
  engine.put(`${DESIGN}/canvas.json`, CONFLICT);
  await canvas.label('Launch poster').click();
  await page.keyboard.press('ArrowRight');
  const notice = page.locator('.dz-unsaved');
  await expect(notice).toContainText('Your changes are not being saved.');
  await engine.stop();
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  await expect(notice).toContainText('The canvas has stopped too.');
  await expect(notice.getByRole('button')).toHaveCount(0);
  const asked = page.waitForEvent('dialog');
  void page.close({ runBeforeUnload: true });
  await (await asked).accept();
});

test('one that was deleted and put back opens as saved, and one moved away and back is saved again', async ({
  engine,
  page,
}) => {
  test.slow();
  await engine.call('open_design', { path: DESIGN });
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await engine.call('add_items', { path: 'boards/plan', items: [{ text: 'Invite Sam' }] });
  const says = page.locator('.dc-connection');
  const notice = page.locator('.dz-unsaved');
  for (const [name, kind, path] of [
    ['Approvals', 'design', DESIGN],
    ['Plan', 'board', 'boards/plan'],
  ] as const) {
    await page.goto(engine.url);
    await page.goto(new URL('./?list', page.url()).href);
    const card = page.locator(`[data-file="${path}"]`);
    await card.focus();
    await page.keyboard.press('Delete');
    await expect(card).toHaveCount(0);
    // The engine sees that the files are away.
    await page.waitForTimeout(600);
    await page.keyboard.press('Control+z');
    await expect(card).toBeFocused();
    await page.goto(engine.url.replace(/doc=.*/, `doc=${kind}:${path}`));
    await expect(page).toHaveTitle(name);
    const asked = page.waitForResponse(/\/unsaved\?/);
    expect(await (await asked).json()).toBeNull();
    await expect(says).toHaveText('Saved');
    await expect(notice).toHaveCount(0);

    // Such as by a git checkout, while the page is open.
    renameSync(engine.at(path), engine.at('away'));
    await expect(notice).toContainText('is gone', { timeout: 15_000 });
    renameSync(engine.at('away'), engine.at(path));
    await expect(says).toHaveText('Saved', { timeout: 15_000 });
    await expect(notice).toHaveCount(0);
  }
});
