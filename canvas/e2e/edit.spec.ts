import type { Text } from 'yjs';
import type { Canvas } from './canvas';
import { expect, test } from './canvas';

test('a free element settles on a guide as it is dragged, and stays after a reload', async ({
  canvas,
  page,
}) => {
  await canvas.drag('Launch poster', [100, 300], [103, 308], true);
  await expect(page.locator('.dz-guide[data-kind="line"]').first()).toBeVisible();
  await expect(page.locator('.dz-said')).toHaveText('48, 248');
  await page.mouse.up();
  await canvas.writes('poster', 'left: 48, top: 248, width: 120');
  await page.reload();
  const box = canvas.frame('Launch poster').locator('[data-dc-id="n0.2"]');
  await expect(box).toHaveCSS('top', '248px');
  expect(canvas.file('artboards/poster.tsx')).toContain('top: 248');
});

test('Control puts it exactly where the pointer is, and Escape gives a drag up', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Shift+0');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Shift+2');
  await page.keyboard.down('Control');
  await canvas.drag('Launch poster', [100, 300], [113, 337]);
  await page.keyboard.up('Control');
  await canvas.writes('poster', /left: 61, top: 27[67], width: 120/);
  const before = canvas.source('poster');
  await canvas.drag('Launch poster', [113, 337], [300, 400], true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(canvas.frame('Launch poster').locator('[data-dc-id="n0.2"]')).toHaveCSS(
    'left',
    '61px',
  );
  expect(canvas.source('poster')).toBe(before);
});

test('several things are moved from between them, and a press there lets them go', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await canvas.drag('Launch poster', [184, 300], [214, 340]);
  // To the pixel it depends on what each version of the browser makes of the zoom.
  await canvas.writes('poster', /left: (7\d|8[0-2]), top: 2[78]\d, width: 120, height: 120/);
  await canvas.writes('poster', /left: 2[23]\d, top: 2[89]\d, width: 120, height: 80/);
  await expect(canvas.picked).toHaveCount(2);
  await page.waitForTimeout(500);
  await canvas.click('Launch poster', 212, 345);
  await expect(canvas.picked).toHaveCount(0);
});

test('resizes by a corner', async ({ canvas }) => {
  await canvas.click('Launch poster', 100, 300);
  // Its right side settles on the left side of the box beside it.
  await canvas.drag('Launch poster', [168, 360], [208, 380]);
  await canvas.writes('poster', 'left: 48, top: 240, width: 152, height: 140');
});

test('resizes from the top left, keeping the far corner', async ({ canvas }) => {
  await canvas.click('Launch poster', 480, 300);
  await canvas.drag('Launch poster', [420, 260], [400, 280]);
  await canvas.writes('poster', 'left: 400, top: 280, width: 140, height: 80');
});

test('aligns and spreads out several', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await canvas.click('Launch poster', 480, 300, ['Shift']);
  await expect(canvas.picked).toHaveCount(3);
  await page.keyboard.press('Alt+w');
  await expect.poll(() => canvas.source('poster').match(/top: 240/g)?.length).toBe(3);
  await canvas.bar.getByRole('button', { name: 'Align' }).click();
  await page.getByRole('menuitem', { name: 'Even gaps across' }).click();
  await canvas.writes('poster', 'left: 234, top: 240');
});

test('something in the flow changes places instead', async ({ canvas, page }) => {
  // The card with one name, dragged above the first card.
  await canvas.drag('Inbox, phone', [300, 245], [300, 60], true);
  await expect(page.locator('.dz-drop')).toHaveCount(1);
  await page.mouse.up();
  await expect(canvas.frame('Inbox, phone').locator('strong').first()).toHaveText('Leon Fischer');
  const code = canvas.source('inbox-phone');
  expect(code.indexOf('Leon')).toBeLessThan(code.indexOf('Maya'));
  // It is still what is selected, and undo puts it back.
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(canvas.frame('Inbox, phone').locator('strong').first()).toHaveText('Maya Okafor');
});

