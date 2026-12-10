import JSZip from 'jszip';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { Book, BookFormat, Chapter } from './types';

const MAX_FILE = 64 * 1024 * 1024;
const MAX_EXPANDED = 90 * 1024 * 1024;
const tags = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'strong', 'em', 'b', 'i', 'a', 'img', 'hr', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'caption', 'sup', 'sub', 'div', 'span', 'section', 'figure', 'figcaption', 'dl', 'dt', 'dd'];
const parseHTML = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const escape = (text: string) => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

export function safeHTML(html: string): string {
  const clean = DOMPurify.sanitize(html, { ALLOWED_TAGS: tags, ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'id', 'data-epub-path'], ALLOW_DATA_ATTR: false });
  const doc = parseHTML(clean);
  doc.querySelectorAll('img').forEach(image => {
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(image.getAttribute('src') ?? '')) {
      const label = doc.createElement('span');
      label.textContent = `〔${image.alt || '图片'}：外部图片未载入〕`;
      image.replaceWith(label);
    }
  });
  doc.querySelectorAll('a').forEach(link => {
    if (/^https?:\/\//i.test(link.getAttribute('href') ?? '')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
    } else if (!(link.getAttribute('href') ?? '').startsWith('#')) {
      link.removeAttribute('href');
    }
  });
  return doc.body.innerHTML;
}
function chapter(title: string, html: string, index: number, path?: string): Chapter {
  const clean = safeHTML(html);
  const chars = (parseHTML(clean).body.textContent ?? '').replace(/\s/g, '').length;
  return { id: `chapter-${index}`, title: title.trim() || `第 ${index + 1} 节`, html: clean, chars, path };
}
function splitPlain(text: string): Chapter[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const heading = /^\s*(第[\d零〇一二三四五六七八九十百千万两]+[章节回卷部篇].{0,70}|(?:chapter|part)\s+[\divxlc]+.{0,70}|序章|楔子|序言|前言|后记|尾声|终章)\s*$/i;
  const groups: { title: string; lines: string[] }[] = [];
  let current = { title: '正文', lines: [] as string[] };
  let count = 0;
  for (const line of lines) {
    if (heading.test(line)) {
      if (current.lines.some(line => line.trim())) groups.push(current);
      current = { title: line.trim(), lines: [] };
      count = 0;
    } else {
      const chunks = line.match(/.{1,1200}/gu) ?? [''];
      for (const chunk of chunks) {
        if (count > 10000) {
          groups.push(current);
          current = { title: `正文 · ${groups.length + 1}`, lines: [] };
          count = 0;
        }
        current.lines.push(chunk);
        count += chunk.length;
      }
    }
  }
  if (current.lines.some(line => line.trim()) || groups.length === 0) groups.push(current);
  return groups.map((group, index) => chapter(group.title, `<h2>${escape(group.title)}</h2>${group.lines.filter(line => line.trim()).map(line => `<p>${escape(line.trim())}</p>`).join('')}`, index));
}
function splitHTML(html: string): Chapter[] {
  const doc = parseHTML(safeHTML(html));
  const groups: { title: string; html: string }[] = [];
  let current = { title: '正文', html: '' };
  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement && /^H[12]$/.test(node.tagName)) {
      if (current.html.trim()) groups.push(current);
      current = { title: node.textContent?.trim() || `第 ${groups.length + 1} 节`, html: '' };
    }
    current.html += node instanceof Element ? node.outerHTML : `<p>${escape(node.textContent ?? '')}</p>`;
  }
  if (current.html.trim()) groups.push(current);
  return groups.map((group, index) => chapter(group.title, group.html, index));
}
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('gb18030').decode(bytes); }
}
function fingerprint(bytes: Uint8Array): string {
  let a = 2166136261;
  let b = 5381;
  for (const value of bytes) { a = Math.imul(a ^ value, 16777619); b = Math.imul(b, 33) ^ value; }
  return `${bytes.length}-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}
function resolvePath(base: string, relative: string): string {
  let decoded: string;
  try { decoded = decodeURIComponent(relative.split('#')[0].split('?')[0]); }
  catch { decoded = relative.split('#')[0]; }
  const parts = (decoded.startsWith('/') ? decoded.slice(1) : `${base.slice(0, base.lastIndexOf('/') + 1)}${decoded}`).split('/');
  const normalized: string[] = [];
  for (const part of parts) {
    if (part === '..') normalized.pop();
    else if (part && part !== '.') normalized.push(part);
  }
  return normalized.join('/');
}
function xml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('EPUB 的结构文件已损坏，无法解析。');
  return doc;
}
const elements = (doc: Document | Element, name: string): Element[] => Array.from(doc.getElementsByTagNameNS('*', name));

async function readEPUB(bytes: Uint8Array): Promise<Pick<Book, 'title' | 'author' | 'chapters' | 'coverUrl'>> {
  // Check central-directory sizes before decompressing user-provided archives.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error('这不是有效的 EPUB 文件，或文件已经损坏。');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || offset === 0xffffffff) throw new Error('暂不支持 ZIP64 格式的 EPUB，请转换为普通 EPUB。');
  if (count > 6000) throw new Error('EPUB 内部文件过多，暂不支持导入。');
  let declaredSize = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error('EPUB 压缩目录已损坏。');
    const size = view.getUint32(offset + 24, true);
    declaredSize += size;
    if (size > 12 * 1024 * 1024 || declaredSize > MAX_EXPANDED) throw new Error('EPUB 解压后内容过大，暂不支持导入。');
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('这不是有效的 EPUB 文件，或文件已经损坏。'); }
  if (Object.keys(zip.files).length > 6000) throw new Error('EPUB 内部文件过多，暂不支持导入。');
  let expanded = 0;
  async function get(path: string, image = false): Promise<string> {
    const entry = zip.file(path);
    if (!entry) throw new Error(`EPUB 缺少必要文件：${path}`);
    const data = await entry.async('uint8array');
    expanded += data.length;
    if (expanded > MAX_EXPANDED || data.length > 12 * 1024 * 1024) throw new Error('EPUB 解压后内容过大，暂不支持导入。');
    if (image) {
      const extension = path.split('.').pop()?.toLowerCase();
      const mime = ({ jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp' } as Record<string, string>)[extension ?? ''];
      if (!mime) return '';
      let binary = '';
      for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
      return `data:image/${mime};base64,${btoa(binary)}`;
    }
    return decode(data);
  }
  if (!zip.file('META-INF/container.xml')) throw new Error('EPUB 缺少 container.xml，无法识别书籍结构。');
  const container = xml(await get('META-INF/container.xml'));
  const opfPath = elements(container, 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB 没有有效的内容清单。');
  const opf = xml(await get(opfPath));
  if (zip.file('META-INF/encryption.xml')) {
    const encryption = xml(await get('META-INF/encryption.xml'));
    const protectedContent = elements(encryption, 'EncryptionMethod').some(method => !['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(method.getAttribute('Algorithm') ?? ''));
    if (protectedContent) throw new Error('这本 EPUB 受 DRM 加密保护，暂不支持读取。');
  }
  const title = elements(opf, 'title')[0]?.textContent?.trim() || '未命名书籍';
  const author = elements(opf, 'creator')[0]?.textContent?.trim() || '未知作者';
  const manifest = new Map(elements(opf, 'item').map(item => [item.getAttribute('id') ?? '', item]));
  const navTitles = new Map<string, string>();
  const nav = Array.from(manifest.values()).find(item => (item.getAttribute('properties') ?? '').split(/\s+/).includes('nav'));
  if (nav) {
    const path = resolvePath(opfPath, nav.getAttribute('href') ?? '');
    if (zip.file(path)) {
      const doc = parseHTML(await get(path));
      doc.querySelectorAll('nav a[href]').forEach(link => {
        const target = resolvePath(path, link.getAttribute('href') ?? '');
        if (!navTitles.has(target)) navTitles.set(target, link.textContent?.trim() || '');
      });
    }
  } else {
    const ncxId = elements(opf, 'spine')[0]?.getAttribute('toc');
    const ncx = (ncxId ? manifest.get(ncxId) : undefined) || Array.from(manifest.values()).find(item => item.getAttribute('media-type') === 'application/x-dtbncx+xml');
    if (ncx) {
      const path = resolvePath(opfPath, ncx.getAttribute('href') ?? '');
      if (zip.file(path)) {
        const doc = xml(await get(path));
        for (const point of elements(doc, 'navPoint')) {
          const src = elements(point, 'content')[0]?.getAttribute('src');
          const label = elements(point, 'navLabel')[0]?.textContent?.trim();
          if (src && label) {
            const target = resolvePath(path, src);
            if (!navTitles.has(target)) navTitles.set(target, label);
          }
        }
      }
    }
  }
  const spine = elements(opf, 'itemref').filter(ref => ref.getAttribute('linear') !== 'no');
  if (spine.length > 2000) throw new Error('EPUB 章节过多，暂不支持导入。');
  const chapters: Chapter[] = [];
  for (const ref of spine) {
    const item = manifest.get(ref.getAttribute('idref') ?? '');
    if (!item) continue;
    if ((item.getAttribute('properties') ?? '').includes('nav')) continue;
    const path = resolvePath(opfPath, item.getAttribute('href') ?? '');
    const doc = parseHTML(await get(path));
    doc.querySelectorAll('script,style,link,iframe,object,embed,form').forEach(node => node.remove());
    for (const image of Array.from(doc.querySelectorAll('img'))) {
      const src = image.getAttribute('src') ?? '';
      const imagePath = resolvePath(path, src);
      if (!/^(https?:|data:|\/\/)/i.test(src) && zip.file(imagePath)) image.src = await get(imagePath, true);
    }
    doc.querySelectorAll('a[href]').forEach(link => {
      const href = link.getAttribute('href') ?? '';
      if (!/^(https?:|mailto:)/i.test(href)) {
        link.setAttribute('data-epub-path', resolvePath(path, href));
        link.setAttribute('href', href.includes('#') ? `#${href.split('#')[1]}` : '#');
      }
    });
    const chapterTitle = navTitles.get(path) || doc.querySelector('h1,h2,h3')?.textContent?.trim() || doc.title || `第 ${chapters.length + 1} 节`;
    const next = chapter(chapterTitle, doc.body.innerHTML, chapters.length, path);
    if (next.chars > 0 || doc.querySelector('img')) chapters.push(next);
  }
  if (!chapters.length) throw new Error('EPUB 没有可阅读的章节。加密或 DRM 书籍暂不支持。');
  const coverId = elements(opf, 'meta').find(meta => meta.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = Array.from(manifest.values()).find(item => (item.getAttribute('properties') ?? '').includes('cover-image')) || (coverId ? manifest.get(coverId) : undefined);
  let coverUrl: string | undefined;
  if (cover) {
    const path = resolvePath(opfPath, cover.getAttribute('href') ?? '');
    if (zip.file(path)) coverUrl = await get(path, true) || undefined;
  }
  return { title, author, chapters, coverUrl };
}

