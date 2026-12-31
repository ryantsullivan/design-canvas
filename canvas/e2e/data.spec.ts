// What is written as a list, a date or the name of an icon is changed by hand, on the real engine and
// the starter kit.
import { expect } from '@playwright/test';
import { test, type Engine } from './engine';

/** Wait until the poster has this in its code. */
const has = (engine: Engine, what: RegExp) =>
  expect.poll(() => engine.source('poster'), { timeout: 10_000 }).toMatch(what);

async function draw(engine: Engine, imports: string, before: string, inside: string) {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', {
    artboard: 'poster',
    based_on,
    source: `import { ${imports} } from '@kit';

${before}

export default function Poster() {
  return (
    <div style={{ padding: 40 }}>
      ${inside}
    </div>
  );
}
`,
  });
}

test('an icon is chosen from a grid of pictures, by an everyday word', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(engine, 'NavItem', '', '<NavItem icon="house" href="#">Berths</NavItem>');
  const item = canvas.frame('Launch poster').getByText('Berths');
  await item.waitFor();
  await canvas.click('Launch poster', 60, 56);
  const field = canvas.field('Icon');
  await expect(field).toHaveText(/House/);
  await expect(field.locator('.dz-icon-picture')).toBeVisible();
  await field.click();
  const choice = page.getByRole('dialog', { name: 'Icon: choose an icon' });
  const search = choice.getByRole('searchbox', { name: 'Search icons' });
  await expect(search).toBeFocused();
  await expect(choice.getByRole('button', { name: 'House', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A name that the kit does not have can be looked for, and not chosen.
  await search.fill('unicorn');
  await expect(choice.getByRole('status')).toHaveText(
    'This kit has no icon for “unicorn”. Try another word for it.',
  );
  await page.keyboard.press('Enter');
  await search.fill('delete');
  await expect(choice.getByRole('button', { name: 'Trash 2' })).toBeVisible();
  await search.fill('');
  await search.fill('people');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expect(search).toBeFocused();
  await choice.getByRole('button', { name: 'Users', exact: true }).click();
  await has(engine, /icon="users"/);
  await expect(field).toHaveText(/Users/);
  await expect(field).toBeFocused();
  await field.click();
  await choice.getByRole('button', { name: 'Take this icon off' }).click();
  await has(engine, /<NavItem href/);
  await expect(field).toHaveText(/None/);

  // One that the file has and the kit does not is said at the field.
  await draw(engine, 'NavItem', '', '<NavItem icon="boat" href="#">Boats</NavItem>');
  await canvas.frame('Launch poster').getByText('Boats').waitFor();
  await canvas.click('Launch poster', 60, 56);
  await expect(canvas.field('Icon')).toHaveAccessibleName('Icon: Boat, not in this kit');
});

test('a setting says which icon a component shows by itself', async ({ engine, canvas }) => {
  await draw(
    engine,
    'Alert, AlertTitle',
    '',
    '<Alert tone="warning"><AlertTitle>Low water</AlertTitle></Alert>',
  );
  await canvas.frame('Launch poster').getByText('Low water').waitFor();
  await canvas.label('Launch poster').click();
  await canvas.page.keyboard.press('Enter');
  await expect(canvas.picked).toHaveCount(1);
  const field = canvas.field('Icon');
  await expect(field).toHaveAccessibleName('Icon: Triangle alert');
  await expect(field.locator('.dz-icon-picture')).toBeVisible();
  await expect(field).toHaveAttribute('data-unset', 'true');
});

test('an icon goes on an artboard by what it stands for', async ({ engine, canvas, page }) => {
  await draw(engine, 'Text', '', '<Text>Boats</Text>');
  await canvas.frame('Launch poster').getByText('Boats').waitFor();
  await canvas.click('Launch poster', 60, 52);
  await page.getByRole('button', { name: 'Insert' }).click();
  const panel = page.getByRole('dialog', { name: 'Insert' });
  await panel.getByRole('searchbox').fill('money');
  await panel.getByRole('region', { name: 'Icons that match' }).getByLabel('Wallet').click();
  await has(engine, /<Icon name="wallet"/);

  await page.getByRole('button', { name: 'Insert' }).click();
  await panel.getByRole('button', { name: 'Icon', exact: true }).click();
  await expect(panel.getByRole('searchbox', { name: 'Search icons' })).toBeFocused();
  await panel.getByRole('button', { name: 'All components' }).click();
  await panel.getByRole('button', { name: 'Icon', exact: true }).click();
  await page.keyboard.type('mail');
  await page.keyboard.press('Enter');
  await has(engine, /<Icon name="mail"/);
});

test('the rows and the series of a chart are typed in a table', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'BarChart',
    `const ROWS = [
  { month: 'Jan', amount: 31 },
  { month: 'Feb', amount: 28 }, // Short
];`,
    `<BarChart label="Berths" data={ROWS} x="month" series={[{ key: 'amount', label: 'Amount' }]} />`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.locator('.k-chart').waitFor();
  await canvas.click('Launch poster', 200, 150);
  const field = canvas.field('Data');
  await expect(field).toHaveText('2 rows, 1 series');
  await expect(canvas.field('Series')).toHaveCount(0);
  // How high it is says what it counts.
  const height = canvas.properties.getByRole('region', { name: 'Settings' });
  await expect(height.locator('.dz-property', { hasText: 'Height' })).toContainText('px');
  await field.click();
  const table = page.getByRole('dialog', { name: 'Data' });
  await expect(table.getByLabel('Month, Jan')).toBeFocused();
  await table.getByLabel('Amount, Feb').fill('1,200');
  await page.keyboard.press('Enter');
  await has(engine, /amount: 1200 \}, \/\/ Short/);
  await table.getByLabel('Amount, Jan').fill('many');
  await page.keyboard.press('Tab');
  await expect(table.getByRole('status')).toContainText('only a number fits here');
  await expect(table.getByLabel('Amount, Jan')).toHaveValue('31');

  await table.getByRole('button', { name: 'Add row' }).click();
  await expect(table.getByLabel('Month, Row 3')).toBeFocused();
  await page.keyboard.type('Mar');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await has(engine, /month: ["']Mar["']/);
  await table.getByLabel('Amount, Mar').fill('7');
  await page.keyboard.press('Enter');
  await has(engine, /month: ["']Mar["'], amount: 7/);

  await table.getByRole('button', { name: 'Add series' }).click();
  await has(engine, /key: ["']series2["'], label: ["']Series 2["']/);
  await table.getByLabel('Name of series 2').fill('Guests');
  await page.keyboard.press('Enter');
  await table.getByLabel('Guests, Jan').fill('12');
  await page.keyboard.press('Enter');
  await has(engine, /amount: 31, series2: 12/);
  await expect(frame.locator('.k-chart-legend')).toContainText('Guests');
  await table.getByRole('button', { name: 'Remove Feb' }).click();
  await expect.poll(() => engine.source('poster')).not.toContain('Feb');
  await page.keyboard.press('Escape');
  await expect(field).toHaveText('2 rows, 2 series');
  await expect(field).toBeFocused();

  // Escape takes back what is typed first, and pasted cells replace it.
  await field.click();
  await table.getByLabel('Amount, Jan').fill('99');
  await page.keyboard.press('Escape');
  await expect(table.getByLabel('Amount, Jan')).toHaveValue('31');
  await table.getByLabel('Amount, Jan').fill('1');
  await table.getByLabel('Amount, Jan').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '10\n20\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await page.keyboard.press('Tab');
  await has(engine, /amount: 10,[^}]*\}[^}]*amount: 20/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // More columns than there are become series.
  await field.click();
  await table.getByLabel('Amount, Jan').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '1\t2\t3\n4\t5\t6\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await has(engine, /amount: 1, series2: 2, series3: 3/);
  await page.keyboard.press('Escape');
  await expect(field).toHaveText('2 rows, 3 series');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // One of words stays out, and the rest goes in.
  await field.click();
  await table.getByLabel('Amount, Jan').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '8\t12\tgood\n9\t13\tpoor\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await has(engine, /amount: 8, series2: 12/);
  await expect(table.getByRole('status')).toContainText('A column of words was left out.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // Names over the numbers name the series.
  await field.click();
  await table.getByLabel('Amount, Jan').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Berths\tGuests\n8\t12\n9\t13\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await has(engine, /label: ["']Guests["']/);
  await has(engine, /amount: 8, series2: 12/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // So does a whole table that is pasted into the name of a series.
  await field.click();
  await table.getByLabel('Name of series 1').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Month\tBerths\tGuests\nMay\t8\t12\nJune\t9\t13\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await has(engine, /May["'], amount: 8, series2: 12/);
  await has(engine, /label: ["']Berths["']/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // Nor is one with a percent or a decimal comma, and what does not fit is named.
  const pasteIn = (text: string) =>
    table.getByLabel('Month, Jan').evaluate((cell, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    }, text);
  await field.click();
  await pasteIn('Jan\t6,5\nFeb\tplenty\n');
  await expect(page.getByText('“plenty” is not a number')).toBeVisible();
  await pasteIn('Jan\t6,5\nFeb\t12%\n');
  await has(engine, /amount: 6\.5,/);
  await has(engine, /amount: 12\b/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31,/);

  // Only names name the series.
  await field.click();
  await table.getByLabel('Name of series 1').evaluate((cell) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Moorings\tGuests\n');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await has(engine, /label: ["']Moorings["']/);
  await has(engine, /amount: 31,/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => engine.source('poster')).not.toContain('Moorings');

  // What was typed is kept by a press elsewhere, and undone in one step.
  await field.click();
  await table.getByLabel('Amount, Jan').fill('50');
  await page.mouse.click(...(await canvas.at('Launch poster', 200, 150)));
  await has(engine, /amount: 50/);
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31/);
});

test('a date, a day and the month of a calendar are chosen', async ({ engine, canvas, page }) => {
  await draw(
    engine,
    'Calendar, DatePicker',
    '',
    `<DatePicker aria-label="Date" defaultValue={new Date(2030, 4, 14)} style={{ width: 200 }} />
      <Calendar mode="single" defaultMonth={new Date(2030, 4, 1)} selected={new Date(2030, 4, 14)} />`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.locator('.k-calendar').waitFor();
  await canvas.click('Launch poster', 60, 52);
  await page.getByLabel('Date', { exact: true }).fill('2031-02-03');
  await page.keyboard.press('Enter');
  await has(engine, /defaultValue=\{new Date\(2031, 1, 3\)\}/);
  await expect(frame.locator('.k-date-trigger')).toContainText('Feb 3, 2031');

  await canvas.click('Launch poster', 100, 200);
  await canvas.choose('Month', 'June');
  await has(engine, /defaultMonth=\{new Date\(2030, 5, 1\)\}/);
  await expect(frame.locator('.k-calendar')).toContainText('June 2030');
  // The month of a day that is chosen shows.
  await page.getByLabel('Day', { exact: true }).fill('2030-08-09');
  await page.keyboard.press('Enter');
  await has(engine, /selected=\{new Date\(2030, 7, 9\)\}/);
  await expect(frame.locator('.k-calendar')).toContainText('August 2030');
  await expect(frame.locator('.k-calendar .k-selected')).toHaveText('9');
});

test('a calendar says which days can be picked, and a month opens to pick one from', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'Calendar',
    '',
    `<Calendar mode="single" defaultMonth={new Date(2030, 4, 1)} selected={new Date(2030, 4, 14)} />`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.locator('.k-calendar').waitFor();
  await canvas.click('Launch poster', 100, 200);
  const off = frame.locator('.k-disabled:not(.k-outside)');
  await expect(off).toHaveCount(0);
  const first = canvas.properties.getByLabel('First day', { exact: true });
  // A day without a year is one of the year that shows.
  await first.fill('May 9');
  await first.press('Enter');
  await has(engine, /firstDay=\{new Date\(2030, 4, 9\)\}/);
  await first.fill('weekends');
  await first.press('Enter');
  await expect(canvas.properties.getByText('“weekends” is no day.')).toBeVisible();
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  // An arrow key makes it a day again, and Escape takes back what was typed.
  await first.press('ArrowUp');
  await expect(canvas.properties.getByText('“weekends” is no day.')).toHaveCount(0);
  await has(engine, /firstDay=\{new Date\(2030, 4, 10\)\}/);
  await expect(first).toHaveValue('May 10, 2030');
  await first.fill('6/1/2031');
  await first.press('Escape');
  await expect(first).not.toHaveValue(/2031/);
  await first.fill('5/10/2030');
  await first.press('Enter');
  await has(engine, /firstDay=\{new Date\(2030, 4, 10\)\}/);
  await expect(off).toHaveCount(9);
  await expect(first).toHaveValue('May 10, 2030');
  await canvas.properties.getByLabel('Weekends').click();
  await has(engine, /weekends=\{false\}/);
  await expect(off).toHaveCount(15);

  // The days of a month, by keys and by hand.
  await canvas.properties.getByRole('button', { name: 'Day: pick a day', exact: true }).click();
  const days = page.getByRole('dialog', { name: 'Calendar for Day' });
  await expect(days.getByRole('button', { name: 'Tuesday, May 14, 2030' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(days).toHaveCount(0);
  await has(engine, /selected=\{new Date\(2030, 4, 22\)\}/);
  await canvas.properties.getByRole('button', { name: 'Day: pick a day', exact: true }).click();
  await days.getByRole('button', { name: 'The month after' }).click();
  await days.getByRole('button', { name: 'Monday, June 3, 2030' }).click();
  await has(engine, /selected=\{new Date\(2030, 5, 3\)\}/);
});

test('a double-click, Enter, the bar and the menu lead to what a chart or a date is drawn from', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'Avatar, BarChart, Calendar, DatePicker',
    'const count = (n: number) => Array.from({ length: n }, (_, i) => ({ day: `D${i}`, boats: i }));',
    `<BarChart label="Berths" height={120} x="month" data={[{ month: 'Jan', amount: 31 }]} series={[{ key: 'amount', label: 'Amount' }]} />
      <DatePicker aria-label="Date" style={{ width: 200 }} />
      <Avatar name="Ada Park" />
      <BarChart label="Boats" height={120} x="day" data={count(3)} series={[{ key: 'boats', label: 'Boats' }]} />`,
  );
  const frame = canvas.frame('Launch poster');
  const chart = frame.locator('.k-chart').first();
  await chart.waitFor();
  const middle = async (what: typeof chart) => {
    const [x, y] = await what.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    });
    return canvas.at('Launch poster', x, y);
  };
  const table = page.getByRole('dialog', { name: 'Data' });
  const wrong = page.getByText('These words come from elsewhere in the design');
  const closed = async () => {
    await page.keyboard.press('Escape');
    await expect(table).toHaveCount(0);
    // What opened it gets the keyboard back a moment later.
    await expect(page.locator('[data-setting="data"]')).toBeFocused();
  };

  // Also while the properties are hidden.
  const properties = page.getByRole('complementary', { name: 'Properties' });
  await page.mouse.click(...(await middle(chart)));
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Properties' }).click();
  await page.keyboard.press('Escape');
  await expect(properties).toHaveCount(0);
  await page.mouse.dblclick(...(await middle(chart)));
  await expect(table.getByLabel('Month, Jan')).toBeFocused();
  await expect(properties).toBeVisible();
  await closed();
  await canvas.bar.getByRole('button', { name: 'Edit the data' }).click();
  await expect(table).toBeVisible();
  await closed();
  await page.mouse.click(...(await middle(chart)), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit the data' }).click();
  await expect(table).toBeVisible();
  await closed();
  await canvas.layers.getByRole('treeitem', { name: /Berths/ }).press('Enter');
  await expect(table).toBeVisible();
  await closed();
  await page.mouse.click(...(await middle(chart)));
  await page.keyboard.press('Enter');
  await expect(table).toBeVisible();
  await closed();

  /** With nothing picked, no toolbar lies over what is below it. */
  const alone = async () => {
    for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
    await expect(canvas.bar).toHaveCount(0);
  };

  // One without a date yet has one to choose.
  await canvas.layers.getByRole('treeitem', { name: /Date picker/ }).click();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Date', { exact: true })).toBeFocused();
  await expect(canvas.bar.getByRole('button', { name: 'Change the date' })).toBeVisible();
  // What is made of a setting leads to that.
  await alone();
  await page.mouse.dblclick(...(await middle(frame.locator('.k-avatar'))));
  await expect(canvas.properties.getByLabel('Name', { exact: true })).toBeFocused();
  await expect(wrong).toHaveCount(0);

  // Data that code works out is for Claude.
  await alone();
  await page.mouse.dblclick(...(await middle(frame.locator('.k-chart').nth(1))));
  await expect(wrong).toBeVisible();
  await expect(table).toHaveCount(0);
});

test('settings that are written elsewhere are changed there, and never taken away', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'Button, Calendar, SegmentedBar',
    `const DAY = new Date(2030, 4, 14);
const SEATS = [{ name: 'Bow', off: true }];`,
    `{SEATS.map((s) => (
        <Button key={s.name} disabled={s.off} style={{ width: 200 }}>{s.name}</Button>
      ))}
      <Calendar mode="single" defaultMonth={DAY} selected={DAY} />
      <SegmentedBar label="Share" parts={[]} />`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.locator('.k-calendar').waitFor();
  await canvas.click('Launch poster', 60, 56);
  await canvas.properties.getByLabel('Disabled').click();
  await has(engine, /name: 'Bow', off: false/);

  // One place in the code for both, so only the day is written.
  await canvas.click('Launch poster', 100, 200);
  await page.getByLabel('Day', { exact: true }).fill('2030-08-09');
  await page.keyboard.press('Enter');
  await has(engine, /DAY = new Date\(2030, 7, 9\)/);
  await expect(frame.locator('.k-calendar .k-selected')).toHaveText('9');

  // Nothing says what a row of an empty list would be.
  await page.getByRole('treeitem', { name: /Share/ }).click();
  await expect(canvas.field('Parts')).toHaveText('Ask AI');
});

test('words of a repeated row are typed over where the list is in the file', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'Button',
    `const ROWS = [
  { boat: 'Heron', berth: 4 },
  { boat: 'Egret', berth: 9 },
];`,
    `{ROWS.map((row) => (
        <div key={row.boat} style={{ height: 40, display: 'flex' }}>
          <span style={{ width: 100 }}>{row.boat}</span>
          <span style={{ width: 100 }}>{row.berth}</span>
          <span style={{ width: 100 }}>{row.boat.toUpperCase()}</span>
        </div>
      ))}`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.getByText('Egret', { exact: true }).waitFor();
  const open = async (x: number, y: number) => {
    const at = await canvas.at('Launch poster', x, y);
    // The row first, and then the words in it.
    await page.keyboard.down('Control');
    await page.mouse.click(...at);
    await page.keyboard.up('Control');
    await page.waitForTimeout(600);
    await page.mouse.dblclick(...at);
  };
  await open(55, 88);
  await expect(frame.locator('[contenteditable]')).toHaveText('Egret');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Osprey');
  await page.keyboard.press('Escape');
  await has(engine, /boat: ["']Osprey["'], berth: 9/);
  await expect(frame.getByText('OSPREY', { exact: true })).toBeVisible();
  expect(engine.source('poster')).toContain('Heron');

  // A number stays one.
  await open(143, 48);
  await expect(frame.locator('[contenteditable]')).toHaveText('4');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('12');
  await page.keyboard.press('Escape');
  await has(engine, /berth: 12\b/);
  await open(143, 48);
  await expect(frame.locator('[contenteditable]')).toHaveText('12');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('twelve');
  await page.keyboard.press('Escape');
  await expect(page.getByText('is not a number, and only a number fits here')).toBeVisible();
  // It stays, also once the old number is back.
  await page.waitForTimeout(500);
  await expect(page.getByText('is not a number, and only a number fits here')).toBeVisible();
  await expect(frame.getByText('12', { exact: true })).toBeVisible();
  expect(engine.source('poster')).toMatch(/berth: 12\b/);

  // What code makes of it is for Claude.
  await open(255, 48);
  await expect(page.getByText('These words come from elsewhere in the design')).toBeVisible();
});

test('settings that each row has of its own, a range of days and a list of numbers', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'Calendar, Sparkline, Stat, Text',
    `const FIGURES = [
  { name: 'Boats', shown: '12' },
  { name: 'Berths', shown: '40' },
];
const total = (list: { shown: string }[]) => String(list.length);`,
    `{FIGURES.map((f) => (
        <Stat key={f.name} label={f.name} value={f.shown} style={{ height: 80 }} />
      ))}
      <Stat label="All" value={total(FIGURES)} style={{ height: 80 }} />
      <Sparkline label="Boats" values={[3, 5]} />
      <Calendar mode="range" selected={{ from: new Date(2030, 4, 6), to: new Date(2030, 4, 9) }} />`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.getByText('Berths').waitFor();
  const pick = async (what: ReturnType<typeof frame.locator>, name: string) => {
    const [x, y] = await what.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [box.x + 4, box.y + box.height / 2] as const;
    });
    await canvas.click('Launch poster', x, y, ['ControlOrMeta']);
    await expect(canvas.properties.getByRole('heading', { level: 2 })).toHaveText(name);
  };
  await pick(frame.locator('.k-stat').nth(1), 'Stat');
  await expect(canvas.properties).toContainText('Shown 2 times');
  const label = canvas.properties.getByLabel('Label', { exact: true });
  await expect(label).toHaveValue('Berths');
  await label.fill('Places');
  await page.keyboard.press('Enter');
  await has(engine, /name: ["']Places["'], shown: '40'/);

  // What a function works out is for Claude.
  await pick(frame.locator('.k-stat').nth(2), 'Stat');
  await expect(
    canvas.properties.getByRole('button', { name: 'Value: worked out by the design. Ask AI' }),
  ).toBeVisible();

  await pick(frame.locator('.k-sparkline'), 'Sparkline');
  await canvas.field('Values').click();
  await page.getByRole('dialog', { name: 'Values' }).getByLabel('Number 2').fill('8');
  await page.keyboard.press('Tab');
  await has(engine, /values=\{\[3, 8\]\}/);
  await page.keyboard.press('Escape');

  await pick(frame.locator('.k-calendar'), 'Calendar');
  await page.getByLabel('To', { exact: true }).fill('2030-05-12');
  await page.keyboard.press('Enter');
  await has(engine, /to: new Date\(2030, 4, 12\)/);
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('May 6, 2030');
});

test('a group keeps everything where it was in a grid, a spread row and a growing one', async ({
  engine,
  canvas,
  page,
}) => {
  const box = (name: string, style = '') =>
    `<div style={{ height: 24, background: 'tan'${style} }}>${name}</div>`;
  await draw(
    engine,
    'Text',
    '',
    `<div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        ${box('G1')}${box('G2')}${box('G3')}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20 }}>
        ${box('S1', ', width: 90')}${box('S2', ', width: 60')}${box('S3', ', width: 80')}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
        ${box('F1', ', flex: 1')}${box('F2', ', flex: 1')}${box('F3', ', flex: 1')}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
        ${box('A1 and its words', ', flex: 1')}${box('A2', ', width: 60, marginLeft: 6')}${box('A3', ', flex: 1')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        ${box('M1', ', marginTop: 8')}${box('M2', ', marginTop: 8')}${box('M3', ', marginTop: 8')}
      </div>
      <div style={{ display: 'grid', justifyItems: 'center', gap: 6, marginTop: 8 }}>
        ${box('C1', ', width: 200')}${box('C2', ', width: 90')}${box('C3', ', width: 60')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginTop: 8 }}>
        ${box('W1', ", gridColumn: 'span 2'")}${box('W2')}${box('W3')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 100px)', justifyContent: 'center', gap: 12, marginTop: 8 }}>
        ${box('J1')}${box('J2')}${box('J3')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 8 }}>
        <div style={{ display: 'grid', gridColumn: 'span 3', gridTemplateColumns: 'subgrid' }}>
          ${box('B1')}${box('B2')}${box('B3')}
        </div>
      </div>
      <div style={{ display: 'flex', marginTop: 8 }}>
        ${box('R1', ', width: 60')}${box('R2', ", width: 60, marginLeft: 'auto'")}
      </div>`,
  );
  const frame = canvas.frame('Launch poster');
  await frame.getByText('F3').waitFor();
  const places = () =>
    frame.locator('div[style*="tan"]').evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [el.textContent, ...[x, y, width, height].map(Math.round)].join(' ');
      }),
    );
  const before = await places();
  expect(before).toHaveLength(29);
  // It shows its layers.
  await canvas.click('Launch poster', 60, 60);
  for (const row of ['G', 'S', 'F', 'A', 'M', 'C', 'W', 'J', 'B', 'R']) {
    const layer = (n: number) => canvas.layers.getByText(new RegExp(`^${row}${n}`));
    await layer(1).click();
    await layer(2).click({ modifiers: ['Shift'] });
    await expect(canvas.properties.getByText('2 elements')).toBeVisible();
    const was = await frame.locator('div').count();
    await page.keyboard.press('Control+g');
    await expect(frame.locator('div')).toHaveCount(was + 1);
    await expect.poll(places, row).toEqual(before);
  }
});

test('words that come from sample data are typed over in the set that is shown', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', {
    artboard: 'poster',
    based_on,
    source: `export const samples = {
  few: { rows: [{ who: 'Ines' }] },
  many: { rows: [{ who: 'Tobias' }, { who: 'Oskar' }] },
};

export default function Poster({ sample = samples.few }) {
  const { rows } = sample;
  return (
    <main style={{ padding: 40 }}>
      {rows.map((row) => <p key={row.who} style={{ height: 24 }}>{row.who}</p>)}
      <b>{rows.length > 1 ? 'Several' : 'One'}</b>
    </main>
  );
}
`,
  });
  const frame = canvas.frame('Launch poster');
  await frame.getByText('Ines').waitFor();
  const middle = async (words: string) => {
    const box = await frame.getByText(words).evaluate((el) => {
      const { x, y, height } = el.getBoundingClientRect();
      return { x, y: y + height / 2 };
    });
    return canvas.at('Launch poster', box.x + 10, box.y);
  };
  const type = async (was: string, words: string) => {
    const at = await middle(was);
    await page.keyboard.down('Control');
    await page.mouse.click(...at);
    await page.keyboard.up('Control');
    await page.waitForTimeout(600);
    await page.mouse.dblclick(...at);
    await expect(frame.locator('[contenteditable]')).toHaveCount(1);
    await page.keyboard.press('Control+a');
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
  };
  await type('Ines', 'Mara');
  await has(engine, /few: \{ rows: \[\{ who: .Mara. \}/);

  await canvas.label('Launch poster').click();
  await canvas.choose('Shows', 'Many');
  await type('Oskar', 'Priya');
  await has(engine, /who: .Tobias. \}, \{ who: .Priya. \}/);
  expect(engine.source('poster')).toMatch(/who: .Mara./);

  // What is worked out from it says so.
  await page.mouse.dblclick(...(await middle('Several')));
  await expect(page.getByText('These words come from the sample data or from code')).toBeVisible();
});

test('an element with sample data changes places like any other', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', {
    artboard: 'poster',
    based_on,
    source: `export const samples = { one: { title: 'Mara' }, two: { title: 'Oskar' } };

export default function Poster({ sample = samples.one }) {
  return (
    <main style={{ padding: 40 }}>
      <p>First</p>
      <p>Second</p>
      <p>{sample.title}</p>
      <p>Fourth</p>
    </main>
  );
}
`,
  });
  const words = canvas.frame('Launch poster').getByText('Mara');
  await words.waitFor();
  const at = await words.evaluate((el) => el.getBoundingClientRect().y + 5);
  await canvas.click('Launch poster', 60, at, ['ControlOrMeta']);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await has(engine, /First[^]*Second[^]*Fourth[^]*sample\.title/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await has(engine, /First[^]*sample\.title[^]*Second[^]*Fourth/);
});

test('undo takes back what was typed in the table, from inside it', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    'BarChart',
    `const ROWS = [
  { month: 'Jan', amount: 31 },
  { month: 'Feb', amount: 28 },
];`,
    `<BarChart label="Berths" data={ROWS} x="month" series={[{ key: 'amount', label: 'Amount' }]} />`,
  );
  const chart = canvas.frame('Launch poster').locator('.k-chart');
  await chart.waitFor();
  await canvas.click('Launch poster', 200, 150);
  await canvas.field('Data').click();
  const table = page.getByRole('dialog', { name: 'Data' });
  const jan = table.getByLabel('Amount, Jan');
  await expect(table.getByLabel('Month, Jan')).toBeFocused();

  // What the table would hide is beside it.
  const [shown, over] = [(await chart.boundingBox())!, (await table.boundingBox())!];
  expect(shown.x).toBeGreaterThanOrEqual(0);
  expect(shown.x + shown.width).toBeLessThanOrEqual(over.x);

  await jan.fill('77');
  await page.keyboard.press('Enter');
  await has(engine, /amount: 77/);
  await expect(table.getByLabel('Amount, Feb')).toBeFocused();
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31/);
  await expect(jan).toHaveValue('31');
  await page.keyboard.press('Control+Shift+z');
  await has(engine, /amount: 77/);
  await expect(jan).toHaveValue('77');

  // What is being typed is taken back first, by the browser.
  await jan.click();
  await page.keyboard.press('End');
  await page.keyboard.type('5');
  await expect(jan).toHaveValue('775');
  await page.keyboard.press('Control+z');
  await expect(jan).toHaveValue('77');
  await has(engine, /amount: 77/);
  await page.keyboard.press('Control+z');
  await has(engine, /amount: 31/);

  // The cell that had the keyboard can go with it.
  await table.getByRole('button', { name: 'Add row' }).click();
  await expect(table.getByLabel('Month, Row 3')).toBeFocused();
  await has(engine, /month: ["']["']/);
  await page.keyboard.press('Control+z');
  await expect(table.getByLabel('Month, Row 3')).toHaveCount(0);
  await expect(table.getByLabel('Month, Feb')).toBeFocused();
  await expect(table).toBeVisible();
});

test('a day in a table is picked from a month', async ({ engine, canvas, page }) => {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await draw(
    engine,
    'Calendar',
    '',
    `<Calendar mode="multiple" defaultMonth={new Date(2030, 4, 1)} selected={[new Date(2030, 4, 14), new Date(2030, 4, 15)]} />`,
  );
  await canvas.frame('Launch poster').locator('.k-calendar').waitFor();
  await canvas.click('Launch poster', 100, 100);
  await canvas.field('Days').click();
  const table = page.getByRole('dialog', { name: 'Days' });
  await table
    .getByRole('button', { name: /pick a day/ })
    .last()
    .click();
  const days = page.getByRole('dialog', { name: /^Calendar for/ });
  await days.getByRole('button', { name: 'The month after' }).click();
  await days.getByRole('button', { name: 'Monday, June 3, 2030' }).click();
  await has(engine, /new Date\(2030, 5, 3\)/);
  await expect(table).toBeVisible();
  expect(wrong).toEqual([]);
});

test('a piece that was inserted gets as wide as it is made', async ({ engine, canvas, page }) => {
  const code = () => engine.source('inbox');
  await canvas.label('Inbox').first().click();
  await page.keyboard.press('i');
  await expect(page.getByRole('searchbox', { name: 'Search components' })).toBeFocused();
  await page.keyboard.type('bar chart');
  await page.keyboard.press('Enter');
  await expect(canvas.properties.getByRole('heading', { name: 'Bar chart' })).toBeVisible();
  await expect.poll(code).toMatch(/<BarChart[^>]*maxWidth/s);
  const zoom = (await page.locator('iframe[title="Inbox"]').boundingBox())!.width / 960;
  const wide = async () => (await canvas.picked.boundingBox())!.width / zoom;
  await canvas.properties.getByRole('textbox', { name: 'Width' }).fill('700');
  await page.keyboard.press('Enter');
  await expect.poll(wide).toBeGreaterThan(690);
  await expect.poll(code).toMatch(/width: 700/);
  expect(await wide()).toBeLessThan(710);
  expect(code()).not.toMatch(/maxWidth: \d/);
});
