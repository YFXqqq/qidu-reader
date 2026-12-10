import type { Book, LibraryState } from './types';
import { defaultSettings } from './types';
import { sampleBooks } from './samples';
import { isNative } from './platform';
import { deleteNativeBook, readNativeBooks, readNativeState, saveNativeBooks, saveNativeState } from './nativeStorage';

let database: Promise<IDBDatabase> | undefined;
const BACKUP_KEY = 'qidu-state-v1';
function db(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('qidu-local-library', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('books', { keyPath: 'id' });
      request.result.createObjectStore('state');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('无法打开本地书房。请允许浏览器存储数据，并退出隐私浏览模式后重试。'));
    request.onblocked = () => reject(new Error('本地书房正在被其他页面占用，请关闭旧页面后重试。'));
  });
  return database;
}
async function read<T>(store: string, key?: string): Promise<T> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store, 'readonly');
    const request = key === undefined ? tx.objectStore(store).getAll() : tx.objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}
export async function saveBooks(books: Book[]): Promise<void> {
  if (isNative) return saveNativeBooks(books);
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('books', 'readwrite');
    for (const book of books) tx.objectStore('books').put(book);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(new Error('保存失败，设备可用空间可能不足。请清理空间后重试。'));
  });
}
export async function deleteBook(id: string): Promise<void> {
  if (isNative) return deleteNativeBook(id);
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('books', 'readwrite');
    tx.objectStore('books').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(new Error('移除失败，请重试。'));
  });
}
export function backupState(state: LibraryState): void {
  try {
    const previous = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') as LibraryState | null;
    if (previous && previous.updatedAt > state.updatedAt) return;
  } catch { /* Replace malformed backups with the current valid state. */ }
  localStorage.setItem(BACKUP_KEY, JSON.stringify(state));
}
export async function saveState(state: LibraryState): Promise<void> {
  try { backupState(state); } catch { /* IndexedDB remains the primary store when localStorage is full. */ }
  if (isNative) return saveNativeState(state);
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('state', 'readwrite');
    const store = tx.objectStore('state');
    const current = store.get('library');
    current.onsuccess = () => {
      if (!current.result || current.result.updatedAt <= state.updatedAt) store.put(state, 'library');
    };
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(new Error('阅读记录保存失败，请检查浏览器存储空间。'));
  });
}
export async function loadLibrary(): Promise<{ books: Book[]; state: LibraryState }> {
  const [books, stored] = isNative
    ? await Promise.all([readNativeBooks(), readNativeState()])
    : await Promise.all([read<Book[]>('books'), read<LibraryState | undefined>('state', 'library')]);
  let backup: LibraryState | undefined;
  try { backup = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') ?? undefined; } catch { /* Ignore an interrupted backup. */ }
  const validBackup = backup?.version === 1 && backup.records && backup.activity && backup.settings ? backup : undefined;
  const saved = validBackup && (!stored || validBackup.updatedAt > stored.updatedAt) ? validBackup : stored;
  if (saved) return { books, state: { ...saved, settings: { ...defaultSettings, ...saved.settings } } };
  const initialBooks = books.length ? books : sampleBooks();
  const state: LibraryState = { version: 1, records: {}, activity: {}, settings: defaultSettings, updatedAt: Date.now() };
  await saveBooks(initialBooks);
  await saveState(state);
  return { books: initialBooks, state };
}
