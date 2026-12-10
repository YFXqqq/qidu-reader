import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import type { Book, LibraryState } from './types';

const ROOT = 'qidu/books';
let directoryReady: Promise<void> | undefined;
let stateQueue = Promise.resolve();
async function ensureDirectory(): Promise<void> {
  directoryReady ??= Filesystem.mkdir({ path: ROOT, directory: Directory.Data, recursive: true }).catch(error => {
    if (error?.code !== 'OS-PLUG-FILE-0010') { directoryReady = undefined; throw new Error('无法创建本地书房，请检查应用存储空间。'); }
  });
  return directoryReady;
}
function bookPath(id: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('书籍标识无效，无法保存。');
  return `${ROOT}/${id}.json`;
}
export async function saveNativeBooks(books: Book[]): Promise<void> {
  await ensureDirectory();
  for (const book of books) {
    const destination = bookPath(book.id);
    const temporary = `${destination}.importing`;
    try {
      await Filesystem.writeFile({ path: temporary, directory: Directory.Data, encoding: Encoding.UTF8, data: JSON.stringify(book) });
      // Only complete imports appear in the library directory listing.
      await Filesystem.rename({ from: temporary, to: destination, directory: Directory.Data, toDirectory: Directory.Data });
    } catch { throw new Error('书籍未能保存到手机，请检查可用空间后重试。'); }
  }
}
export async function readNativeBooks(): Promise<Book[]> {
  await ensureDirectory();
  const directory = await Filesystem.readdir({ path: ROOT, directory: Directory.Data });
  const books: Book[] = [];
  for (const file of directory.files.filter(file => file.type === 'file' && /^[a-zA-Z0-9-]+\.json$/.test(file.name))) {
    try {
      const result = await Filesystem.readFile({ path: `${ROOT}/${file.name}`, directory: Directory.Data, encoding: Encoding.UTF8 });
      const book = JSON.parse(String(result.data)) as Book;
      if (!book.id || !Array.isArray(book.chapters) || !book.chapters.length) throw new Error('Invalid book');
      books.push(book);
    } catch { throw new Error(`本地书籍 ${file.name} 未能完整读取。为保护已有数据，书房不会自动重置。`); }
  }
  return books;
}
export async function deleteNativeBook(id: string): Promise<void> {
  try { await Filesystem.deleteFile({ path: bookPath(id), directory: Directory.Data }); }
  catch { throw new Error('未能移除这本书，请重试。'); }
}
export async function readNativeState(): Promise<LibraryState | undefined> {
  const result = await Preferences.get({ key: 'qidu-state-v1' });
  if (!result.value) return undefined;
  try {
    const state = JSON.parse(result.value) as LibraryState;
    if (state.version !== 1 || !state.records || !state.activity || !state.settings) throw new Error('Invalid state');
    return state;
  } catch { throw new Error('本地阅读记录未能完整读取。为保护已有数据，书房不会自动重置。'); }
}
export function saveNativeState(state: LibraryState): Promise<void> {
  const task = stateQueue.catch(() => {}).then(async () => {
    const previous = await readNativeState();
    if (!previous || previous.updatedAt <= state.updatedAt) await Preferences.set({ key: 'qidu-state-v1', value: JSON.stringify(state) });
  });
  stateQueue = task;
  return task;
}