test('what a loop makes says so instead of moving', async ({ canvas, page }) => {
  const before = canvas.source('inbox');
  await canvas.drag('Inbox', [600, 105], [600, 300]);
  await expect(page.getByText('Code decides where this element goes')).toBeVisible();
  expect(canvas.source('inbox')).toBe(before);
});

test('retypes words where they stand', async ({ canvas, page }) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  const heading = canvas.frame('Launch poster').locator('h1');
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Decide <faster>');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', "{'Decide <faster>'}");
  await expect(heading).toHaveText('Decide <faster>');
  await expect(canvas.label('Launch poster')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(heading).toHaveText('Requests, sorted');
});

test('Escape and a click elsewhere both save what was typed', async ({ canvas, page }) => {
  const at = await canvas.at('Launch poster', 150, 70);
  const heading = canvas.frame('Launch poster').locator('h1');
  await page.mouse.dblclick(...at);
  await expect(heading).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' today');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Requests, sorted today');
  await expect(canvas.label('Launch poster')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(heading).toHaveText('Requests, sorted');
  // The pointer goes to the canvas again once this is painted, sooner than a person can click.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 100))),
  );
  await page.mouse.dblclick(...at);
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('New words');
  await canvas.click('Launch poster', 600, 450);
  await canvas.writes('poster', 'New words');
});

test('something alone in its box goes back when it is let go beside no place', async ({
  canvas,
}) => {
  await draw(canvas, `<section style={{ padding: 20 }}><button>Go</button></section>`);
  const go = canvas.frame('Launch poster').locator('section button');
  await expect(go).toBeVisible();
  const b = await go.evaluate((el) => el.getBoundingClientRect().toJSON());
  const at: [number, number] = [b.x + b.width / 2, b.y + b.height / 2];
  const before = canvas.source('poster');
  await canvas.click('Launch poster', ...at);
  await canvas.click('Launch poster', ...at);
  await canvas.drag('Launch poster', at, [at[0] + 14, at[1] + 6]);
  await expect(go).toHaveCSS('transform', 'none');
  await expect(go).toHaveCSS('filter', 'none');
  expect(canvas.source('poster')).toBe(before);
});

test('Tab ends typing and does not go to the artboard’s own fields', async ({ canvas, page }) => {
  await draw(
    canvas,
    `<label>Name <input defaultValue="Ana" /></label><p>Words</p><button>Go</button>`,
  );
  const frame = canvas.frame('Launch poster');
  const p = frame.locator('p');
  const at = async () => {
    const b = await p.evaluate((el) => el.getBoundingClientRect().toJSON());
    return canvas.at('Launch poster', b.x + 10, b.y + b.height / 2);
  };
  await expect(p).toBeVisible();
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.mouse.dblclick(...(await at()));
    await expect(p).toBeFocused();
    await page.keyboard.press(key);
    await expect(p).not.toBeFocused();
    await expect(canvas.picked).toHaveCount(1);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .not.toBe('IFRAME');
  }
  // A press on the field while words are open goes to the element, and not into it.
  await page.mouse.dblclick(...(await at()));
  await expect(p).toBeFocused();
  const field = await frame.locator('input').evaluate((el) => el.getBoundingClientRect().toJSON());
  await canvas.click('Launch poster', field.x + field.width / 2, field.y + field.height / 2);
  await expect(p).not.toBeFocused();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME');
  // The keys are the canvas's: Escape goes to the label that the field is in, and then lets go.
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
});

test('retypes a button’s label inside its component', async ({ canvas, page }) => {
  await canvas.click('Inbox, phone', 187, 300);
  await expect(canvas.bar).toBeVisible();
  await canvas.bar.getByRole('button', { name: 'Edit the words' }).click();
  await expect(canvas.frame('Inbox, phone').getByText('See all')).toBeFocused();
  await page.keyboard.type('Show everything');
  await page.keyboard.press('Escape');
  await canvas.writes('inbox-phone', '<Button variant="secondary">Show everything</Button>');
});

