import { showReaderMenu } from './reader-helpers';
import { test, expect } from '@playwright/test';

test('正式预览首次加载后，断网刷新仍能打开书架和本地书籍', async ({ page, context }) => {
  test.skip(!process.env.QIDU_TEST_OFFLINE, 'Offline cache is tested against the production preview only.');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.book-card')).toHaveCount(5);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h2')).toBeVisible();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.book-card')).toHaveCount(5);
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] p').first()).toContainText('到达小镇时');
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByLabel('夜读背景').click();
  await page.getByLabel('关闭弹窗').click();
  await expect(page.locator('.reader-shell')).toHaveClass(/theme-night/);
  expect(errors).toEqual([]);
  await context.setOffline(false);
});
