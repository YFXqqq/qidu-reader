import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, FileText, FolderOpen, LoaderCircle, ShieldCheck, Upload, XCircle } from 'lucide-react';
import type { Book } from './types';
import { importFile } from './importer';
import { saveBooks } from './storage';
import { Modal } from './ui';
import { isNative } from './platform';

type Result = { name: string; status: 'pending' | 'reading' | 'done' | 'error' | 'duplicate'; message?: string };
export function ImportModal({ existing, initialFiles, onAdded, onClose }: { existing: Book[]; initialFiles?: File[]; onAdded: (books: Book[]) => void; onClose: () => void }) {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ran = useRef(false);
  const busyRef = useRef(false);
  const importedHashes = useRef(new Set(existing.map(book => book.hash)));
  const run = async (files: File[]) => {
    if (busyRef.current || !files.length) return;
    busyRef.current = true; setBusy(true);
    const selected = files.slice(0, 30);
    setResults(selected.map(file => ({ name: file.name, status: 'pending' })));
    const update = (index: number, changes: Partial<Result>) => setResults(previous => previous.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item));
    const added: Book[] = [];
    for (let i = 0; i < selected.length; i++) {
      update(i, { status: 'reading' });
      // Yield to paint progress before parsing a local archive.
      await new Promise(resolve => setTimeout(resolve, 30));
      try {
        const book = await importFile(selected[i]);
        if (importedHashes.current.has(book.hash)) { update(i, { status: 'duplicate', message: '这本书已在书架中，保留原有进度' }); continue; }
        await saveBooks([book]);
        added.push(book); importedHashes.current.add(book.hash);
        update(i, { status: 'done', message: `${book.chapters.length} 章 · 已保存到本地` });
      } catch (error) { update(i, { status: 'error', message: error instanceof Error ? error.message : '导入失败，请检查文件后重试。' }); }
    }
    if (added.length) onAdded(added);
    setBusy(false); busyRef.current = false;
    if (input.current) input.current.value = '';
  };
  useEffect(() => { if (initialFiles?.length && !ran.current) { ran.current = true; void run(initialFiles); } }, []);
  const done = results.filter(result => result.status === 'done').length;
  return <Modal title="把喜欢的故事，带进来" subtitle="选择本地书籍，就能开始一段新的阅读时光" onClose={() => { if (!busyRef.current) onClose(); }} className="import-modal">
    <input ref={input} type="file" multiple accept={isNative ? '*/*' : '.txt,.text,.log,.epub,.md,.markdown,.html,.htm'} aria-label="选择书籍文件" className="sr-only" onChange={event => void run(Array.from(event.target.files ?? []))} />
    <div className={`import-dropzone ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); event.stopPropagation(); setDragging(false); void run(Array.from(event.dataTransfer.files)); }}>
      <div className="upload-illustration"><FileText size={35} strokeWidth={1.2} /><span><Upload size={15} /></span></div>
      <h3>{busy ? '正在安放你的故事…' : '把书籍拖到这里'}</h3><p>或从设备中选择文件 · 单本最大 64 MB</p>
      <button className="primary-button" disabled={busy} onClick={() => input.current?.click()}>{busy ? <LoaderCircle className="spin" size={17} /> : <FolderOpen size={17} />}{busy ? '正在导入' : '选择书籍文件'}</button>
      <div className="supported-formats"><span>TXT</span><span>EPUB</span><span>Markdown</span><span>HTML</span></div>
    </div>
    {results.length > 0 && <div className="import-results" aria-live="polite">{results.map((result, index) => <div className={`import-result ${result.status}`} key={`${result.name}-${index}`}>
      {result.status === 'done' ? <CheckCircle2 size={19} /> : result.status === 'error' ? <XCircle size={19} /> : result.status === 'duplicate' ? <Check size={19} /> : <LoaderCircle size={19} className={result.status === 'reading' ? 'spin' : ''} />}
      <div><strong>{result.name}</strong><span>{result.message || (result.status === 'reading' ? '正在解析文件…' : '等待导入')}</span></div>
    </div>)}</div>}
    <p className="privacy-hint"><ShieldCheck size={15} />文件仅在本机解析与保存，不上传到服务器。每次最多导入 30 本。</p>
    {results.length > 0 && !busy && <button className="primary-button full-width" onClick={onClose}>{done ? `去书架看看 · 已导入 ${done} 本` : '返回书架'}<ArrowRight size={17} /></button>}
  </Modal>;
}
