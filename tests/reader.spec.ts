import { showReaderMenu } from './reader-helpers';
import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { mkdir } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '我的书房.' })).toBeVisible();
});

async function importFiles(page: import('@playwright/test').Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  await page.getByLabel('选择书籍文件').setInputFiles(files);
  await expect(page.getByRole('button', { name: /去书架看看|返回书架/ })).toBeVisible();
}
async function storage(page: import('@playwright/test').Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!));
}

test('书房初始状态、搜索、排序、筛选和视图切换', async ({ page }) => {
  await mkdir('qa', { recursive: true });
  await expect(page.locator('.book-card')).toHaveCount(5);
  expect((await storage(page)).records).toEqual({});
  await page.screenshot({ path: 'qa/01-library-desktop.png', fullPage: true });
  await page.getByLabel('搜索书名或作者').fill('星光');
  await expect(page.locator('.book-card')).toHaveCount(1);
  await page.getByLabel('清除搜索').click();
  await page.getByRole('tab', { name: '正在阅读' }).click();
  await expect(page.getByText('下一页的故事，等你翻开')).toBeVisible();
  await page.getByRole('tab', { name: '全部书籍' }).click();
  await page.getByLabel('列表视图').click();
  await expect(page.locator('.book-grid')).toHaveClass(/list-view/);
  await page.getByLabel('书籍排序').selectOption('title');
  const titles = await page.locator('.book-card h3').allTextContents();
  expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'zh-CN')));
  await page.getByLabel('封面视图').click();
  await expect(page.locator('.book-grid')).not.toHaveClass(/list-view/);
});

test('真实计时、离开暂停、按书独立记录、进度刷新恢复', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await page.bringToFront();
  await expect.poll(async () => (await storage(page)).records['sample-0'].seconds).toBeGreaterThan(1);
  await page.locator('.reader-chapter[data-current=true]').evaluate(element => {
    const viewport = document.querySelector('.reader-viewport')!;
    viewport.scrollTop += element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + element.clientHeight * 0.44 - 30;
  });
  await expect.poll(async () => (await storage(page)).records['sample-0'].anchor).toBeCloseTo(0.44, 1);
  await page.reload();
  await expect(page.locator('.reader-chapter[data-current=true] h2')).toHaveText('第一章 风从山间来');
  await expect.poll(() => page.locator('.reader-chapter[data-current=true]').evaluate(element => (30 - (element.getBoundingClientRect().top - document.querySelector('.reader-viewport')!.getBoundingClientRect().top)) / element.clientHeight)).toBeCloseTo(0.44, 1);
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  const before = (await storage(page)).records['sample-0'].seconds;
  await page.waitForTimeout(1400);
  expect((await storage(page)).records['sample-0'].seconds).toBe(before);
  await page.getByRole('button', { name: '阅读《长街的风》' }).click();
  await expect.poll(async () => (await storage(page)).records['sample-1'].seconds).toBeGreaterThan(1);
  expect((await storage(page)).records['sample-0'].seconds).toBe(before);
});

test('阅读页隐藏或失去焦点暂停计时，回来继续', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await page.bringToFront();
  await expect.poll(async () => (await storage(page)).records['sample-0'].seconds).toBeGreaterThan(1);
  // Headless Edge keeps every tab visible; dispatch the real browser lifecycle events explicitly.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('blur'));
  });
  await page.waitForTimeout(250);
  const before = (await storage(page)).records['sample-0'].seconds;
  await page.waitForTimeout(1600);
  expect((await storage(page)).records['sample-0'].seconds).toBe(before);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect.poll(async () => (await storage(page)).records['sample-0'].seconds).toBeGreaterThan(before + 0.5);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const unfocused = (await storage(page)).records['sample-0'].seconds;
  await page.waitForTimeout(1300);
  expect((await storage(page)).records['sample-0'].seconds).toBe(unfocused);
});

