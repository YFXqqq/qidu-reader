import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowDownUp, ArrowRight, BookCheck, BookMarked, BookOpen, Check, ChevronRight, Clock3, Coffee, Ellipsis, Feather, FolderHeart, Grid2X2, HardDrive, Library, List, LoaderCircle, Plus, Search, Settings2, ShieldCheck, Sparkles, Sprout, Sun, Trash2, TrendingUp, X } from 'lucide-react';
import type { Book, LibraryState, Settings } from './types';
import { bookProgress, dayKey, defaultSettings, duration, emptyRecord } from './types';
import { backupState, deleteBook, loadLibrary, saveState } from './storage';
import { Cover, StillLife } from './Cover';
import { Logo, Modal } from './ui';
import { Preferences } from './Preferences';
import { Reader } from './ReaderView';
import { ImportModal } from './ImportModal';
import { isNative } from './platform';
import { NarrationMiniPlayer } from './NarrationPanel';
import { ReadAloud } from './narration';

type Route = { page: 'library' | 'stats' | 'settings' | 'read'; bookId?: string };
function getRoute(): Route {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'read' && parts[1]) return { page: 'read', bookId: parts[1] };
  if (parts[0] === 'stats' || parts[0] === 'settings') return { page: parts[0] };
  return { page: 'library' };
}
const navigate = (path: string) => { location.hash = `/${path}`; };
const totalOfDay = (state: LibraryState, key: string) => Object.values(state.activity[key] ?? {}).reduce((sum, seconds) => sum + seconds, 0);

