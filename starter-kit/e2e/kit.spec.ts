import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const kit = path.resolve(import.meta.dirname, '../kit');
const examples = readdirSync(path.join(kit, 'examples'))
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => f.slice(0, -4));
const catalog: { components: { name: string; element?: boolean }[] } = JSON.parse(
  readFileSync(path.join(kit, 'components/catalog.json'), 'utf8'),
);
const noElement = new Set(catalog.components.filter((c) => c.element === false).map((c) => c.name));

// Radix keeps focus inside an open menu with hidden stops: the page behind an open Select, and the
// proxy that carries focus into a NavigationMenu. axe sees them as hidden things that take focus.
const FOCUS_GUARDS = new Map([
  ['select', 'aria-hidden-focus: #root'],
  ['navigation-menu', 'aria-hidden-focus: span'],
]);

async function open(page: Page, example: string, theme: string, fidelity = 'full') {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  const screen = example === 'screen' || example === 'screen-page';
  await page.setViewportSize(screen ? { width: 1280, height: 800 } : { width: 760, height: 460 });
  await page.emulateMedia({
    colorScheme: theme === 'dark' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  });
  await page.goto(`/?example=${example}&theme=${theme}&fidelity=${fidelity}`);
  await page.locator('[data-ready]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return problems;
}

for (const example of examples) {
  test.describe(example, () => {
    for (const theme of ['light', 'dark']) {
      test(`looks right and passes axe in ${theme}`, async ({ page }) => {
        const problems = await open(page, example, theme);
        expect(problems).toEqual([]);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const found = violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
        expect(found.filter((v) => v !== FOCUS_GUARDS.get(example))).toEqual([]);
        await expect(page).toHaveScreenshot(`${example}-${theme}.png`);
      });
    }

    test('puts each element’s id on the page once', async ({ page }) => {
      await open(page, example, 'light');
      const { given, found, repeated } = await page.evaluate(() => {
        const ids = [...document.querySelectorAll<HTMLElement>('[data-dc-id]')].map(
          (e) => e.dataset.dcId!,
        );
        return {
          given: [...window.elementIds],
          found: ids.map((id) => id.replace(/-\d+$/, '')),
          repeated: ids.filter((id, i) => ids.indexOf(id) !== i),
        };
      });
      expect(repeated).toEqual([]);
      // A trigger with asChild gives way to its child's own id; the rest here are closed or empty.
      const hidden = (name: string) =>
        noElement.has(name) ||
        /(Trigger|Close)$/.test(name) ||
        ['CommandEmpty', 'Toaster'].includes(name) ||
        (example === 'context-menu' && name.startsWith('ContextMenu'));
      expect(given.filter((name) => !found.includes(name) && !hidden(name))).toEqual([]);
    });
  });
}

for (const example of ['screen', 'screen-page', 'field']) {
  test(`${example} turns into a wireframe with one switch`, async ({ page }) => {
    await open(page, example, 'light', 'wireframe');
    await expect(page).toHaveScreenshot(`${example}-wireframe.png`);
    const coloured = await page.evaluate(() => {
      const grey = (c: string) => {
        const [r, g, b] = (/rgba?\(([^)]+)\)/.exec(c)?.[1] ?? '0,0,0').split(',').map(Number);
        return r === g && g === b;
      };
      return [...document.querySelectorAll('body, body *')]
        .filter((e) => {
          const s = getComputedStyle(e);
          return !grey(s.color) || !grey(s.backgroundColor);
        })
        .map((e) => e.className);
    });
    expect(coloured).toEqual([]);
  });
}