/** Put code of its own on the poster. */
const draw = async (canvas: Canvas, inside: string) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.delete(0, text.length);
  text.insert(
    0,
    `import { Button } from '@kit';\n\nexport default function Poster() {\n  const many = 3;\n  return (\n    <main style={{ padding: 40 }}>\n      ${inside}\n    </main>\n  );\n}\n`,
  );
  await expect(canvas.frame('Launch poster').locator('main > *').first()).toBeVisible();
};

test('retypes words beside an icon, and leaves the icon', async ({ canvas, page }) => {
  await draw(
    canvas,
    '<Button><svg width="16" height="16"><circle cx="8" cy="8" r="8" /></svg> Book this desk</Button>',
  );
  const button = canvas.frame('Launch poster').locator('button');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 120, 60)));
  await expect(button.locator('dc-words')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Take it');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', '</svg> Take it</Button>');
  await expect(button).toHaveText('Take it');
  await expect(button.locator('svg')).toHaveCount(1);
  await expect(button.locator('dc-words')).toHaveCount(0);
  await expect(canvas.label('Launch poster')).toBeFocused();

  // With the keyboard, and given up again.
  await page.keyboard.press('Enter');
  await expect(button.locator('dc-words')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toHaveText('Take it');
  await page.keyboard.press('Control+z');
  await expect(button).toHaveText('Book this desk');
});

test('of several texts, the one that is pressed is retyped', async ({ canvas, page }) => {
  await draw(canvas, '<p style={{ margin: 0 }}>First line<br />Second line<br />{many}</p>');
  const words = canvas.frame('Launch poster').locator('p');
  const press = async (text: string, dy = 0) => {
    const box = await words.evaluate((el, text) => {
      const node = [...el.childNodes].find((n) => n.textContent === text)!;
      const range = document.createRange();
      range.selectNodeContents(node);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }, text);
    await page.mouse.dblclick(...(await canvas.at('Launch poster', box.x, box.y + dy)));
  };
  await press('Second line');
  await expect(words.getByRole('textbox')).toHaveText('Second line');
  await expect(words.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' too');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'First line<br />Second line too<br />{many}');
  await press('First line');
  await expect(words.getByRole('textbox')).toHaveText('First line');
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'First line now<br />Second line too<br />{many}');
  // What the code works out is not typed over.
  await press('3');
  await expect(page.locator('.dz-notice')).toContainText('come from elsewhere');
});

test('typing beside a control leaves the control alone', async ({ canvas, page }) => {
  await draw(
    canvas,
    '<label style={{ display: "flex", gap: 40 }}><input type="checkbox" /> <span>Kept</span> Send me the news</label>',
  );
  const label = canvas.frame('Launch poster').locator('label');
  const news = async () => {
    const box = await label.evaluate((el) => {
      const range = document.createRange();
      const typed = el.querySelector('dc-words') ?? el.lastChild!;
      range.selectNodeContents(typed);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    return canvas.at('Launch poster', box.x, box.y);
  };
  await page.mouse.dblclick(...(await news()));
  await expect(label.locator('dc-words')).toBeFocused();
  // A click in the words moves the caret.
  await page.waitForTimeout(600);
  await page.mouse.click(...(await news()));
  await expect(label.locator('dc-words')).toBeFocused();
  await expect(label.getByRole('checkbox')).not.toBeChecked();
  // One on the control beside them ends the typing, and does not press it.
  const at = await label.getByRole('checkbox').evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await page.mouse.click(...(await canvas.at('Launch poster', at.x, at.y)));
  await expect(label.locator('dc-words')).toHaveCount(0);
  await expect(label.getByRole('checkbox')).not.toBeChecked();
});

test('one of several texts keeps the lines of the others', async ({ canvas, page }) => {
  await draw(canvas, '<p style={{ margin: 0 }}>First<i> and </i>second</p>');
  const words = canvas.frame('Launch poster').locator('p');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 50, 50)));
  await expect(words.locator('dc-words')).toHaveText('First');
  await expect(words.locator('dc-words')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('of all');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', "whiteSpace: 'pre-line'");
  await expect(words.locator('dc-words')).toHaveCount(0);
  const end = await words.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.lastChild!);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await page.mouse.dblclick(...(await canvas.at('Launch poster', end.x, end.y)));
  await expect(words.locator('dc-words')).toHaveText('second');
  await expect(words.locator('dc-words')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' too');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'second too');
  expect(canvas.source('poster')).toContain("whiteSpace: 'pre-line'");
});