export async function importFile(file: File): Promise<Book> {
  if (file.size > MAX_FILE) throw new Error('单本书请小于 64 MB。');
  if (file.size === 0) throw new Error('文件是空的，请选择有内容的书籍。');
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['txt', 'text', 'log', 'epub', 'md', 'markdown', 'html', 'htm'].includes(extension)) throw new Error('暂不支持这个格式。请选择 TXT、EPUB、Markdown 或 HTML 文件。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = fingerprint(bytes);
  const base = file.name.replace(/\.[^.]+$/, '');
  let title = base;
  let author = '未知作者';
  let chapters: Chapter[];
  let format: BookFormat = 'TXT';
  let coverUrl: string | undefined;
  if (extension === 'epub') {
    ({ title, author, chapters, coverUrl } = await readEPUB(bytes));
    format = 'EPUB';
  } else {
    let text = decode(bytes).replace(/^\uFEFF/, '');
    if (!text.trim() || /\x00/.test(text)) throw new Error('没有识别到有效文本。请确认文件内容或编码。');
    if (['md', 'markdown'].includes(extension)) {
      format = 'MD';
      const frontMatter = text.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/);
      if (frontMatter) {
        for (const line of frontMatter[1].split('\n')) {
          const pair = line.match(/^(title|author):\s*(.*?)\s*$/);
          if (pair) {
            const value = pair[2].replace(/^["']|["']$/g, '');
            if (pair[1] === 'title' && value) title = value;
            if (pair[1] === 'author' && value) author = value;
          }
        }
        text = text.slice(frontMatter[0].length);
      }
      chapters = splitHTML(marked.parse(text, { async: false }) as string);
    } else if (['html', 'htm'].includes(extension)) {
      format = 'HTML';
      const doc = parseHTML(text);
      title = doc.title || base;
      doc.querySelectorAll('script,style,link,iframe,object,embed,form').forEach(node => node.remove());
      chapters = splitHTML(doc.body.innerHTML);
    } else chapters = splitPlain(text);
  }
  if (!chapters.length || !chapters.some(part => part.chars > 0 || part.html.includes('<img'))) throw new Error('没有找到可阅读的正文。');
  return {
    id: `book-${hash}`, title, author, chapters, format, coverUrl,
    cover: parseInt(hash.split('-')[1], 16) % 5, chars: chapters.reduce((sum, chapter) => sum + chapter.chars, 0),
    addedAt: Date.now(), hash, sourceName: file.name,
  };
}