test('the kit’s own fonts are the ones drawn', async ({ page }) => {
  await open(page, 'typography', 'light');
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.style}`),
  );
  const names = loaded.map((f) => f.replaceAll('"', ''));
  for (const font of [
    'Geist normal',
    'Geist Mono normal',
    'Source Serif 4 normal',
    'Source Serif 4 italic',
  ]) {
    expect(names).toContain(font);
  }
});

test('a dialog opens, traps the keyboard and gives focus back', async ({ page }) => {
  await open(page, 'dialog', 'light');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  const trigger = page.getByRole('button', { name: 'Ask a question' });
  await trigger.click();
  await expect(page.getByRole('dialog', { name: 'Ask Jonas a question' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('a combobox picks by typing', async ({ page }) => {
  await open(page, 'combobox', 'light');
  await page.getByRole('combobox', { name: 'Search people' }).fill('jon');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Approver' })).toHaveText('Jonas Berg');
});

test('a field ties its label, help and error to the control', async ({ page }) => {
  await open(page, 'field', 'light');
  await expect(
    page.getByRole('textbox', { name: 'What do you need?' }),
  ).toHaveAccessibleDescription('One request per item.');
  const cost = page.getByRole('textbox', { name: 'Cost', exact: true });
  await expect(cost).toHaveAttribute('aria-invalid', 'true');
  await expect(cost).toHaveAccessibleDescription('Use digits only, such as 1200.');
  await page.getByText('Tell me when it is decided').click();
  await expect(page.getByRole('switch')).not.toBeChecked();
});

test('a chart reads its values out to the keyboard', async ({ page }) => {
  await open(page, 'line-chart', 'light');
  await page.getByRole('group', { name: /^Spent so far/ }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('status')).toContainText('W2');
  await expect(page.getByRole('status')).toContainText('$12,400');
});

test('a toast shows and says so', async ({ page }) => {
  await open(page, 'toast', 'light');
  await page.getByRole('button', { name: 'Copy the link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
});

test('the components follow a kit that has only the shared tokens', async ({ page }) => {
  await open(page, 'button', 'light');
  // The starter's tokens hang on data-kit; without it only the zero-specificity defaults are left.
  await page.evaluate(() => {
    document.documentElement.removeAttribute('data-kit');
    document.documentElement.style.setProperty('--color-accent', 'rgb(10, 93, 75)');
    document.documentElement.style.setProperty('--color-accent-text', 'white');
  });
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toHaveCSS('background-color', 'rgb(10, 93, 75)');
  await expect(save).toHaveCSS('height', '36px');
});

test('a date picker says what it is for and the date it shows', async ({ page }) => {
  await open(page, 'date-picker', 'light');
  await expect(page.getByRole('button', { name: 'Tuesday, May 14, 2030, selected' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Needed by, May 15, 2030' })).toBeFocused();
});

async function openCase(page: Page, name: string) {
  await page.goto(`/?case=${name}&theme=light`);
  await page.locator('[data-ready]').waitFor();
}

// The canvas shows each screen in a frame, and a person may be typing beside it.
for (const example of [
  'select',
  'dropdown-menu',
  'combobox',
  'date-picker',
  'popover',
  'dialog',
  'alert-dialog',
  'sheet',
]) {
  test(`${example} opens in a frame without taking the keyboard`, async ({ page }) => {
    await page.goto('/?case=Gaps');
    await page.evaluate((src) => {
      document.body.innerHTML = '<input id="beside"><iframe width="700" height="450"></iframe>';
      document.querySelector('input')!.focus();
      document.querySelector('iframe')!.src = src;
    }, `/?example=${example}&theme=light`);
    const frame = page.frameLocator('iframe');
    await frame.locator('[data-radix-popper-content-wrapper], [role$="dialog"]').first().waitFor();
    // Radix places and focuses a panel over a few frames.
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('beside');
  });
}

test('a select still takes the keyboard once its frame has it', async ({ page }) => {
  await open(page, 'select', 'light');
  await expect(page.getByRole('option', { name: 'Lisbon' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Oslo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Office' })).toHaveText('Oslo');
});

test('a parent can clear what it controls', async ({ page }) => {
  await openCase(page, 'Controlled');
  const who = page.getByRole('combobox', { name: 'Who' });
  await who.click();
  await page.getByRole('option', { name: 'Mei' }).click();
  await expect(who).toHaveText('Mei');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(who).toHaveText('Choose one');
  await expect(page.getByRole('button', { name: 'Day, Choose a date' })).toBeVisible();
  // One whose parent passes on an undefined value keeps its own.
  const owner = page.getByRole('combobox', { name: 'Owner' });
  await expect(owner).toHaveText('Mei');
  await owner.click();
  await page.getByRole('option', { name: 'Jonas' }).click();
  await expect(owner).toHaveText('Jonas');
});

test('every control follows its field', async ({ page }) => {
  await openCase(page, 'Fields');
  await page.getByText('Email').click();
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
  await expect(page.getByRole('radio')).toBeDisabled();
  const slider = page.getByRole('slider', { name: 'Share' });
  await expect(slider).toHaveAttribute('aria-invalid', 'true');
  await expect(slider).toHaveAccessibleDescription('Pick 50 or more.');
  const code = page.getByRole('textbox', { name: 'Sign-in code' });
  await expect(code).toHaveAccessibleDescription('Ask for a new code.');
  await code.focus();
  const paste = (text: string) =>
    code.evaluate((input, t) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', t);
      input.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    }, text);
  await paste('123');
  await paste('45-6');
  await expect(code).toHaveValue('123456');
  await page.keyboard.press('Home');
  await page.keyboard.type('9');
  await expect(code).toHaveValue('123456');
  await paste('654 321');
  await expect(code).toHaveValue('654321');
  await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toHaveValue('123456');
  await page.getByRole('button', { name: 'Next row' }).click();
  await page.getByText('Amount').click();
  await expect(page.getByRole('textbox', { name: 'Amount' })).toBeFocused();
});

test('a dropzone takes only what it asks for', async ({ page }) => {
  await openCase(page, 'Fields');
  await page.locator('.k-dropzone').evaluate((zone) => {
    const dataTransfer = new DataTransfer();
    for (const [name, type] of [
      ['run.exe', 'application/octet-stream'],
      ['plan.PDF', 'application/pdf'],
      ['photo.png', 'image/png'],
    ]) {
      dataTransfer.items.add(new File(['x'], name!, { type }));
    }
    zone.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('output')).toHaveText('plan.PDF');
});

test('sizes and directions change what is drawn', async ({ page }) => {
  await openCase(page, 'Sizes');
  const height = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!.height;
  expect(await height(page.getByRole('button', { name: 'Small' }))).toBe(28);
  expect(await height(page.getByRole('button', { name: 'Large' }))).toBe(44);
  expect(await height(page.locator('.k-input-group').first())).toBe(44);
  expect(await height(page.locator('.k-input-group').last())).toBe(28);
  const range = (await page.locator('.k-slider-range').boundingBox())!;
  expect(range.height).toBeGreaterThan(range.width * 5);
  const [one, two] = await page.locator('.k-toggle-group .k-toggle').all();
  expect((await two!.boundingBox())!.y).toBeGreaterThan((await one!.boundingBox())!.y);
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
});

test('parts go the way of the words around them, also when that changes', async ({ page }) => {
  await openCase(page, 'Languages');
  await expect(page.locator('output')).toHaveText('there');
  const parts = ['.k-scroll', '.k-tabs', '.k-calendar', '.k-dialog', '.k-slider'];
  const back = page.getByRole('button', { name: 'Previous page', includeHidden: true });
  const on = page.getByRole('button', { name: 'Next page', includeHidden: true });
  const swapped = async () => (await back.boundingBox())!.x > (await on.boundingBox())!.x;
  for (const dir of ['rtl', 'ltr', 'rtl']) {
    for (const part of parts) await expect(page.locator(part)).toHaveAttribute('dir', dir);
    await expect.poll(swapped).toBe(dir === 'rtl');
    await expect(page.locator('span[hidden]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Switch', includeHidden: true }).dispatchEvent('click');
  }
});

test('a busy button ignores presses, also around a link', async ({ page }) => {
  await openCase(page, 'Busy');
  // Playwright waits for a disabled look to end, which is the point here.
  await page.getByRole('button', { name: 'Save' }).click({ force: true });
  await page.getByRole('link', { name: 'Send' }).click({ force: true });
  await expect(page.getByRole('link', { name: 'Send' })).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('output')).toHaveText('0');
  expect(page.url()).not.toContain('#next');
});

test('padding on one side survives a change to the rest', async ({ page }) => {
  await openCase(page, 'Padding');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByTestId('axis')).toHaveCSS('padding', '24px 32px');
  await expect(page.getByTestId('style')).toHaveCSS('padding', '10px');
});

test('style and id land on the outermost element of a part with a wrapper', async ({ page }) => {
  await openCase(page, 'Outermost');
  for (const [id, box] of [
    ['search', '.k-command-search'],
    ['title', '.k-accordion-header'],
  ]) {
    const element = page.locator(`[data-dc-id="${id}"]`);
    await expect(element).toHaveCount(1);
    await expect(page.locator(box!)).toHaveAttribute('data-dc-id', id!);
    await expect(element).toHaveCSS('padding-left', '40px');
  }
});

test('a line chart draws a value that stands alone', async ({ page }) => {
  await openCase(page, 'Gaps');
  await expect(page.locator('.k-chart-plot circle:not(.k-chart-dot)')).toHaveCount(2);
});