test('目录、翻页、字号、背景、模式切换和翻页边界', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await page.getByRole('button', { name: /02.*第二章/ }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h2')).toHaveText('第二章 时间的另一种刻度');
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '左右翻页', exact: true }).click();
  await page.getByLabel('增大字号').click();
  await page.getByLabel('青苔背景').click();
  await page.getByLabel('关闭弹窗').click();
  await expect(page.locator('.reader-viewport')).toHaveClass(/is-paged/);
  await expect(page.locator('.reader-shell')).toHaveClass(/theme-sage/);
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('1 /');
  await page.waitForTimeout(350);
  const count = Number((await page.locator('.reader-turn-buttons>span').textContent())!.match(/\/ (\d+)/)![1]);
  expect(count).toBeGreaterThan(1);
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('2 /');
  await page.getByRole('button', { name: '上一页', exact: true }).click();
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('1 /');
  await page.screenshot({ path: 'qa/03-reader-desktop.png', fullPage: true });
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '上下滚动', exact: true }).click();
  await page.getByLabel('关闭弹窗').click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架' }).click();
  await page.reload();
  const state = await storage(page);
  expect(state.settings).toMatchObject({ fontSize: 21, theme: 'sage', mode: 'scroll' });
});

test('导入 TXT 和 Markdown、目录识别、脚本隔离和重复去重', async ({ page }) => {
  const txt = Buffer.from('第一章 相逢\n这里是导入的第一章。\n\n第二章 归来\n这里是第二章的正文。');
  await importFiles(page, [
    { name: '相逢.txt', mimeType: 'text/plain', buffer: txt },
    { name: '旅途.md', mimeType: 'text/markdown', buffer: Buffer.from('---\ntitle: 旅途日记\nauthor: 旅人\n---\n# 出发\n这是 **粗体** 和 *斜体*。\n\n<script>window.injected=true</script>\n<img src=x onerror="window.injected=true">\n\n## 归途\n- 第一站\n- 第二站\n\n```js\nconst hello = 1;\n```') },
  ]);
  await expect(page.getByText('2 章 · 已保存到本地')).toHaveCount(2);
  await page.getByRole('button', { name: /去书架看看/ }).click();
  await expect(page.locator('.book-card')).toHaveCount(7);
  await page.getByRole('button', { name: '阅读《旅途日记》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] strong')).toHaveText('粗体');
  expect(await page.evaluate(() => (window as Window & { injected?: boolean }).injected)).toBeUndefined();
  await expect(page.locator('.reader-chapter[data-current=true] script')).toHaveCount(0);
  await expect(page.locator('.reader-chapter[data-current=true] img')).toHaveCount(0);
  await showReaderMenu(page);
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await expect(page.locator('.toc-list button')).toHaveCount(2);
  await page.getByLabel('关闭弹窗').click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架' }).click();
  await importFiles(page, [{ name: '另一个文件名.txt', mimeType: 'text/plain', buffer: txt }]);
  await expect(page.getByText('这本书已在书架中，保留原有进度')).toBeVisible();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await expect(page.locator('.book-card')).toHaveCount(7);
  await page.reload();
  await expect(page.locator('.book-card')).toHaveCount(7);
});