test('words that are a setting lead to their field', async ({ canvas, page }) => {
  await draw(canvas, '<input placeholder="Search desks" />');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Properties' }).click();
  await expect(canvas.properties).toHaveCount(0);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 80, 50)));
  const field = canvas.properties.getByRole('textbox', { name: 'Placeholder' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Find a desk');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'placeholder="Find a desk"');
});

test('words that come from data say so', async ({ canvas, page }) => {
  await canvas.click('Inbox', 80, 124, ['ControlOrMeta']);
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...(await canvas.at('Inbox', 80, 124)));
  const before = canvas.source('inbox');
  await page.keyboard.type('x');
  expect(canvas.source('inbox')).toBe(before);
  await expect(page.locator('.dz-notice')).toContainText(
    'These words come from elsewhere in the design',
  );
  await page.locator('.dz-notice').getByRole('button', { name: 'Ask AI' }).click();
  await expect(page.getByRole('textbox', { name: 'Comment' })).toBeFocused();
});

test('that notice goes with what is picked, and typing starts with nothing in the console', async ({
  canvas,
  page,
}) => {
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await canvas.click('Inbox', 80, 124, ['ControlOrMeta']);
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...(await canvas.at('Inbox', 80, 124)));
  const notice = page.locator('.dz-notice');
  await expect(notice).toContainText('These words come from elsewhere');
  await canvas.click('Launch poster', 100, 60);
  await expect(notice).toHaveCount(0);
  const words = canvas.frame('Launch poster').getByRole('textbox');
  for (let n = 0; n < 3; n++) {
    await page.keyboard.press('Enter');
    await expect(words).toBeFocused();
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    await expect(words).toHaveCount(0);
  }
  await canvas.writes('poster', />\s*x\s*</);
  expect(said.filter((text) => /focus/i.test(text))).toEqual([]);
});

test('two people edit one artboard at once', async ({ canvas, page, context }) => {
  const other = await context.newPage();
  await canvas.open(other);
  await page.bringToFront();
  await canvas.drag('Launch poster', [100, 300], [100, 340]);
  await canvas.writes('poster', 'left: 48, top: 280');
  await expect(
    other.frameLocator('iframe[title="Launch poster"]').locator('[data-dc-id="n0.2"]'),
  ).toHaveCSS('top', '280px');
  // Undo is each person's own.
  await other.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  expect(canvas.source('poster')).toContain('left: 48, top: 280');
});

test('plays an artboard in place, then goes back to editing', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  await canvas.bar.getByRole('button', { name: 'Play' }).click();
  const second = canvas.frame('Inbox, playing').locator('[data-dc-id="n0.1.0"]').nth(1);
  await expect(second).toBeVisible();
  await canvas.click('Inbox, playing', 500, 220);
  await expect(second).toHaveCSS('border-top-color', 'rgb(43, 90, 135)');
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Playing' })).toHaveCount(0);
  await canvas.click('Inbox', 500, 220);
  await expect(canvas.picked).toHaveCount(1);
});