export default function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [state, setState] = useState<LibraryState | null>(null);
  const stateRef = useRef<LibraryState | null>(null);
  const [error, setError] = useState('');
  const [route, setRoute] = useState<Route>(getRoute);
  const [importOpen, setImportOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>();
  const [detail, setDetail] = useState<Book | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState('');
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saveFailed = useRef(false);
  const notify = useCallback((message: string) => {
    setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4500);
  }, []);
  useEffect(() => {
    let mounted = true;
    loadLibrary().then(data => { if (mounted) { setBooks(data.books); stateRef.current = data.state; setState(data.state); } }).catch(reason => { if (mounted) setError(reason.message); });
    const change = () => setRoute(getRoute());
    window.addEventListener('hashchange', change);
    return () => { mounted = false; window.removeEventListener('hashchange', change); clearTimeout(toastTimer.current); };
  }, []);
  const mutate = useCallback((update: (previous: LibraryState) => LibraryState) => {
    if (!stateRef.current) return;
    const next = { ...update(stateRef.current), updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1) };
    stateRef.current = next;
    try { backupState(next); } catch { if (!saveFailed.current) { saveFailed.current = true; notify('快速保存不可用，正在尝试保存到本地数据库。请留意存储空间。'); } }
    setState(next);
  }, [notify]);
  useEffect(() => {
    if (!state) return;
    const timeout = setTimeout(() => { void saveState(state).catch(() => { if (!saveFailed.current) { saveFailed.current = true; notify('本地保存失败，请检查存储权限和可用空间。'); } }); }, 250);
    return () => clearTimeout(timeout);
  }, [state, notify]);
  useEffect(() => {
    const flush = () => { if (stateRef.current) void saveState(stateRef.current).catch(() => {}); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('qidu:flush', flush);
    return () => { window.removeEventListener('pagehide', flush); window.removeEventListener('qidu:flush', flush); };
  }, []);
  useEffect(() => {
    if (!state) return;
    const incoming = (event: StorageEvent) => {
      if (event.key !== 'qidu-state-v1' || !event.newValue) return;
      try {
        const next = JSON.parse(event.newValue) as LibraryState;
        if (next.version === 1 && next.updatedAt > (stateRef.current?.updatedAt ?? 0)) { stateRef.current = next; setState(next); }
      } catch { /* Ignore incomplete cross-tab messages. */ }
    };
    window.addEventListener('storage', incoming);
    return () => window.removeEventListener('storage', incoming);
  }, [!!state]);
  const updateSettings = useCallback((changes: Partial<Settings>) => mutate(previous => ({ ...previous, settings: { ...previous.settings, ...changes } })), [mutate]);
  const updateProgress = useCallback((id: string, chapter: number, ratio: number, anchor?: number) => {
    mutate(previous => {
      const record = previous.records[id] ?? emptyRecord();
      return { ...previous, lastBookId: id, records: { ...previous.records, [id]: { ...record, chapter, ratio: Math.min(1, Math.max(0, ratio)), anchor: anchor === undefined ? undefined : Math.min(1, Math.max(0, anchor)), lastReadAt: Date.now() } } };
    });
  }, [mutate]);
  const addTime = useCallback((id: string, seconds: number, end: number) => {
    mutate(previous => {
      const activity = { ...previous.activity };
      let start = end - seconds * 1000;
      while (start < end) {
        const date = new Date(start);
        const key = dayKey(date);
        const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
        const next = Math.min(midnight, end);
        activity[key] = { ...activity[key], [id]: (activity[key]?.[id] ?? 0) + (next - start) / 1000 };
        start = next;
      }
      const record = previous.records[id] ?? emptyRecord();
      return { ...previous, activity, records: { ...previous.records, [id]: { ...record, seconds: record.seconds + seconds } } };
    });
  }, [mutate]);
  const markFinished = useCallback((id: string, finished = true) => mutate(previous => ({ ...previous, records: { ...previous.records, [id]: { ...(previous.records[id] ?? emptyRecord()), finished } } })), [mutate]);
  const openBook = (book: Book) => {
    const record = stateRef.current?.records[book.id] ?? emptyRecord();
    updateProgress(book.id, Math.min(record.chapter, book.chapters.length - 1), record.ratio, record.anchor);
    navigate(`read/${book.id}`);
  };
  const openImport = () => { setDroppedFiles(undefined); setImportOpen(true); };
  const remove = async () => {
    if (!detail || deleting) return;
    setDeleting(true);
    try {
      if (isNative && (await ReadAloud.getState()).bookId === detail.id) await ReadAloud.command({ action: 'stop' });
      await deleteBook(detail.id);
      setBooks(previous => previous.filter(book => book.id !== detail.id));
      mutate(previous => {
        const records = { ...previous.records }; delete records[detail.id];
        return { ...previous, records, lastBookId: previous.lastBookId === detail.id ? undefined : previous.lastBookId };
      });
      setDetail(null); setDeleteConfirm(false); notify('已移出书架，历史阅读时长已保留。');
    } catch (reason) { notify(reason instanceof Error ? reason.message : '移除失败，请重试。'); }
    finally { setDeleting(false); }
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (route.page === 'read' || importOpen || detail || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement).tagName)) return;
      if (event.key === '/') { event.preventDefault(); searchInput.current?.focus(); }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [route.page, importOpen, detail]);
  useEffect(() => {
    const book = books.find(item => item.id === route.bookId);
    document.title = route.page === 'read' && book ? `${book.title} · 栖读` : `${route.page === 'stats' ? '阅读时光' : route.page === 'settings' ? '阅读偏好' : '我的书房'} · 栖读`;
  }, [route.page, route.bookId, books]);

  if (error) return <div className="loading-screen"><Logo /><h1>书房暂时没有打开</h1><p>{error}</p><button className="primary-button" onClick={() => location.reload()}>重新打开</button></div>;
  if (!state) return <div className="loading-screen"><Logo /><LoaderCircle className="spin" size={26} /><p>正在打开你的书房…</p></div>;
  const activeBook = books.find(book => book.id === route.bookId);
  const today = totalOfDay(state, dayKey());
  const readCount = books.filter(book => (state.records[book.id]?.lastReadAt ?? 0) > 0).length;

  return <>
    {route.page === 'read' && activeBook ? <Reader key={activeBook.id} book={activeBook} record={state.records[activeBook.id] ?? emptyRecord()} settings={state.settings} onProgress={updateProgress} onTime={addTime} onSettings={updateSettings} onExit={() => navigate('library')} onFinish={markFinished} /> : <div className="app-shell" onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { event.preventDefault(); if (event.dataTransfer.files.length) { setDroppedFiles(Array.from(event.dataTransfer.files)); setImportOpen(true); } }}>
      <aside className="sidebar"><a href="#/library" className="brand-link" aria-label="栖读首页"><Logo /></a>
        <span className="nav-label">我的空间</span>
        <nav className="main-nav" aria-label="主导航"><a href="#/library" className={route.page === 'library' || route.page === 'read' ? 'active' : ''}><Library size={20} strokeWidth={1.6} /><span>我的书架</span><small>{books.length}</small></a><a href="#/stats" className={route.page === 'stats' ? 'active' : ''}><Clock3 size={20} strokeWidth={1.6} /><span>阅读时光</span></a><a href="#/settings" className={route.page === 'settings' ? 'active' : ''}><Settings2 size={20} strokeWidth={1.6} /><span>阅读偏好</span></a></nav>
        <div className="sidebar-bottom"><div className="reading-companion"><Sprout size={25} strokeWidth={1.3} /><strong>在书里，安顿自己</strong><p>不必着急读完。<br />每一页，都算数。</p><div className="companion-rule" /><span>慢 慢 读 · 慢 慢 生 活</span></div><div className="local-status"><i className="live-dot" /><span>本地书房 · 离线可读</span><ShieldCheck size={14} /></div><span className="demo-version">{isNative ? '栖读 · 安卓体验版 0.2.0' : '栖读 · 网页体验版 0.2.0'}</span></div>
      </aside>
      <div className="main-shell"><header className="topbar"><div className="topbar-location"><span>我的空间</span><ChevronRight size={13} /><strong>{route.page === 'stats' ? '阅读时光' : route.page === 'settings' ? '阅读偏好' : '我的书房'}</strong></div><div className="mobile-brand"><Logo small /></div><div className="topbar-right"><div className="global-search"><Search size={17} /><input ref={searchInput} aria-label="搜索书名或作者" placeholder="搜索书名、作者…" value={query} onChange={event => { setQuery(event.target.value); if (route.page !== 'library') navigate('library'); }} />{query ? <button className="clear-search" aria-label="清除搜索" onClick={() => { setQuery(''); searchInput.current?.focus(); }}><X size={14} /></button> : <kbd>/</kbd>}</div><div className="profile-mark" title="你的本地书房"><Coffee size={19} strokeWidth={1.5} /></div></div></header>
        <main className="page-content">
          {route.page === 'stats' ? <Stats books={books} state={state} onOpen={openBook} /> : route.page === 'settings' ? <SettingsPage settings={state.settings} onChange={updateSettings} onReset={() => { updateSettings(defaultSettings); notify('已恢复默认阅读偏好。'); }} /> : <>
            {route.page === 'read' && !activeBook && <div className="inline-notice">这本书已不在书架中，请重新导入。</div>}
            <div className="page-heading"><div><span className="eyebrow">YOUR LITTLE READING NOOK</span><h1>我的书房<span className="heading-dot">.</span></h1><p>把喜欢的故事，安放在触手可及的地方。</p></div><button className="primary-button import-main" onClick={openImport}><Plus size={18} />导入书籍</button></div>
            <section className="welcome-grid"><div className="welcome-card"><div className="welcome-copy"><span className="small-label"><Sun size={14} />今天，也留一点时间给自己</span><h2>生活有点匆忙，<br />读书可以慢一点。</h2><p>翻开一页，让心在故事里歇一会儿。</p><span className="welcome-footnote"><span />一方书房，一段自己的时光</span></div><StillLife /></div><div className="today-card"><div className="card-heading"><span><Clock3 size={16} />今日阅读</span><a href="#/stats" aria-label="查看阅读时光"><ArrowRight size={17} /></a></div><div className="today-content"><div><div className="today-time"><strong>{Math.floor(today / 60)}</strong><span>分钟</span>{today < 60 && today > 0 && <small>{Math.floor(today)} 秒</small>}</div><p>{today >= state.settings.dailyGoal * 60 ? '今天的阅读目标，完成了。' : today > 0 ? '每一次翻页，都离自己更近。' : '故事正等着你，翻开第一章吧。'}</p></div><GoalRing seconds={today} goal={state.settings.dailyGoal} /></div><div className="goal-caption"><span>每日小目标</span><b>{state.settings.dailyGoal} 分钟</b></div></div></section>
            {books.length > 0 && <ContinueReading books={books} state={state} onOpen={openBook} />}
            <Shelf books={books} state={state} query={query} onOpen={openBook} onDetail={book => { setDetail(book); setDeleteConfirm(false); }} onImport={openImport} onClear={() => setQuery('')} />
            <footer className="shelf-footer"><Feather size={18} strokeWidth={1.3} /><span>读过的每一页，都会成为你的一部分。</span><small><HardDrive size={12} />{isNative ? '书籍与记录仅保存在此设备的栖读应用内' : '书籍与记录仅保存在此浏览器'}</small></footer>
          </>}
        </main>
      </div>
      <nav className="mobile-nav" aria-label="手机导航"><a href="#/library" className={route.page === 'library' || route.page === 'read' ? 'active' : ''}><Library size={21} /><span>书房</span></a><a href="#/stats" className={route.page === 'stats' ? 'active' : ''}><Clock3 size={21} /><span>时光</span></a><button onClick={openImport}><Plus size={22} /><span>导入</span></button><a href="#/settings" className={route.page === 'settings' ? 'active' : ''}><Settings2 size={21} /><span>偏好</span></a></nav>
    </div>}
    {route.page !== 'read' && <NarrationMiniPlayer onOpen={id => navigate(`read/${id}`)} />}
    {importOpen && <ImportModal existing={books} initialFiles={droppedFiles} onAdded={added => setBooks(previous => [...added, ...previous])} onClose={() => { setImportOpen(false); setDroppedFiles(undefined); }} />}
    {detail && <Modal title={deleteConfirm ? '和这本书暂时告别？' : '关于这本书'} subtitle={deleteConfirm ? '书籍文件和阅读进度会从本机移除，历史阅读时长将保留。' : '每一个故事，都有属于自己的位置'} onClose={() => { if (!deleting) { setDetail(null); setDeleteConfirm(false); } }} className="detail-modal"><div className="book-detail"><Cover book={detail} /><div><span className="format-tag">{detail.format}</span><h3>{detail.title}</h3><p>{detail.author}</p><span>{detail.chapters.length} 章 · 约 {(detail.chars / 10000).toFixed(1)} 万字</span><span>已读 {bookProgress(detail, state.records[detail.id])}% · {duration(state.records[detail.id]?.seconds ?? 0, true)}</span>{detail.demo && <small>原创示例内容，供排版与交互体验</small>}</div></div><div className="detail-actions">{deleteConfirm ? <><button className="secondary-button" disabled={deleting} onClick={() => setDeleteConfirm(false)}>保留这本书</button><button className="danger-button" disabled={deleting} onClick={() => void remove()}>{deleting ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}确认移除</button></> : <><button className="primary-button" onClick={() => { setDetail(null); openBook(detail); }}><BookOpen size={17} />打开阅读</button><button className="secondary-button" onClick={() => { markFinished(detail.id, !state.records[detail.id]?.finished); notify(state.records[detail.id]?.finished ? '已标记为未读完。' : '已标记为读完。'); }}><BookCheck size={16} />{state.records[detail.id]?.finished ? '标记未读完' : '标记读完'}</button><button className="plain-button danger-text" onClick={() => setDeleteConfirm(true)}><Trash2 size={16} />移出书架</button></>}</div><p className="source-filename" title={detail.sourceName}>来源：{detail.sourceName}</p></Modal>}
    {toast && <div role="status" className="toast"><Check size={17} /><span>{toast}</span><button aria-label="关闭提示" onClick={() => setToast('')}><X size={16} /></button></div>}
    <span className="sr-only" aria-live="polite">书架共 {books.length} 本，已打开 {readCount} 本</span>
  </>;
}

