export type BookFormat = 'TXT' | 'EPUB' | 'MD' | 'HTML';
export type Theme = 'paper' | 'white' | 'sage' | 'night';
export interface Chapter {
  id: string;
  title: string;
  html: string;
  chars: number;
  path?: string;
}
export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  cover: number;
  coverUrl?: string;
  chapters: Chapter[];
  chars: number;
  addedAt: number;
  hash: string;
  sourceName: string;
  demo?: boolean;
}
export interface ReadingRecord {
  chapter: number;
  ratio: number;
  anchor?: number;
  seconds: number;
  lastReadAt: number;
  finished: boolean;
}
export interface Settings {
  fontSize: number;
  lineHeight: number;
  font: 'serif' | 'sans';
  theme: Theme;
  mode: 'scroll' | 'paged';
  dailyGoal: number;
}
export interface LibraryState {
  version: 1;
  records: Record<string, ReadingRecord>;
  activity: Record<string, Record<string, number>>;
  settings: Settings;
  lastBookId?: string;
  updatedAt: number;
}
export const defaultSettings: Settings = {
  fontSize: 20,
  lineHeight: 1.9,
  font: 'serif',
  theme: 'paper',
  mode: 'scroll',
  dailyGoal: 30,
};
export const emptyRecord = (): ReadingRecord => ({ chapter: 0, ratio: 0, seconds: 0, lastReadAt: 0, finished: false });
export function dayKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function duration(seconds: number, exact = false): string {
  const value = Math.max(0, Math.floor(seconds));
  if (value < 60) return `${value} 秒`;
  if (value < 3600) return exact ? `${Math.floor(value / 60)} 分 ${value % 60} 秒` : `${Math.floor(value / 60)} 分钟`;
  return `${Math.floor(value / 3600)} 小时 ${Math.floor((value % 3600) / 60)} 分钟`;
}
export function bookProgress(book: Book, record?: ReadingRecord): number {
  if (!record) return 0;
  if (record.finished) return 100;
  const before = book.chapters.slice(0, record.chapter).reduce((sum, chapter) => sum + Math.max(1, chapter.chars), 0);
  const current = Math.max(1, book.chapters[record.chapter]?.chars ?? 1);
  const total = book.chapters.reduce((sum, chapter) => sum + Math.max(1, chapter.chars), 0);
  return Math.min(99, Math.floor((before + current * (record.anchor ?? record.ratio)) / Math.max(1, total) * 100));
}