test('a value goes to the element it was typed for, though another is clicked next', async ({
  canvas,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.properties.getByRole('textbox', { name: 'Left' }).fill('60');
  await canvas.click('Launch poster', 480, 300);
  await canvas.writes('poster', 'left: 60, top: 240');
  expect(canvas.source('poster')).toContain('left: 420, top: 260');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.4');
});

test('Escape gives up a resize that began while a field had the keyboard', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.properties.getByRole('textbox', { name: 'Width' }).click();
  const before = canvas.source('poster');
  await canvas.drag('Launch poster', [168, 360], [240, 420], true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(canvas.source('poster')).toBe(before);
});

test('a row shown in reverse takes an element where it is dropped', async ({ canvas }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const chip = (n: number) => `<b style={{ width: 50, height: 30, background: 'gold' }}>${n}</b>`;
  text.insert(
    text.toString().indexOf('<h1'),
    `<section style={{ position: 'absolute', left: 340, top: 380, width: 200, display: 'flex', flexDirection: 'row-reverse', gap: 10 }}>${[1, 2, 3].map(chip).join('')}</section>\n`,
  );
  const chips = canvas.frame('Launch poster').locator('section b');
  await expect(chips).toHaveCount(3);
  await canvas.page.waitForTimeout(100);
  // The first is the rightmost; dropped at the far left it becomes the last.
  await canvas.click('Launch poster', 515, 395, ['ControlOrMeta']);
  await canvas.drag('Launch poster', [515, 395], [365, 395]);
  await expect(chips).toHaveText(['2', '3', '1']);
});

test('what a group held stays put when the group is taken apart', async ({ canvas, page }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.insert(
    text.toString().indexOf('<h1'),
    `<div style={{ position: 'relative', top: 380, width: 200, height: 60, border: '8px solid gold' }}><b style={{ position: 'absolute', left: 20, top: 10, width: 30, height: 30, background: 'red' }} /></div>\n`,
  );
  const inner = canvas.frame('Launch poster').locator('b');
  await expect(inner).toBeVisible();
  await page.waitForTimeout(100);
  const before = await inner.evaluate((el) => el.getBoundingClientRect().toJSON() as object);
  await canvas.click('Launch poster', 150, 412);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await page.keyboard.press('Control+Shift+g');
  await expect.poll(() => canvas.source('poster')).not.toContain('gold');
  await expect
    .poll(() => inner.evaluate((el) => el.getBoundingClientRect().toJSON() as object))
    .toEqual(before);
});

test('a drag keeps up with a canvas that scrolls or zooms under it', async ({ canvas, page }) => {
  await canvas.drag('Launch poster', [100, 300], [160, 300], true);
  await page.mouse.wheel(0, 60);
  await page.mouse.move(...(await canvas.at('Launch poster', 100, 400)));
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 20);
  await page.waitForTimeout(100);
  await page.mouse.move(...(await canvas.at('Launch poster', 113, 427)));
  await page.keyboard.up('Control');
  await page.mouse.up();
  await canvas.writes('poster', /left: 6[012], top: 36[678], width: 120/);
});

test('a flick ends where the pointer let go', async ({ canvas, page }) => {
  const [x, y] = await canvas.at('Launch poster', 100, 300);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const [toX, toY] = await canvas.at('Launch poster', 113, 427);
  // All before the canvas can draw once.
  await canvas.stage.evaluate(
    (stage, [x, y]) => {
      const event = (type: string, by: number) =>
        stage.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            ctrlKey: true,
            pointerId: 1,
            clientX: x! - by,
            clientY: y! - by,
          }),
        );
      event('pointermove', 8);
      event('pointermove', 0);
      event('pointerup', 0);
    },
    [toX, toY],
  );
  await page.mouse.up();
  await canvas.writes('poster', /left: 6[012], top: 36[678], width: 120/);
});