function GoalRing({ seconds, goal }: { seconds: number; goal: number }) {
  const percent = Math.min(100, Math.floor(seconds / (goal * 60) * 100));
  return <div className="goal-ring" aria-label={`今日目标完成 ${percent}%`}><svg viewBox="0 0 88 88"><circle cx="44" cy="44" r="37" fill="none" stroke="currentColor" strokeWidth="5" /><circle className="ring-progress" cx="44" cy="44" r="37" fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray="232.48" strokeDashoffset={232.48 * (1 - percent / 100)} transform="rotate(-90 44 44)" /></svg><span>{percent}<small>%</small></span></div>;
}
function ContinueReading({ books, state, onOpen }: { books: Book[]; state: LibraryState; onOpen: (book: Book) => void }) {
  const last = books.find(book => book.id === state.lastBookId);
  const book = last ?? books[0];
  const record = state.records[book.id];
  const progress = bookProgress(book, record);
  return <section className="continue-card"><Cover book={book} /><div className="continue-info"><span className="small-label"><span className="tiny-line" />{last ? '上次读到这里' : '你的下一段阅读时光'}</span><h3>{book.title}<small>{book.author}</small></h3><p>{book.chapters[record?.chapter ?? 0]?.title} <span>·</span> {last ? `已读 ${progress}%` : '故事从这里开始'}</p></div><div className="continue-progress"><div><span>阅读进度</span><b>{progress}%</b></div><div className="progress-track"><i style={{ width: `${progress}%` }} /></div></div><button className="secondary-button" onClick={() => onOpen(book)}>{last ? '继续阅读' : '翻开这本书'}<ArrowRight size={17} /></button></section>;
}

