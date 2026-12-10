import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, BookCheck, ChevronLeft, ChevronRight, Clock3, Headphones, List, PanelTopClose, Search, Settings2, X } from 'lucide-react';
import type { Book, ReadingRecord, Settings } from './types';
import { bookProgress, duration } from './types';
import { Modal } from './ui';
import { Preferences } from './Preferences';
import { addBackHandler, setReadingScreen, setSystemTheme } from './platform';
import { useReadingTimer } from './useReadingTimer';
import { NarrationPanel } from './NarrationPanel';
import { visibleSpeechOffset } from './narration';
import type { SpeechState } from './narration';

type Position = { chapter: number; ratio: number; anchor?: number };
type Pending = Position & { pixel?: number; fragment?: string; search?: string; occurrence?: number };
type SearchResult = { chapter: number; occurrence: number; start: number; snippet: string; title: string };
const GAP = 64;
const LINE = 30;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const normalizeSearch = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
const blockTags = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
function walkText(node: Node, text: (node: Text) => void, boundary: () => void): void {
  if (node.nodeType === Node.TEXT_NODE) { text(node as Text); return; }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const element = node as Element;
  const block = blockTags.has(element.tagName);
  if (block) boundary();
  if (element.tagName === 'BR' || element.tagName === 'HR') boundary();
  else for (const child of Array.from(element.childNodes)) walkText(child, text, boundary);
  if (block) boundary();
}
function chapterText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const chunks: string[] = [];
  walkText(doc.body, node => chunks.push(node.nodeValue ?? ''), () => chunks.push(' '));
  return normalizeSearch(chunks.join(''));
}
function searchBook(book: Book, texts: string[], query: string): SearchResult[] {
  const needle = normalizeSearch(query);
  if (!needle) return [];
  const results: SearchResult[] = [];
  for (let chapter = 0; chapter < book.chapters.length && results.length < 100; chapter++) {
    const text = texts[chapter];
    const lower = text;
    let from = 0;
    let occurrence = 0;
    while (from < lower.length && results.length < 100) {
      const start = lower.indexOf(needle, from);
      if (start < 0) break;
      const before = Math.max(0, start - 28);
      const after = Math.min(text.length, start + needle.length + 52);
      results.push({ chapter, occurrence, start, title: book.chapters[chapter].title, snippet: `${before > 0 ? '…' : ''}${text.slice(before, after)}${after < text.length ? '…' : ''}` });
      occurrence += 1;
      from = start + Math.max(1, needle.length);
    }
  }
  return results;
}
function findTextRange(root: HTMLElement, query: string, occurrence = 0): Range | null {
  const needle = normalizeSearch(query);
  if (!needle) return null;
  const chars: string[] = [];
  const positions: { node: Text; offset: number; end: number }[] = [];
  let pendingSpace = false;
  const boundary = () => { pendingSpace = chars.length > 0; };
  walkText(root, node => {
    const value = node.nodeValue ?? '';
    let offset = 0;
    for (const char of value) {
      if (/\s/u.test(char)) { pendingSpace = chars.length > 0; offset += char.length; continue; }
      if (pendingSpace && chars.at(-1) !== ' ') { chars.push(' '); positions.push({ node, offset, end: offset }); }
      pendingSpace = false;
      for (const folded of char.normalize('NFKC').toLocaleLowerCase().split('')) {
        chars.push(folded); positions.push({ node, offset, end: offset + char.length });
      }
      offset += char.length;
    }
  }, boundary);
  const haystack = chars.join('');
  let from = 0;
  for (let hit = 0; hit <= occurrence; hit++) {
    const start = haystack.indexOf(needle, from);
    if (start < 0) return null;
    if (hit === occurrence) {
      const startPos = positions[start];
      const endPos = positions[start + needle.length - 1];
      if (!startPos || !endPos) return null;
      const range = document.createRange();
      range.setStart(startPos.node, startPos.offset);
      range.setEnd(endPos.node, endPos.end);
      return range;
    }
    from = start + Math.max(1, needle.length);
  }
  return null;
}
function selectRange(range: Range | null) {
  if (!range) return;
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function Reader({ book, record, settings, onProgress, onTime, onSettings, onExit, onFinish }: {
  book: Book; record: ReadingRecord; settings: Settings;
  onProgress: (id: string, chapter: number, ratio: number, anchor?: number) => void;
  onTime: (id: string, seconds: number, end: number) => void;
  onSettings: (changes: Partial<Settings>) => void;
  onExit: () => void; onFinish: (id: string) => void;
}) {
  const initial = Math.max(0, Math.min(record.chapter, book.chapters.length - 1));
  const chapterHTML = useMemo(() => book.chapters.map(chapter => ({ __html: chapter.html })), [book.chapters]);
  const around = (index: number) => ({ start: Math.max(0, index - 1), end: Math.min(book.chapters.length - 1, index + 1) });
  const [chapterIndex, setChapterIndex] = useState(initial);
  const [range, setRange] = useState(() => around(initial));
  const rangeRef = useRef(range); rangeRef.current = range;
  const [navigation, setNavigation] = useState(0);
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const pageRef = useRef({ page: 0, count: 1, width: 600 });
  const [panel, setPanel] = useState<'toc' | 'settings' | 'search' | 'narration' | null>(null);
  const [speechStart, setSpeechStart] = useState({ chapter: initial, offset: 0 });
  const [tocSearch, setTocSearch] = useState('');
  const [bookSearch, setBookSearch] = useState('');
  const [searchAnnouncement, setSearchAnnouncement] = useState('');
  const [complete, setComplete] = useState(false);
  const [controls, setControls] = useState(false);
  const controlsRef = useRef(controls); controlsRef.current = controls;
  const [hint, setHint] = useState(true);
  const viewport = useRef<HTMLDivElement>(null);
  const pageWindow = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const sections = useRef(new Map<number, HTMLElement>());
  const location = useRef<Position>({ chapter: initial, ratio: record.ratio, anchor: record.anchor });
  const pending = useRef<Pending | null>({ ...location.current });
  const restoring = useRef(true);
  const restoredScrollTop = useRef<number | null>(null);
  const releaseFrame = useRef(0);
  const touch = useRef({ x: 0, y: 0, until: 0 });
  const progressCallback = useRef(onProgress); progressCallback.current = onProgress;
  const paged = settings.mode === 'paged';
  const searchTexts = useMemo(() => book.chapters.map(part => chapterText(part.html)), [book.chapters]);
  const searchResults = useMemo(() => searchBook(book, searchTexts, bookSearch), [book, searchTexts, bookSearch]);
  const modeRef = useRef(paged); modeRef.current = paged;
  const panelOpen = useRef(false); panelOpen.current = !!panel || complete;
  const { session, running, pauseReading } = useReadingTimer(book.id, onTime);
  const exit = useCallback(() => { pauseReading(); onExit(); }, [pauseReading, onExit]);

  const publish = useCallback((position: Position) => {
    const previous = location.current;
    location.current = position;
    if (position.chapter !== previous.chapter) setChapterIndex(position.chapter);
    if (position.chapter !== previous.chapter || Math.abs(position.ratio - previous.ratio) > 0.00001 || position.anchor !== previous.anchor) {
      progressCallback.current(book.id, position.chapter, position.ratio, position.anchor);
    }
  }, [book.id]);
  const topOf = (element: HTMLElement) => {
    const container = viewport.current!;
    return element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
  };
  const showControls = useCallback(() => { setHint(false); setControls(true); }, []);
  const hideControls = useCallback(() => { setHint(false); setControls(false); }, []);

  useEffect(() => {
    const timer = setTimeout(() => setHint(false), 4500);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => addBackHandler(() => {
    if (!controlsRef.current) { showControls(); return true; }
    return false;
  }), [showControls]);
  useEffect(() => {
    const color = ({ paper: '#f3ecdd', white: '#fcfbf8', sage: '#e4e9da', night: '#252823' })[settings.theme];
    const meta = document.querySelector('meta[name="theme-color"]');
    const previous = meta?.getAttribute('content') ?? '#f6f3ec';
    meta?.setAttribute('content', color);
    void setSystemTheme(settings.theme === 'night', color);
    return () => { meta?.setAttribute('content', previous); void setSystemTheme(false); };
  }, [settings.theme]);
  useEffect(() => { viewport.current?.focus({ preventScroll: true }); void setReadingScreen(true); return () => { void setReadingScreen(false); }; }, [book.id]);

  const applyLayout = useCallback(() => {
    const container = viewport.current;
    const copy = article.current;
    if (!container || !copy || !pageWindow.current) return;
    restoring.current = true;
    const target: Pending = pending.current ?? location.current;
    let foundRange: Range | null = null;
    if (modeRef.current) {
      const width = Math.max(1, pageWindow.current.clientWidth);
      copy.style.transition = 'none';
      copy.style.width = `${width}px`;
      copy.style.columnWidth = `${width}px`;
      const count = Math.max(1, Math.ceil((copy.scrollWidth + GAP - 1) / (width + GAP)));
      let targetPage = target.anchor === undefined ? Math.round(clamp(target.ratio) * (count - 1)) : Math.floor(clamp(target.anchor) * count + 0.000001);
      if (target.search) {
        foundRange = findTextRange(copy, target.search, target.occurrence);
        if (foundRange) targetPage = Math.floor((foundRange.getBoundingClientRect().left - copy.getBoundingClientRect().left) / (width + GAP));
      } else if (target.fragment) {
        const node = copy.querySelector<HTMLElement>(`[id="${CSS.escape(target.fragment)}"]`);
        if (node) targetPage = Math.floor((node.getBoundingClientRect().left - copy.getBoundingClientRect().left) / (width + GAP));
      }
      targetPage = Math.max(0, Math.min(count - 1, targetPage));
      pageRef.current = { page: targetPage, count, width };
      copy.style.transform = `translateX(-${targetPage * (width + GAP)}px)`;
      setPage(targetPage); setPageCount(count);
      publish({ chapter: target.chapter, ratio: count > 1 ? targetPage / (count - 1) : 0, anchor: targetPage / count });
    } else {
      const section = sections.current.get(target.chapter);
      if (!section) return;
      const height = Math.max(1, section.offsetHeight);
      let offset = target.pixel !== undefined ? target.pixel : target.anchor === undefined ? clamp(target.ratio) * Math.max(0, height - container.clientHeight + LINE) : clamp(target.anchor) * height;
      if (target.search) {
        foundRange = findTextRange(section, target.search, target.occurrence);
        if (foundRange) offset = foundRange.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - topOf(section);
      } else if (target.fragment) {
        const node = section.querySelector<HTMLElement>(`[id="${CSS.escape(target.fragment)}"]`);
        if (node) offset = topOf(node) - topOf(section);
      }
      container.scrollTop = Math.max(0, topOf(section) + offset - LINE);
      restoredScrollTop.current = container.scrollTop;
      const actual = Math.max(0, container.scrollTop + LINE - topOf(section));
      publish({ chapter: target.chapter, ratio: clamp(actual / Math.max(1, height - container.clientHeight + LINE)), anchor: clamp(actual / height) });
      pageRef.current = { page: 0, count: 1, width: 600 }; setPage(0); setPageCount(1);
    }
    pending.current = null;
    cancelAnimationFrame(releaseFrame.current);
    releaseFrame.current = requestAnimationFrame(() => {
      if (article.current) article.current.style.removeProperty('transition');
      if (target.search) selectRange(foundRange);
      restoring.current = false;
    });
  }, [publish]);

  useLayoutEffect(() => {
    applyLayout();
    let resizeFrame = 0;
    const observer = new ResizeObserver(() => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(applyLayout); });
    if (viewport.current) observer.observe(viewport.current);
    const copy = article.current;
    copy?.addEventListener('load', applyLayout, true);
    return () => { cancelAnimationFrame(resizeFrame); cancelAnimationFrame(releaseFrame.current); observer.disconnect(); copy?.removeEventListener('load', applyLayout, true); };
  }, [book.id, paged, paged ? chapterIndex : 0, range.start, range.end, navigation, settings.fontSize, settings.lineHeight, settings.font, applyLayout]);

  const goTo = useCallback((index: number, ratio = 0, anchor?: number, fragment?: string, search?: string, occurrence?: number) => {
    const chapter = Math.max(0, Math.min(book.chapters.length - 1, index));
    restoring.current = true;
    const target = { chapter, ratio: clamp(ratio), anchor: anchor === undefined ? undefined : clamp(anchor) };
    pending.current = { ...target, fragment, search, occurrence };
    location.current = target;
    setChapterIndex(chapter);
    setRange(around(chapter));
    setPanel(null);
    if (search) setSearchAnnouncement(`已定位到第 ${chapter + 1} 章的匹配句子`);
    progressCallback.current(book.id, chapter, target.ratio, target.anchor);
    setNavigation(value => value + 1);
  }, [book.id, book.chapters.length]);

  const finish = useCallback(() => {
    goTo(book.chapters.length - 1, 1, 1);
    onFinish(book.id); setComplete(true);
  }, [book.id, book.chapters.length, goTo, onFinish]);

  const turn = useCallback((direction: number, readingGesture = true) => {
    if (restoring.current || panelOpen.current) return;
    const current = location.current.chapter;
    if (readingGesture) hideControls();
    if (modeRef.current) {
      const geometry = pageRef.current;
      const next = geometry.page + direction;
      if (next >= 0 && next < geometry.count) {
        geometry.page = next;
        setPage(next);
        publish({ chapter: current, ratio: geometry.count > 1 ? next / (geometry.count - 1) : 0, anchor: next / geometry.count });
      } else if (current + direction >= 0 && current + direction < book.chapters.length) {
        goTo(current + direction, direction < 0 ? 1 : 0, direction < 0 ? 1 : 0);
      } else if (direction > 0) finish();
    } else if (current + direction >= 0 && current + direction < book.chapters.length) {
      goTo(current + direction, 0, 0);
    } else if (direction > 0) finish();
  }, [book.chapters.length, goTo, publish, hideControls, finish]);
  const turnRef = useRef(turn); turnRef.current = turn;

  useEffect(() => {
    if (panel !== 'search') return;
    const keydown = (event: KeyboardEvent) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        const result = searchResults[0];
        if (result) { hideControls(); goTo(result.chapter, 0, 0, undefined, bookSearch, result.occurrence); }
      } else if (event.key === 'ArrowDown') {
        const results = document.querySelector<HTMLDivElement>('.search-results');
        results?.querySelector<HTMLButtonElement>('.search-result')?.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [panel, searchResults, bookSearch, goTo, hideControls]);

  const scroll = () => {
    const container = viewport.current;
    if (restoring.current || paged || !container) return;
    const restored = restoredScrollTop.current;
    restoredScrollTop.current = null;
    // Browsers may deliver restoration scroll events after the next frame.
    // They must not dismiss a menu that the reader has just opened.
    if (restored !== null && Math.abs(container.scrollTop - restored) < 1) return;
    const line = container.scrollTop + LINE;
    let current = rangeRef.current.start;
    for (let index = rangeRef.current.start; index <= rangeRef.current.end; index++) {
      const section = sections.current.get(index);
      if (section && topOf(section) <= line + 1) current = index;
    }
    const section = sections.current.get(current);
    if (!section) return;
    const offset = Math.max(0, line - topOf(section));
    const height = Math.max(1, section.offsetHeight);
    const position = { chapter: current, ratio: clamp(offset / Math.max(1, height - container.clientHeight + LINE)), anchor: clamp(offset / height) };
    publish(position); hideControls();
    const nextRange = around(current);
    if (nextRange.start !== rangeRef.current.start || nextRange.end !== rangeRef.current.end) {
      restoring.current = true;
      pending.current = { ...position, pixel: offset };
      rangeRef.current = nextRange;
      setRange(nextRange);
    }
  };

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (panelOpen.current || /INPUT|SELECT|TEXTAREA|BUTTON/.test((event.target as HTMLElement).tagName)) return;
      if (event.key === 'Escape') { if (!controlsRef.current) showControls(); else exit(); }
      if (event.key.toLowerCase() === 'm') { event.preventDefault(); setHint(false); setControls(value => !value); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); showControls(); setPanel('search'); }
      if (modeRef.current && ['ArrowRight', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); turnRef.current(event.shiftKey && event.key === ' ' ? -1 : 1); }
      if (modeRef.current && ['ArrowLeft', 'PageUp'].includes(event.key)) { event.preventDefault(); turnRef.current(-1); }
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, [exit, showControls]);

  useEffect(() => {
    const container = viewport.current;
    if (!container || !paged) return;
    let previous = 0;
    let accumulated = 0;
    const wheel = (event: WheelEvent) => {
      if (panelOpen.current || event.ctrlKey) return;
      event.preventDefault();
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      accumulated += delta * (event.deltaMode === 1 ? 16 : 1);
      if (Math.abs(accumulated) >= 30 && performance.now() - previous > 220) {
        turnRef.current(accumulated > 0 ? 1 : -1); accumulated = 0; previous = performance.now();
      }
    };
    container.addEventListener('wheel', wheel, { passive: false });
    return () => container.removeEventListener('wheel', wheel);
  }, [paged]);

  const tap = (event: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < touch.current.until || event.detail > 1 || window.getSelection()?.toString().trim() || (event.target as Element).closest('a,button,input,select,textarea')) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    if (x > 0.28 && x < 0.72) { setHint(false); setControls(value => !value); }
    else if (paged) turn(x <= 0.28 ? -1 : 1);
  };
  const seek = (value: number) => {
    const total = book.chapters.reduce((sum, part) => sum + Math.max(1, part.chars), 0);
    let remaining = value / 100 * total;
    for (let i = 0; i < book.chapters.length; i++) {
      const chars = Math.max(1, book.chapters[i].chars);
      if (remaining <= chars || i === book.chapters.length - 1) { goTo(i, remaining / chars, remaining / chars); return; }
      remaining -= chars;
    }
  };
  const handleLink = (event: MouseEvent<HTMLElement>) => {
    const link = (event.target as Element).closest('a');
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    if (!href.startsWith('#')) return;
    event.preventDefault(); event.stopPropagation();
    const path = link.getAttribute('data-epub-path');
    const source = (link.closest('[data-chapter-index]') as HTMLElement | null)?.dataset.chapterIndex;
    const target = path ? book.chapters.findIndex(part => part.path === path) : source === undefined ? chapterIndex : Number(source);
    let fragment = href.slice(1);
    try { fragment = decodeURIComponent(fragment); } catch { /* Keep literal anchors. */ }
    if (target >= 0) goTo(target, 0, 0, fragment || undefined);
  };

  const chapter = book.chapters[chapterIndex];
  const openNarration = () => {
    const section = sections.current.get(chapterIndex);
    setSpeechStart({ chapter: chapterIndex, offset: section && viewport.current && pageWindow.current ? visibleSpeechOffset(section, viewport.current, pageWindow.current) : 0 });
    setPanel('narration');
  };
  const locateNarration = (state: SpeechState) => {
    const text = chapterText(book.chapters[state.chapter]?.html ?? '');
    const needle = normalizeSearch(state.text);
    let from = 0, occurrence = 0;
    while (needle) {
      const found = text.indexOf(needle, from);
      if (found < 0 || found >= state.offset) break;
      occurrence++; from = found + needle.length;
    }
    hideControls(); goTo(state.chapter, 0, 0, undefined, state.text, occurrence);
  };
  const progress = bookProgress(book, record);
  const isLast = chapterIndex === book.chapters.length - 1 && (!paged || page === pageCount - 1);
  const indices = paged ? [chapterIndex] : Array.from({ length: range.end - range.start + 1 }, (_, index) => range.start + index);
  const style = { '--reading-size': `${settings.fontSize}px`, '--reading-line': settings.lineHeight } as CSSProperties;
  return <div className={`reader-shell immersive-reader theme-${settings.theme} font-${settings.font} ${controls ? 'controls-visible' : 'controls-hidden'}`} style={style} data-chapter={chapterIndex} data-page={page} data-page-count={pageCount}>
    <header className="reader-header" aria-hidden={!controls} inert={!controls}>
      <div className="reader-book-title"><button className="icon-button" aria-label="返回书架" onClick={exit}><ArrowLeft size={22} /></button><div><strong>{book.title}</strong><span>{chapter.title}</span></div></div>
      <div className="reader-session"><i className={running ? 'live-dot' : 'paused-dot'} /><span>{running ? '阅读中' : '计时已暂停'}</span><b>{duration(session, true)}</b></div>
      <div className="reader-tools"><button className="text-icon" aria-label="目录" onClick={() => setPanel('toc')}><List size={19} /><span>目录</span></button><button className="text-icon" aria-label="搜索正文" onClick={() => setPanel('search')}><Search size={19} /><span>搜索</span></button><button className="text-icon" aria-label="听书" onClick={openNarration}><Headphones size={19} /><span>听书</span></button><button className="text-icon" aria-label="阅读设置" onClick={() => setPanel('settings')}><Settings2 size={19} /><span>设置</span></button><button className="text-icon" aria-label="隐藏菜单" title="隐藏菜单（M）" onClick={hideControls}><PanelTopClose size={19} /></button></div>
    </header>
    <div ref={viewport} tabIndex={0} role="region" aria-label="阅读区域，轻点中间显示或隐藏菜单" className={`reader-viewport ${paged ? 'is-paged' : 'is-scroll'}`} onClick={tap} onScroll={scroll}
      onTouchStart={event => { touch.current.x = event.changedTouches[0].clientX; touch.current.y = event.changedTouches[0].clientY; }}
      onTouchEnd={event => { const dx = event.changedTouches[0].clientX - touch.current.x; const dy = event.changedTouches[0].clientY - touch.current.y; if (Math.abs(dx) + Math.abs(dy) > 12) touch.current.until = Date.now() + 450; if (paged && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(dx < 0 ? 1 : -1); }}>
      <div className="reading-paper"><div ref={pageWindow} className="page-window">
        <article key={paged ? `paged-${chapterIndex}` : 'continuous'} ref={article} className={`reader-copy ${paged ? 'paged-copy' : 'continuous-copy'}`} onClick={handleLink} style={paged ? { width: pageRef.current.width, columnWidth: pageRef.current.width, transform: `translateX(-${page * (pageRef.current.width + GAP)}px)` } : undefined}>
          {indices.map(index => <section ref={node => { if (node) sections.current.set(index, node); else sections.current.delete(index); }} key={book.chapters[index].id} className="reader-chapter" data-chapter-index={index} data-current={index === chapterIndex} aria-label={book.chapters[index].title} dangerouslySetInnerHTML={chapterHTML[index]} />)}
        </article>
        {!paged && range.end === book.chapters.length - 1 && <div className="chapter-end book-end"><span>— 全书完 —</span><button className="primary-button" onClick={finish}>完成本书<ArrowRight size={17} /></button></div>}
      </div></div>
    </div>
    <footer className="reader-footer" aria-hidden={!controls} inert={!controls}>
      <div className="reading-progress"><span>{progress}%</span><input aria-label="全书阅读进度" type="range" min="0" max="100" step="1" value={progress} onChange={event => seek(Number(event.target.value))} /><span>{chapterIndex + 1} / {book.chapters.length} 章</span></div>
      <div className="reader-bottom-row"><span className="book-total"><Clock3 size={14} />本书已读 {duration(record.seconds, true)}</span><div className="reader-turn-buttons"><button className="text-icon" disabled={chapterIndex === 0 && (!paged || page === 0)} onClick={() => turn(-1, false)}><ChevronLeft size={18} />{paged && page > 0 ? '上一页' : '上一章'}</button><span>{paged ? `${page + 1} / ${pageCount} 页` : '连续滚动阅读'}</span><button className="text-icon" onClick={() => turn(1, false)}>{isLast ? '读完了' : paged && page < pageCount - 1 ? '下一页' : '下一章'}<ChevronRight size={18} /></button></div><span className="reader-saving">✓ 进度自动保存</span></div>
    </footer>
    {hint && !controls && <div className="reader-gesture-hint" role="status">轻点中间唤出菜单{paged ? ' · 点击两侧或左右滑动翻页' : ' · 向下滚动，故事会自然继续'}</div>}
    <div className="sr-only" aria-live="polite">{searchAnnouncement}</div>
    <button className="sr-only reader-accessible-menu" onClick={showControls}>显示阅读菜单</button>
    {panel === 'narration' && <NarrationPanel book={book} start={speechStart} onClose={() => setPanel(null)} onLocate={locateNarration} />}
    {panel === 'toc' && <Modal title="目录" subtitle={`${book.title} · 共 ${book.chapters.length} 章`} onClose={() => setPanel(null)} className="toc-modal"><input className="toc-search" aria-label="搜索章节" placeholder="搜索章节名称…" value={tocSearch} onChange={event => setTocSearch(event.target.value)} /><div className="toc-list">{book.chapters.map((part, index) => ({ part, index })).filter(({ part }) => part.title.includes(tocSearch.trim())).map(({ part, index }) => <button key={part.id} className={index === chapterIndex ? 'current' : ''} onClick={() => goTo(index, 0, 0)}><span>{String(index + 1).padStart(2, '0')}</span><strong>{part.title}</strong>{index === chapterIndex && <small>正在阅读</small>}</button>)}{!book.chapters.some(part => part.title.includes(tocSearch.trim())) && <p className="empty-hint">没有找到这个章节</p>}</div></Modal>}
    {panel === 'search' && <Modal title="搜索本书" subtitle="输入词语或句子，定位到正文中的具体位置" onClose={() => setPanel(null)} className="text-search-modal"><div className="text-search-input"><Search size={17} /><input autoFocus aria-label="搜索正文内容" placeholder="搜索本书中的文字…" value={bookSearch} onChange={event => setBookSearch(event.target.value)} /><button className="plain-button" aria-label="清空搜索" onClick={() => { setBookSearch(''); document.querySelector<HTMLInputElement>('[aria-label="搜索正文内容"]')?.focus(); }}><X size={14} /></button><kbd>Ctrl F</kbd></div>{bookSearch.trim() ? <div className="search-results" aria-live="polite">{searchResults.length ? <><p className="search-summary-line">找到 {searchResults.length}{searchResults.length >= 100 ? '+' : ''} 处匹配{searchResults.length >= 100 ? '，已显示前 100 处' : ''}</p>{searchResults.map((result, index) => <button className="search-result" key={`${result.chapter}-${result.occurrence}`} onClick={() => { setPanel(null); hideControls(); goTo(result.chapter, 0, 0, undefined, bookSearch, result.occurrence); }}><span className="search-result-chapter">第 {result.chapter + 1} 章 · {result.title}</span><span className="search-result-snippet">{result.snippet}</span><small>匹配 {index + 1} · 点击定位</small></button>)}</> : <p className="search-empty">没有找到“{bookSearch.trim()}”<br /><small>可以尝试更短的词语，或只搜索句子中的一部分。</small></p>}</div> : <div className="search-empty"><Search size={31} strokeWidth={1.2} /><p>搜索词语或句子</p><small>结果会显示章节、前后文，并定位到匹配位置。</small></div>}</Modal>}
    {panel === 'settings' && <Modal title="让阅读更合心意" subtitle="调整即时生效，也会记住你的偏好" onClose={() => setPanel(null)}><Preferences settings={settings} onChange={onSettings} /></Modal>}
    {complete && <Modal title="又一个故事，留在了心里" subtitle="已将本书标记为读完，阅读时长与进度已保存。" onClose={() => setComplete(false)} className="complete-modal"><div className="completion-icon"><BookCheck size={46} strokeWidth={1.3} /></div><h3>{book.title}</h3><p>在这本书里，你停留了 {duration(record.seconds, true)}</p><button className="primary-button" onClick={exit}>回到我的书房<ArrowRight size={17} /></button><button className="plain-button" onClick={() => setComplete(false)}><X size={15} />继续留在书里</button></Modal>}
  </div>;
}