test('words that are typed where Claude removes the element go in a text there', async ({
  canvas,
  page,
}) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(canvas.frame('Launch poster').locator('h1')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  const { doc } = canvas.studio;
  doc.transact(() => {
    const text = doc.getMap('sources').get('poster') as { delete(at: number, n: number): void };
    const start = String(text).indexOf('<h1');
    text.delete(start, String(text).indexOf('</h1>') + 5 - start);
  });
  await expect(page.locator('.dz-notice')).toContainText('Your words are in a text there.');
  await canvas.writes('poster', 'Requests, sorted now');
  await page.locator('.dz-notice').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => canvas.source('poster')).not.toContain('Requests, sorted now');
});

test('a double click on words goes to the place that was pressed', async ({ canvas, page }) => {
  const heading = canvas.frame('Launch poster').locator('h1');
  // Just before the second word.
  const at = await heading.evaluate((el) => {
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    const from = words.nodeValue!.indexOf('sorted');
    range.setStart(words, from);
    range.setEnd(words, from + 1);
    const { left, top, height } = range.getBoundingClientRect();
    return { x: left + 1, y: top + height / 2 };
  });
  const place = await canvas.at('Launch poster', at.x, at.y);
  await page.mouse.dblclick(...place);
  // Also what is typed before the words are open.
  await page.keyboard.type('all ');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveText('Requests, all sorted');
  await page.keyboard.type('now ');
  await expect(heading).toHaveText('Requests, all now sorted');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Requests, all now sorted');
});

test('the numbers follow what is dragged', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await expect(left).toHaveValue('48');
  const [x, y] = await canvas.at('Launch poster', 100, 300);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await expect(left).not.toHaveValue('48');
  const now = await left.inputValue();
  await page.mouse.up();
  await canvas.writes('poster', `left: ${now}, top:`);
  await expect(left).toHaveValue(now);
  // One that is given up goes back.
  await page.mouse.down();
  await page.mouse.move(x - 20, y, { steps: 5 });
  await expect(left).not.toHaveValue(now);
  await page.keyboard.press('Escape');
  await expect(left).toHaveValue(now);
  await page.mouse.up();
});