function Shelf({ books, state, query, onOpen, onDetail, onImport, onClear }: { books: Book[]; state: LibraryState; query: string; onOpen: (book: Book) => void; onDetail: (book: Book) => void; onImport: () => void; onClear: () => void }) {
  const [filter, setFilter] = useState<'all' | 'reading' | 'finished'>('all');
  const [sort, setSort] = useState('added');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const reading = books.filter(book => state.records[book.id]?.lastReadAt && !state.records[book.id]?.finished).length;
  const finished = books.filter(book => state.records[book.id]?.finished).length;
  const filtered = books.filter(book => {
    const record = state.records[book.id];
    return (`${book.title} ${book.author}`).toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'all' || (filter === 'reading' ? record?.lastReadAt && !record?.finished : record?.finished));
  }).sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'zh-CN') : sort === 'time' ? (state.records[b.id]?.seconds ?? 0) - (state.records[a.id]?.seconds ?? 0) : sort === 'recent' ? (state.records[b.id]?.lastReadAt ?? 0) - (state.records[a.id]?.lastReadAt ?? 0) : b.addedAt - a.addedAt);
  const tabs = [{ id: 'all' as const, label: '全部书籍', count: books.length }, { id: 'reading' as const, label: '正在阅读', count: reading }, { id: 'finished' as const, label: '已经读完', count: finished }];
  return <section className="shelf-section" aria-label="书籍列表"><div className="shelf-toolbar"><div className="shelf-tabs" role="tablist" aria-label="书籍状态">{tabs.map(tab => <button key={tab.id} role="tab" aria-selected={filter === tab.id} className={filter === tab.id ? 'active' : ''} onClick={() => setFilter(tab.id)}>{tab.label}<span>{tab.count}</span></button>)}</div><div className="shelf-controls"><label className="sort-select"><ArrowDownUp size={14} /><select aria-label="书籍排序" value={sort} onChange={event => setSort(event.target.value)}><option value="added">最近添加</option><option value="recent">最近阅读</option><option value="title">书名排序</option><option value="time">阅读时长</option></select></label><div className="view-toggle"><button className={view === 'grid' ? 'active' : ''} aria-label="封面视图" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 size={16} /></button><button className={view === 'list' ? 'active' : ''} aria-label="列表视图" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={17} /></button></div></div></div>
    {query && <div className="search-summary">找到 {filtered.length} 本与“{query}”相关的书<button onClick={onClear}>清除搜索<X size={13} /></button></div>}
    {filtered.length ? <div className={`book-grid ${view === 'list' ? 'list-view' : ''}`}>{filtered.map(book => {
      const record = state.records[book.id];
      const progress = bookProgress(book, record);
      return <article className="book-card" key={book.id}><button className="book-cover-button" onClick={() => onOpen(book)} aria-label={`阅读《${book.title}》`}><Cover book={book} /><span className="cover-hover"><BookOpen size={21} /><span>{record?.lastReadAt ? '继续阅读' : '翻开故事'}</span></span>{record?.finished && <span className="finished-badge"><Check size={11} />已读完</span>}</button><div className="book-info"><div className="book-title-row"><button className="book-title-button" onClick={() => onOpen(book)}><h3 title={book.title}>{book.title}</h3></button><button className="book-more icon-button" onClick={() => onDetail(book)} aria-label={`${book.title}的详情与管理`}><Ellipsis size={19} /></button></div><p>{book.author}</p><div className="book-meta"><span className={`format-tag format-${book.format.toLowerCase()}`}>{book.format}</span><span>{record?.lastReadAt ? `已读 ${progress}%` : book.demo ? '示例书籍' : '尚未翻阅'}</span></div><div className="book-list-time"><Clock3 size={14} />{duration(record?.seconds ?? 0, true)}<span>{book.chapters.length} 章</span></div></div></article>;
    })}<button className="add-book-card" onClick={onImport}><span><Plus size={25} strokeWidth={1.4} /></span><strong>下一本，读什么？</strong><p>导入你的心头好</p><small>TXT · EPUB · Markdown</small></button></div> : <div className="empty-state"><FolderHeart size={45} strokeWidth={1.1} /><h3>{query ? '这个故事，还没来到书架' : filter === 'reading' ? '下一页的故事，等你翻开' : filter === 'finished' ? '读完的故事，会珍藏在这里' : '属于你的书房，从一本书开始'}</h3><p>{query ? '换个关键词，或导入你正在寻找的书。' : filter === 'all' ? '导入本地书籍，把好故事带到身边。' : '不必赶进度，照着自己的节奏读就好。'}</p><button className="secondary-button" onClick={query ? onClear : filter === 'all' ? onImport : () => setFilter('all')}>{query ? '查看全部书籍' : filter === 'all' ? '导入第一本书' : '去书架挑一本'}<ArrowRight size={16} /></button></div>}
  </section>;
}