test('导入实际 EPUB，按 spine 排序并解析内嵌图片', async ({ page }) => {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('OPS/book.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>真正的电子书</dc:title><dc:creator>测试作者</dc:creator></metadata><manifest><item id="second" href="text/second.xhtml" media-type="application/xhtml+xml"/><item id="first" href="text/first.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/><item id="cover" href="images/cover.png" properties="cover-image" media-type="image/png"/></manifest><spine><itemref idref="first"/><itemref idref="second"/></spine></package>');
  zip.file('OPS/nav.xhtml', '<html><body><nav><ol><li><a href="text/first.xhtml">在山中</a></li><li><a href="text/second.xhtml">在海边</a></li></ol></nav></body></html>');
  zip.file('OPS/text/first.xhtml', '<html><body><h1>第一章 山</h1><p>从山的这一边开始。</p><img src="../images/cover.png"/><a href="second.xhtml">去海边</a></body></html>');
  zip.file('OPS/text/second.xhtml', '<html><body><h1>第二章 海</h1><p>来到了海边。</p></body></html>');
  zip.file('OPS/images/cover.png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=', { base64: true });
  await importFiles(page, [{ name: 'test.epub', mimeType: 'application/epub+zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) }]);
  await expect(page.getByText('2 章 · 已保存到本地')).toBeVisible();
  await page.getByRole('button', { name: /去书架看看/ }).click();
  await page.getByRole('button', { name: '阅读《真正的电子书》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h1')).toHaveText('第一章 山');
  await expect(page.locator('.reader-chapter[data-current=true] img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await page.getByRole('link', { name: '去海边' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h1')).toHaveText('第二章 海');
});

test('空文件、损坏 EPUB 和不支持格式都有明确反馈', async ({ page }) => {
  await importFiles(page, [
    { name: '空白.txt', mimeType: 'text/plain', buffer: Buffer.from('') },
    { name: '损坏.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('not a zip') },
    { name: '旧文档.doc', mimeType: 'application/msword', buffer: Buffer.from('something') },
  ]);
  await expect(page.locator('.import-result.error')).toHaveCount(3);
  await expect(page.getByText('文件是空的，请选择有内容的书籍。')).toBeVisible();
  await expect(page.getByText('这不是有效的 EPUB 文件，或文件已经损坏。')).toBeVisible();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await expect(page.locator('.book-card')).toHaveCount(5);
});

test('读完状态、移除确认、重载后不会重新塞入示例', async ({ page }) => {
  await page.getByLabel('山海之间的详情与管理').click();
  await page.getByRole('button', { name: '标记读完', exact: true }).click();
  await expect(page.getByRole('button', { name: '标记未读完' })).toBeVisible();
  await page.getByLabel('关闭弹窗').click();
  await page.getByRole('tab', { name: '已经读完' }).click();
  await expect(page.locator('.book-card')).toHaveCount(1);
  await page.getByLabel('山海之间的详情与管理').click();
  await page.getByRole('button', { name: '移出书架', exact: true }).click();
  await page.getByRole('button', { name: '保留这本书' }).click();
  await page.getByRole('button', { name: '移出书架', exact: true }).click();
  await page.getByRole('button', { name: '确认移除' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('tab', { name: '全部书籍' }).click();
  await expect(page.locator('.book-card')).toHaveCount(4);
  await page.reload();
  await expect(page.locator('.book-card')).toHaveCount(4);
});

test('手机书架与阅读无横向溢出，支持触摸翻页', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'qa/02-library-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '左右翻页', exact: true }).click();
  await page.getByLabel('关闭弹窗').click();
  await page.waitForTimeout(350);
  await page.locator('.reader-viewport').evaluate(element => {
    const start = new Event('touchstart', { bubbles: true });
    Object.defineProperty(start, 'changedTouches', { value: [{ identifier: 0, target: element, clientX: 320, clientY: 350 }] });
    element.dispatchEvent(start);
    const end = new Event('touchend', { bubbles: true });
    Object.defineProperty(end, 'changedTouches', { value: [{ identifier: 0, target: element, clientX: 80, clientY: 355 }] });
    element.dispatchEvent(end);
  });
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('2 /');
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'qa/04-reader-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('偏好保存、统计数据准确、页面没有脚本报错', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('.main-nav').getByRole('link', { name: '阅读偏好' }).click();
  await page.getByLabel('每日阅读目标').selectOption('45');
  await page.getByLabel('夜读背景').click();
  await page.getByRole('button', { name: '黑体', exact: true }).click();
  await page.getByLabel('增大字号').click();
  await page.screenshot({ path: 'qa/06-settings-desktop.png', fullPage: true });
  await page.reload();
  await expect(page.getByLabel('每日阅读目标')).toHaveValue('45');
  await expect(page.getByRole('button', { name: '黑体', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.main-nav').getByRole('link', { name: '阅读时光' }).click();
  await expect(page.locator('.stat-card>strong').first()).toHaveText('0 秒');
  await expect(page.locator('.stats-goal h2')).toHaveText('每天 45 分钟');
  await page.screenshot({ path: 'qa/05-stats-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.locator('.mobile-nav').getByRole('link', { name: '偏好' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: '恢复默认', exact: true }).click();
  expect((await storage(page)).settings).toMatchObject({ fontSize: 20, theme: 'paper', mode: 'scroll', font: 'serif', dailyGoal: 30 });
  expect(errors).toEqual([]);
});
