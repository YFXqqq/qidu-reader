import { showReaderMenu } from './reader-helpers';
import { test, expect } from '@playwright/test';
import JSZip from 'jszip';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.book-card')).toHaveCount(5);
});
async function upload(page: import('@playwright/test').Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  await page.getByLabel('选择书籍文件').setInputFiles(files);
  await expect(page.getByRole('button', { name: /去书架看看|返回书架/ })).toBeVisible();
}

test('TXT 的 UTF-16、GBK 编码与 HTML 格式可正常阅读', async ({ page }) => {
  // GBK bytes for 中文测试; cover both fallback decoding and BOM detection.
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4]);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('第一章 编码之旅\n这是一段 UTF-16 中文正文。', 'utf16le')]);
  await upload(page, [
    { name: '旧编码.txt', mimeType: 'text/plain', buffer: gbk },
    { name: '宽字符.txt', mimeType: 'text/plain', buffer: utf16 },
    { name: 'article.html', mimeType: 'text/html', buffer: Buffer.from('<!doctype html><html><head><title>午后散文</title><style>body{display:none}</style></head><body><h1>有阳光的午后</h1><p>一杯茶，一本书。</p><iframe src="https://example.com"></iframe></body></html>') },
  ]);
  await expect(page.locator('.import-result.done')).toHaveCount(3);
  await page.getByRole('button', { name: /去书架看看/ }).click();
  await page.getByRole('button', { name: '阅读《旧编码》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] p')).toHaveText('中文测试');
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await page.getByRole('button', { name: '阅读《宽字符》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h2')).toHaveText('第一章 编码之旅');
  await expect(page.locator('.reader-chapter[data-current=true] p')).toContainText('UTF-16 中文正文');
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await page.getByRole('button', { name: '阅读《午后散文》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] h1')).toHaveText('有阳光的午后');
  await expect(page.locator('.reader-chapter[data-current=true] iframe,.reader-chapter[data-current=true] style')).toHaveCount(0);
});

test('EPUB 2 的 NCX 目录名称可识别', async ({ page }) => {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/content.opf"/></rootfiles></container>');
  zip.file('OPS/content.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>旧版电子书</dc:title><dc:creator>作者</dc:creator></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="toc"><itemref idref="c1"/></spine></package>');
  zip.file('OPS/toc.ncx', '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="one"><navLabel><text>来自 NCX 的第一章</text></navLabel><content src="c1.xhtml"/></navPoint></navMap></ncx>');
  zip.file('OPS/c1.xhtml', '<html><body><p>这是一本 EPUB 2 书籍的正文。</p></body></html>');
  await upload(page, [{ name: 'epub2.epub', mimeType: 'application/epub+zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) }]);
  await expect(page.locator('.import-result.done')).toHaveCount(1);
  await page.getByRole('button', { name: /去书架看看/ }).click();
  await page.getByRole('button', { name: '阅读《旧版电子书》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await expect(page.locator('.toc-list strong')).toHaveText('来自 NCX 的第一章');
});

test('翻页进度和阅读模式在重新打开后恢复，左右边界正常', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '左右翻页', exact: true }).click();
  await page.getByLabel('关闭弹窗').click();
  await expect(page.getByRole('button', { name: '上一章', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('2 /');
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await page.getByRole('button', { name: '继续阅读', exact: true }).click();
  await expect(page.locator('.reader-viewport')).toHaveClass(/is-paged/);
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('2 /');
  await page.reload();
  await expect(page.locator('.reader-turn-buttons>span')).toContainText('2 /');
  await showReaderMenu(page);
  await page.getByLabel('全书阅读进度').fill('100');
  await expect(page.locator('.reader-book-title>div>span')).toHaveText('第四章 去有阳光的地方');
  await page.getByRole('button', { name: '读完了', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '又一个故事，留在了心里' })).toBeVisible();
  await page.getByRole('button', { name: '回到我的书房', exact: true }).click();
  await page.getByRole('tab', { name: '已经读完' }).click();
  await expect(page.locator('.book-card')).toHaveCount(1);
});

test('320px 小屏的主要页面和弹窗不产生横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  expect(await width()).toBeLessThanOrEqual(320);
  await page.getByLabel('关闭弹窗').click();
  await page.locator('.mobile-nav').getByRole('link', { name: '偏好' }).click();
  expect(await width()).toBeLessThanOrEqual(320);
  await page.locator('.mobile-nav').getByRole('link', { name: '时光' }).click();
  expect(await width()).toBeLessThanOrEqual(320);
});

test('统计与真实时长一致，删除后的历史时长保留', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await page.bringToFront();
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds)).toBeGreaterThan(1);
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  const seconds = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('qidu-state-v1')!);
    const activityTotal = Object.values(state.activity).reduce<number>((sum, day) => sum + Object.values(day as Record<string, number>).reduce((sub, value) => sub + value, 0), 0);
    return { book: state.records['sample-0'].seconds, activity: activityTotal };
  });
  expect(seconds.activity).toBeCloseTo(seconds.book, 2);
  await page.getByLabel('山海之间的详情与管理').click();
  await page.getByRole('button', { name: '移出书架', exact: true }).click();
  await page.getByRole('button', { name: '确认移除', exact: true }).click();
  await page.locator('.main-nav').getByRole('link', { name: '阅读时光' }).click();
  await expect(page.locator('.deleted-stats')).toContainText('来自已移出书架的书籍');
  await expect(page.locator('.stat-card>strong').first()).toHaveText(`${Math.floor(seconds.book)} 秒`);
});