function Stats({ books, state, onOpen }: { books: Book[]; state: LibraryState; onOpen: (book: Book) => void }) {
  const today = totalOfDay(state, dayKey());
  const total = Object.keys(state.activity).reduce((sum, key) => sum + totalOfDay(state, key), 0);
  const days = Object.keys(state.activity).filter(key => totalOfDay(state, key) >= 1).length;
  const finished = books.filter(book => state.records[book.id]?.finished).length;
  const week = Array.from({ length: 7 }, (_, i) => { const date = new Date(); date.setDate(date.getDate() - 6 + i); return { date, key: dayKey(date), seconds: totalOfDay(state, dayKey(date)) }; });
  const maximum = Math.max(60, ...week.map(day => day.seconds));
  const touched = books.filter(book => (state.records[book.id]?.seconds ?? 0) > 0).sort((a, b) => (state.records[b.id]?.seconds ?? 0) - (state.records[a.id]?.seconds ?? 0));
  const deletedSeconds = Object.values(state.activity).reduce((sum, activity) => sum + Object.entries(activity).filter(([id]) => !books.some(book => book.id === id)).reduce((sub, [, seconds]) => sub + seconds, 0), 0);
  return <><div className="page-heading"><div><span className="eyebrow">EVERY PAGE COUNTS</span><h1>阅读时光<span className="heading-dot">.</span></h1><p>那些安静的片刻，都在这里留下了痕迹。</p></div><span className="quiet-badge"><Sprout size={15} />慢慢来，也是在向前</span></div><div className="stat-cards">{[{ icon: <Clock3 size={20} />, label: '累计阅读', value: duration(total, true) }, { icon: <Sun size={20} />, label: '今天读了', value: duration(today, true) }, { icon: <BookCheck size={20} />, label: '读完的故事', value: `${finished} 本` }, { icon: <Sprout size={20} />, label: '相伴的日子', value: `${days} 天` }].map(item => <div className="stat-card" key={item.label}><span>{item.icon}{item.label}</span><strong>{item.value}</strong></div>)}</div>
    <div className="stats-middle"><section className="panel weekly-panel"><div className="section-title"><div><h2>这一周的阅读节奏</h2><p>最近七天 · 按设备本地日期统计</p></div><TrendingUp size={21} strokeWidth={1.4} /></div><div className="week-chart" role="img" aria-label={`最近七天每天阅读时长：${week.map(day => `${day.date.getMonth() + 1}月${day.date.getDate()}日${duration(day.seconds, true)}`).join('，')}`}><span className="chart-top-label">{duration(maximum)}</span><div className="chart-gridline top" /><div className="chart-gridline middle" /><div className="chart-gridline bottom" />{week.map((day, i) => <div className={`chart-day ${i === 6 ? 'today' : ''}`} key={day.key}><div className="chart-column"><span className="bar-label">{day.seconds > 0 ? duration(day.seconds, true) : ''}</span><div className="chart-bar" style={{ '--bar-height': `${day.seconds / maximum * 100}%` } as CSSProperties} /></div><span>{i === 6 ? '今天' : ['日', '一', '二', '三', '四', '五', '六'][day.date.getDay()]}</span><small>{day.date.getMonth() + 1}/{day.date.getDate()}</small></div>)}</div>{total === 0 && <p className="chart-empty-note">现在还是一张白纸，翻开书后，时光就有了形状。</p>}</section><section className="panel stats-goal"><span className="small-label"><Sparkles size={15} />给自己的小约定</span><h2>每天 {state.settings.dailyGoal} 分钟</h2><GoalRing seconds={today} goal={state.settings.dailyGoal} /><p>{today >= state.settings.dailyGoal * 60 ? '今天的目标已完成，好好享受阅读吧。' : `再读 ${Math.max(1, Math.ceil(state.settings.dailyGoal - today / 60))} 分钟，完成今天的小目标。`}</p><a className="text-link" href="#/settings">调整阅读目标<ChevronRight size={15} /></a></section></div>
    <section className="panel book-time-panel"><div className="section-title"><div><h2>时间，花在了这些故事里</h2><p>每本书独立计时，离开阅读页或切到后台即暂停。</p></div><BookMarked size={21} strokeWidth={1.3} /></div>{touched.length ? touched.map(book => <button className="book-time-row" key={book.id} onClick={() => onOpen(book)}><Cover book={book} /><div><strong>{book.title}</strong><span>{book.author} · 已读 {bookProgress(book, state.records[book.id])}%</span></div><b>{duration(state.records[book.id].seconds, true)}</b><ChevronRight size={18} /></button>) : <div className="time-empty"><BookOpen size={31} strokeWidth={1.2} /><p>打开一本书，开始记录第一段阅读时光。</p><a href="#/library" className="text-link">回书房看看<ArrowRight size={15} /></a></div>}{deletedSeconds > 0 && <p className="deleted-stats">另有 {duration(deletedSeconds, true)} 来自已移出书架的书籍，仍计入累计阅读。</p>}</section></>;
}