test('something in the flow is dragged into another box, and out again', async ({
  canvas,
  page,
}) => {
  await draw(
    canvas,
    `<div style={{ display: 'flex', gap: 8, height: 40 }}><b style={{ width: 80 }}>One</b><b style={{ width: 80 }}>Two</b></div>
     <section style={{ marginTop: 40, height: 120, padding: 10 }}><p style={{ margin: 0 }}>Words</p></section>`,
  );
  const frame = canvas.frame('Launch poster');
  await expect(frame.locator('section')).toBeVisible();
  const at = async (selector: string, down = 0.5): Promise<[number, number]> => {
    const b = await frame.locator(selector).evaluate((el) => el.getBoundingClientRect().toJSON());
    return [b.x + Math.min(20, b.width / 2), b.y + b.height * down];
  };
  const [one, into] = [await at('b >> nth=0'), await at('section', 0.8)];
  await canvas.click('Launch poster', ...one);
  await canvas.click('Launch poster', ...one);
  await expect(canvas.picked).toHaveCount(1);
  await canvas.drag('Launch poster', one, into, true);
  await expect(page.locator('.dz-into')).toBeVisible();
  await expect(page.locator('.dz-drop')).toHaveCount(1);
  await expect(page.getByText(/^Into /)).toBeVisible();
  await page.mouse.up();
  await canvas.writes('poster', /Words<\/p>\s*<b[^>]*>One<\/b>\s*<\/section>/);
  await expect(frame.locator('section b')).toHaveText('One');
  await expect(canvas.picked).toHaveCount(1);

  // Out again, to the row, by dragging it there.
  await canvas.drag('Launch poster', await at('section b'), await at('div > b', 0.4));
  await canvas.writes('poster', /<div[^>]*>\s*(<b[^>]*>(One|Two)<\/b>\s*){2}<\/div>/);
  await expect(frame.locator('section b')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(frame.locator('section b')).toHaveText('One');
  await expect(canvas.picked).toHaveCount(1);
});

test('several things in the flow are dragged together', async ({ canvas, page }) => {
  await draw(
    canvas,
    `<div style={{ display: 'grid', gap: 8 }}><b>One</b><b>Two</b><b>Three</b><b>Four</b></div>
     <section style={{ marginTop: 40, height: 220, padding: 10 }}><p style={{ margin: 0 }}>Words</p></section>`,
  );
  const frame = canvas.frame('Launch poster');
  await expect(frame.locator('section')).toBeVisible();
  const at = async (words: string, down = 0.5): Promise<[number, number]> => {
    const b = await frame
      .getByText(words, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    return [b.x + 12, b.y + b.height * down];
  };
  const pick = async (...all: string[]) => {
    await page.keyboard.press('Escape');
    for (const [i, words] of all.entries()) {
      if (i > 0) await page.keyboard.down('Shift');
      await page.keyboard.down('Control');
      await canvas.click('Launch poster', ...(await at(words)));
      await page.keyboard.up('Control');
      if (i > 0) await page.keyboard.up('Shift');
    }
    await expect(canvas.picked).toHaveCount(all.length);
  };
  const order = () => frame.locator('b').allTextContents();

  // Picked in any order, they keep the one that they have.
  await pick('Four', 'Three');
  await canvas.drag('Launch poster', await at('Four'), await at('One', 0.1));
  await expect.poll(order).toEqual(['Three', 'Four', 'One', 'Two']);
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(['One', 'Two', 'Three', 'Four']);

  // Into another box.
  await pick('Three', 'One');
  const [x, y] = await at('Words');
  await canvas.drag('Launch poster', await at('Three'), [x, y + 100]);
  await canvas.writes('poster', /Words<\/p>\s*<b[^>]*>One<\/b>\s*<b[^>]*>Three<\/b>\s*<\/section>/);
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(['One', 'Two', 'Three', 'Four']);

  // To another artboard, and with Alt a copy of both.
  await pick('Two', 'One');
  const from = await canvas.at('Launch poster', ...(await at('Two')));
  const to = await canvas.at('Inbox', 180, 400);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await expect(page.locator('.dz-carried')).toHaveCount(2);
  await page.mouse.up();
  await canvas.writes('inbox', /One<\/b>\s*<b[^>]*>Two<\/b>/);
  await expect.poll(order).toEqual(['Three', 'Four']);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(['One', 'Two', 'Three', 'Four']);
  await pick('Four', 'Three');
  await page.keyboard.down('Alt');
  await canvas.drag('Launch poster', await at('Three'), await at('One', 0.1));
  await page.keyboard.up('Alt');
  await expect.poll(order).toEqual(['Three', 'Four', 'One', 'Two', 'Three', 'Four']);
});

test('what goes from a layout to where things lie freely keeps its distances', async ({
  canvas,
  page,
}) => {
  const text = canvas.studio.doc.getMap('sources').get('inbox') as Text;
  text.delete(0, text.length);
  text.insert(
    0,
    `export default function Inbox() {\n  return (\n    <main style={{ padding: 40, height: '100%' }}>\n      <h1 style={{ margin: 0 }}>Head</h1>\n      <p style={{ margin: 0, marginTop: 24, marginLeft: 10 }}>Below</p>\n    </main>\n  );\n}\n`,
  );
  const inbox = canvas.frame('Inbox');
  await expect(inbox.getByText('Below')).toBeVisible();
  const box = (name: string, words: string) =>
    canvas
      .frame(name)
      .getByText(words, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
  const apart = async (name: string) => {
    const [a, b] = [await box(name, 'Head'), await box(name, 'Below')];
    return [Math.round(b.x - a.x), Math.round(b.y - a.y)];
  };
  const was = await apart('Inbox');
  const [head, below] = [await box('Inbox', 'Head'), await box('Inbox', 'Below')];
  await canvas.click('Inbox', head.x + 8, head.y + 8, ['ControlOrMeta']);
  await canvas.click('Inbox', below.x + 8, below.y + 8, ['ControlOrMeta', 'Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await page.mouse.move(...(await canvas.at('Inbox', head.x + 8, head.y + 8)));
  await page.mouse.down();
  await page.mouse.move(...(await canvas.at('Launch poster', 400, 60)), { steps: 6 });
  await page.mouse.up();
  await expect(canvas.frame('Launch poster').getByText('Below')).toBeVisible();
  await expect.poll(() => apart('Launch poster')).toEqual(was);
});

test('the toolbar of a heading is not over the words of the artboard beside it', async ({
  canvas,
  page,
}) => {
  const words = Array.from(
    { length: 40 },
    (_, i) => `<p style={{ margin: 0 }}>Line ${i} of it</p>`,
  );
  await draw(canvas, `<div>${words.join('')}</div>`);
  await expect(canvas.frame('Launch poster').getByText('Line 39')).toBeVisible();
  const heading = canvas.frame('Inbox').locator('h1');
  const h = await heading.evaluate((el) => el.getBoundingClientRect().toJSON());
  await page.keyboard.down('Control');
  await canvas.click('Inbox', h.x + 5, h.y + 5);
  await page.keyboard.up('Control');
  const bar = (await page.locator('.dz-floating').boundingBox())!;
  const own = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  const over =
    bar.x < own.x + own.width &&
    own.x < bar.x + bar.width &&
    bar.y < own.y + own.height &&
    own.y < bar.y + bar.height;
  expect(over).toBe(false);
});

test('zoom to fit shows all of a very wide design', async ({ canvas, page }) => {
  const far = { ...canvas.artboard('poster')!, x: 90_000 };
  canvas.studio.doc.getMap('artboards').set('poster', JSON.stringify(far));
  // Once the page has heard of it.
  const poster = page.locator('iframe[title="Launch poster"]');
  await expect.poll(async () => (await poster.boundingBox())!.x).toBeGreaterThan(2000);
  await page.keyboard.press('Control+0');
  const stage = (await canvas.stage.boundingBox())!;
  for (const name of ['Inbox', 'Launch poster'])
    await expect
      .poll(async () => {
        const box = (await page.locator(`iframe[title="${name}"]`).boundingBox())!;
        return box.x >= stage.x && box.x + box.width <= stage.x + stage.width;
      })
      .toBe(true);
});

test('an artboard in the hand stays there while Claude moves it', async ({ canvas, page }) => {
  const label = (await canvas.label('Launch poster').boundingBox())!;
  const [x, y] = [label.x + 10, label.y + label.height / 2];
  const at = canvas.artboard('poster')!;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  const held = (await canvas.label('Launch poster').boundingBox())!;
  const moved = JSON.stringify({ ...at, x: (at.x as number) + 500 });
  canvas.studio.doc.getMap('artboards').set('poster', moved);
  await page.mouse.move(x + 61, y + 40);
  await expect
    .poll(async () => Math.abs((await canvas.label('Launch poster').boundingBox())!.x - held.x))
    .toBeLessThan(4);
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect
    .poll(async () => Math.abs((await canvas.label('Launch poster').boundingBox())!.x - held.x))
    .toBeLessThan(4);
});

test('undo works in a field where nothing is being typed', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  const field = canvas.properties.getByRole('textbox', { name: 'Width' });
  await expect(field).toHaveValue('640');
  await field.fill('700');
  await page.keyboard.press('Tab');
  await expect.poll(() => canvas.artboard('poster')?.width).toBe(700);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.artboard('poster')?.width).toBe(640);
  await expect(field).toHaveValue('640');

  // Steps with the arrow keys as well, and then what is typed is the browser's.
  await field.press('ArrowUp');
  await expect.poll(() => canvas.artboard('poster')?.width).toBe(641);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.artboard('poster')?.width).toBe(640);
  await expect(field).toHaveValue('640');
  await expect(field).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type('9');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue('640');
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
});
