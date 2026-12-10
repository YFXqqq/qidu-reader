import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export async function showReaderMenu(page: Page) {
  const reader = page.locator('.reader-shell');
  if (!(await reader.count())) {
    if (new URL(page.url()).hash.startsWith('#/read/')) await expect(reader).toBeVisible();
    else return;
  }
  if ((await reader.getAttribute('class'))?.includes('controls-hidden')) await page.locator('.reader-viewport').press('m');
  await expect(page.locator('.reader-header')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.reader-header')).toBeVisible();
}
