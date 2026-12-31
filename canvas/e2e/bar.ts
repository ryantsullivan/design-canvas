// The top bar, as a person uses it.
import type { Page } from '@playwright/test';

const button = (page: Page, name: string | RegExp) =>
  page
    .locator('.dz-top')
    .getByRole('button', { name, ...(typeof name === 'string' && { exact: true }) });

/** Shows what waits, and hides it again. Its name counts them. */
export const reviewButton = (page: Page) => button(page, /^Review\b/);
export const claudeMenu = (page: Page) => button(page, /^AI\b/);
export const more = (page: Page) => button(page, 'More');

/** Chooses something in the Export menu. */
export async function share(page: Page, name: string | RegExp) {
  await button(page, 'Export').click();
  await page.getByRole('menuitem', { name }).click();
}
/** The dialog that makes files. */
export const openExport = (page: Page) => share(page, /^As a picture/);

/** Opens the menu beside Review, and chooses something in it. */
export async function fromReview(page: Page, name: string) {
  await button(page, 'More for the review').click();
  await page.getByRole('menu').getByText(name, { exact: true }).click();
}
