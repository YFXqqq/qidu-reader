import { test, expect } from '@playwright/test';
import { showReaderMenu } from './reader-helpers';

async function importMarkdown(page: import('@playwright/test').Page, name: string, text: string) {
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  await page.getByLabel('选择书籍文件').setInputFiles({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from(text),
  });
  await expect(page.getByRole('button', { name: /去书架看看|返回书架/ })).toBeVisible();
  await page.getByRole('button', { name: /去书架看看/ }).click();
}

async function selectedText(page: import('@playwright/test').Page) {
  return page.evaluate(() => window.getSelection()?.toString().normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase());
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '我的书房.' })).toBeVisible();
});

test('正文搜索支持重复匹配、跨章、空白折叠、大小写和无结果', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await importMarkdown(page, '寻香记.md', [
    '# 第一章 旧院',
    '',
    '桂花香在院子里。',
    '',
    '桂花落在窗台。',
    '',
    'A **QUIET** moon',
    'shines above.',
    '',
    '# 第二章 月色',
    '',
    '夜色里，桂花再次飘香。',
    '',
    'A quiet moon shines above.',
  ].join('\n'));
  await page.getByRole('button', { name: '阅读《寻香记》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const input = page.getByLabel('搜索正文内容');
  await input.fill('桂花');
  await expect(page.locator('.search-result')).toHaveCount(3);
  await expect(page.locator('.search-result').nth(0)).toContainText('第一章 旧院');
  await expect(page.locator('.search-result').nth(2)).toContainText('第二章 月色');
  await page.locator('.search-result').nth(1).click();
  await expect(page.locator('.reader-chapter[data-current=true] h1, .reader-chapter[data-current=true] h2')).toHaveText('第一章 旧院');
  await expect.poll(() => selectedText(page)).toBe('桂花');
  expect(await page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent)).toBe('桂花落在窗台。');

  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  await page.getByLabel('搜索正文内容').fill('a quiet   moon shines above.');
  await expect(page.locator('.search-result')).toHaveCount(2);
  await page.locator('.search-result').nth(1).click();
  await expect(page.locator('.reader-chapter[data-current=true] h1, .reader-chapter[data-current=true] h2')).toHaveText('第二章 月色');
  await expect.poll(() => selectedText(page)).toBe('a quiet moon shines above.');

  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  await page.getByLabel('搜索正文内容').fill('a quiet moon shines above.');
  await page.locator('.search-result').first().press('Enter');
  await expect.poll(() => selectedText(page)).toBe('a quiet moon shines above.');

  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  await page.getByLabel('搜索正文内容').fill('海底火山');
  await expect(page.locator('.search-empty')).toContainText('没有找到“海底火山”');
});

test('跨粗体的中文句子与表情可搜索定位，键盘选择保留对应结果', async ({ page }) => {
  await importMarkdown(page, '月光.md', '# 月光\n\n月**光落**在窗台上🌙。\n\n第一处月色。\n\n# 归途\n\n第二处月色。');
  await page.getByRole('button', { name: '阅读《月光》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  await page.getByLabel('搜索正文内容').fill('月光落在窗台上🌙');
  await expect(page.locator('.search-result')).toHaveCount(1);
  await page.locator('.search-result').click();
  await expect.poll(() => selectedText(page)).toBe('月光落在窗台上🌙');
  await showReaderMenu(page);
  await page.getByRole('button', { name: '搜索正文' }).click();
  await page.getByLabel('搜索正文内容').fill('月色');
  await expect(page.locator('.search-result')).toHaveCount(2);
  await page.locator('.search-result').nth(1).press('Enter');
  await expect(page.locator('.reader-chapter[data-current=true] h1')).toHaveText('归途');
  await expect.poll(() => selectedText(page)).toBe('月色');
});

test('正文搜索可通过快捷键打开，并在左右翻页模式定位到具体页', async ({ page }) => {
  const paragraphs = Array.from({ length: 24 }, (_, index) => `第 ${index + 1} 段写着一段安静的旅途，树影落在石阶上，远处传来清脆的鸟鸣。`);
  const markdown = ['# 第一章 远行', '', ...paragraphs, '', '月光落在旧信封上，留下一个清晰的银色印记。', '', '# 第二章 归来', '', '故事在清晨继续。'].join('\n\n');
  await importMarkdown(page, '远行.md', markdown);
  await page.getByRole('button', { name: '阅读《远行》' }).click();
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByRole('button', { name: '左右翻页', exact: true }).click();
  await page.getByLabel('关闭弹窗').click();

  await page.locator('.reader-viewport').press('Control+f');
  await expect(page.getByRole('dialog')).toBeVisible();
  const input = page.getByLabel('搜索正文内容');
  await input.fill('清晰的银色印记');
  await expect(page.locator('.search-result')).toHaveCount(1);
  await page.locator('.search-result').click();
  await expect.poll(() => page.locator('.reader-shell').getAttribute('data-page')).not.toBe('0');
  await expect.poll(() => selectedText(page)).toBe('清晰的银色印记');
  await expect(page.locator('.reader-shell')).toHaveAttribute('data-page-count', /[2-9]\d*/);
});