function SettingsPage({ settings, onChange, onReset }: { settings: Settings; onChange: (changes: Partial<Settings>) => void; onReset: () => void }) {
  return <><div className="page-heading"><div><span className="eyebrow">MAKE YOURSELF AT HOME</span><h1>阅读偏好<span className="heading-dot">.</span></h1><p>好的阅读体验，应该刚好合你的心意。</p></div><span className="quiet-badge"><Check size={15} />更改自动保存</span></div><div className="settings-grid"><section className="panel settings-panel"><div className="section-title"><div><h2>你的阅读方式</h2><p>这些设置会应用于每一本书</p></div><button className="text-link" onClick={onReset}>恢复默认</button></div><Preferences settings={settings} onChange={onChange} withGoal /></section><div className="settings-right"><section className={`reading-preview theme-${settings.theme} font-${settings.font}`} style={{ '--reading-size': `${settings.fontSize}px`, '--reading-line': settings.lineHeight } as CSSProperties}><span className="preview-label">一页预览</span><h3>风从山间来</h3><p>窗边有一把旧藤椅，椅背被许多个午后磨得光亮。坐下时，院子里的桂花正落在膝头。</p><p>远处有人推开木门，轻轻的一声，像翻过一页读过很多次的书。</p><span className="preview-end">— 把日子，读成喜欢的样子 —</span></section><section className="privacy-panel"><ShieldCheck size={23} strokeWidth={1.3} /><div><h3>只属于你的本地书房</h3><p>{isNative ? '离线阅读无需账号，书籍保存在应用本地。主动启用在线朗读时，待朗读文字会发送给所配语音服务。升级请覆盖安装；卸载或清除数据会移除书房，请保留原文件。' : '无需账号，文件不上传。书籍、进度和时长存储在当前浏览器。清除网站数据或更换浏览器后无法自动恢复，请保留书籍原文件。'}</p><span>切换后台或离开阅读页时，看书计时暂停；听书可在后台继续，时长单独保存。</span></div></section></div></div></>;
}
