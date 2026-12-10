import { test, expect } from '@playwright/test';
import { showReaderMenu } from './reader-helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '0');
});
const current = '.reader-chapter[data-current=true]';
async function centerTap(page: import('@playwright/test').Page) {
  const box = await page.locator('.reader-viewport').boundingBox();
  await page.locator('.reader-viewport').click({ position: { x: box!.width / 2, y: box!.height / 2 } });
}
async function choosePaged(page: import('@playwright/test').Page) {
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '左右翻页', exact: true }).click();
  await page.getByLabel('关闭弹窗').click();
  await page.getByRole('button', { name: '隐藏菜单', exact: true }).click();
  await page.waitForTimeout(60);
}

test('默认隐藏菜单，中间轻点收放，正文尺寸和位置不变', async ({ page }) => {
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-hidden/);
  await expect(page.getByRole('button', { name: '返回书架', exact: true })).toHaveCount(0);
  const before = await page.locator('.reader-viewport').boundingBox();
  const title = await page.locator(`${current} h2`).boundingBox();
  await centerTap(page);
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-visible/);
  expect(await page.locator('.reader-viewport').boundingBox()).toEqual(before);
  expect(await page.locator(`${current} h2`).boundingBox()).toEqual(title);
  await page.getByRole('button', { name: '隐藏菜单', exact: true }).click();
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-hidden/);
  expect(await page.locator(`${current} h2`).boundingBox()).toEqual(title);
  await page.locator('.reader-viewport').press('Escape');
  await expect(page.getByRole('button', { name: '返回书架', exact: true })).toBeVisible();
});

test('连续跨过三章再向前返回，回收旧章节时正文不跳动', async ({ page }) => {
  for (const next of [1, 2, 3, 2, 1, 0]) {
    const selector = `.reader-chapter[data-chapter-index="${next}"]`;
    await expect(page.locator(selector)).toHaveCount(1);
    const before = await page.locator(selector).evaluate(element => {
      const viewport = document.querySelector('.reader-viewport')!;
      const target = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop + 120 - 30;
      viewport.scrollTop = target;
      return { text: element.querySelector('p')!.textContent, expectedTop: -90 };
    });
    await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', String(next));
    await expect.poll(async () => Math.abs(await page.locator(selector).evaluate(element => element.getBoundingClientRect().top - document.querySelector('.reader-viewport')!.getBoundingClientRect().top) - before.expectedTop)).toBeLessThan(1.2);
    await expect(page.locator(selector).locator('p').first()).toHaveText(before.text!);
    expect(await page.locator('.reader-chapter').count()).toBeLessThanOrEqual(3);
    await page.waitForTimeout(70);
  }
  await expect(page.getByText('— 本章读毕 —')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '前往下一章' })).toHaveCount(0);
});

test('下一页自然跨章，上一页回到前章末页，页面没有空白或旧动画', async ({ page }) => {
  await choosePaged(page);
  const counts: number[] = [];
  for (let chapter = 0; chapter < 3; chapter++) {
    const count = Number(await page.locator('.reader-shell').getAttribute('data-page-count'));
    counts.push(count);
    for (let index = 0; index < count; index++) {
      await page.locator('.reader-viewport').press('ArrowRight');
      await page.waitForTimeout(45);
    }
    await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', String(chapter + 1));
    await expect(page.locator('.reader-shell')).toHaveAttribute('data-page', '0');
    await expect(page.locator(`${current} h2`)).toBeInViewport();
    const metrics = await page.locator('.reader-copy').evaluate(element => ({ transform: getComputedStyle(element).transform, width: element.clientWidth, height: element.clientHeight }));
    expect(metrics.transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
    expect(metrics.height).toBeGreaterThan(500);
    await page.waitForTimeout(60);
  }
  await page.locator('.reader-viewport').press('ArrowLeft');
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '2');
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-page', String(counts[2] - 1));
  const offset = await page.locator('.reader-copy').evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);
  expect(offset).toBeLessThan(0);
});

test('显示菜单不重排翻页，手机点击两侧与滑动可以跨过章节边界', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await choosePaged(page);
  const count = Number(await page.locator('.reader-shell').getAttribute('data-page-count'));
  const before = await page.locator('.reader-copy').boundingBox();
  await centerTap(page);
  expect(Number(await page.locator('.reader-shell').getAttribute('data-page-count'))).toBe(count);
  expect(await page.locator('.reader-copy').boundingBox()).toEqual(before);
  await page.getByRole('button', { name: '隐藏菜单', exact: true }).click();
  for (let i = 0; i < count - 1; i++) { await page.locator('.reader-viewport').press('ArrowRight'); await page.waitForTimeout(40); }
  await page.locator('.reader-viewport').evaluate(element => {
    for (const [type, x] of [['touchstart', 320], ['touchend', 60]] as const) {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'changedTouches', { value: [{ clientX: x, clientY: 350 }] });
      element.dispatchEvent(event);
    }
  });
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '1');
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-page', '0');
  await page.waitForTimeout(500);
  await page.locator('.reader-viewport').click({ position: { x: 20, y: 370 } });
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '0');
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-page', String(count - 1));
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'qa/07-immersive-mobile.png' });
});

test('连续滚动的章节与位置在重开后恢复，并兼容旧记录', async ({ page }) => {
  const second = page.locator('.reader-chapter[data-chapter-index="1"]');
  await second.evaluate(element => {
    const viewport = document.querySelector('.reader-viewport')!;
    viewport.scrollTop += element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + element.clientHeight * 0.42 - 30;
  });
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '1');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0']);
  expect(saved.anchor).toBeCloseTo(0.42, 1);
  await page.reload();
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '1');
  await expect.poll(() => page.locator(current).evaluate(element => (document.querySelector('.reader-viewport')!.scrollTop + 30 - (element.getBoundingClientRect().top - document.querySelector('.reader-viewport')!.getBoundingClientRect().top + document.querySelector('.reader-viewport')!.scrollTop)) / element.clientHeight)).toBeCloseTo(saved.anchor, 2);
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('qidu-state-v1')!);
    delete state.records['sample-0'].anchor;
    state.records['sample-0'].ratio = 0.4;
    state.updatedAt += 100000;
    localStorage.setItem('qidu-state-v1', JSON.stringify(state));
  });
  await page.reload();
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-chapter', '1');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].ratio)).toBeCloseTo(0.4, 1);
});

test('计时更新和滚动不重建正文，也不打断文字选择', async ({ page }) => {
  const text = await page.locator(`${current} p`).first().evaluate(element => {
    (window as any).__readingParagraph = element;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.setStart(element.firstChild!, 0); range.setEnd(element.firstChild!, 12);
    selection.removeAllRanges(); selection.addRange(range);
    return selection.toString();
  });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds)).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.getSelection()!.toString())).toBe(text);
  await page.locator('.reader-viewport').evaluate(element => { element.scrollTop += 120; });
  await page.waitForTimeout(100);
  expect(await page.locator(`${current} p`).first().evaluate(element => element === (window as any).__readingParagraph)).toBe(true);
  expect(await page.evaluate(() => window.getSelection()!.toString())).toBe(text);
});
