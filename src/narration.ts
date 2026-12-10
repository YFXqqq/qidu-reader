import { registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { useEffect, useSyncExternalStore } from 'react';
import { isNative } from './platform';

export interface SpeechState {
  bookId: string; title: string; chapter: number; chapterTitle: string; offset: number; text: string;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error' | 'completed';
  message: string; provider: 'local' | 'azure'; seconds: number; rate: number; sleepMinutes: number;
}
export interface SpeechConfig {
  provider: 'local' | 'azure'; region: string; voice: string; localVoice: string; rate: number; keySet: boolean;
}
export const defaultSpeechConfig: SpeechConfig = { provider: 'local', region: 'eastasia', voice: 'zh-CN-XiaoxiaoNeural', localVoice: '', rate: 1, keySet: false };
export const ReadAloud = registerPlugin<{
  getState(): Promise<SpeechState>;
  getConfig(): Promise<SpeechConfig>;
  saveConfig(options: SpeechConfig & { apiKey?: string; clearKey?: boolean }): Promise<SpeechConfig>;
  getVoices(): Promise<{ voices: { id: string; name: string }[] }>;
  openVoiceSettings(): Promise<void>;
  command(options: { action: string; bookId?: string; chapter?: number; offset?: number; minutes?: number }): Promise<void>;
  addListener(event: 'speechState', callback: (state: SpeechState) => void): Promise<PluginListenerHandle>;
}>('ReadAloud');
const idle: SpeechState = { bookId: '', title: '', chapter: 0, chapterTitle: '', offset: 0, text: '', status: 'idle', message: '', provider: 'local', seconds: 0, rate: 1, sleepMinutes: 0 };
let current = idle;
const subscribers = new Set<() => void>();
let initialized = false;
function update(state: Partial<SpeechState>) { current = { ...idle, ...state }; for (const subscriber of subscribers) subscriber(); }
export async function refreshSpeech() { if (isNative) update(await ReadAloud.getState()); }
function initialize() {
  if (!isNative || initialized) return;
  initialized = true;
  void ReadAloud.addListener('speechState', update).then(() => refreshSpeech()).catch(() => {});
  const refresh = () => { void refreshSpeech().catch(() => {}); };
  window.addEventListener('focus', refresh);
  window.addEventListener('qidu:activity', event => { if ((event as CustomEvent<{ isActive: boolean }>).detail.isActive) refresh(); });
}
export function useNarration() {
  useEffect(initialize, []);
  return useSyncExternalStore(callback => { subscribers.add(callback); return () => { subscribers.delete(callback); }; }, () => current);
}

// Match Android's collapsed text while retaining positions in the original DOM.
const blocks = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
export function visibleSpeechOffset(root: HTMLElement, viewport: HTMLElement, pageWindow: HTMLElement): number {
  const top = viewport.getBoundingClientRect().top + 30;
  const bounds = pageWindow.getBoundingClientRect();
  const bottom = viewport.getBoundingClientRect().bottom - 30;
  let length = 0, pendingSpace = false, found: number | undefined;
  const visible = (rect: DOMRect) => rect.bottom > top && rect.top < bottom && rect.right > bounds.left + 1 && rect.left < bounds.right - 1;
  const visit = (node: Node) => {
    if (found !== undefined) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue ?? '';
      const range = document.createRange(); range.selectNodeContents(node);
      const hasVisibleText = Array.from(range.getClientRects()).some(visible);
      for (let index = 0; index < value.length; index++) {
        if (/\s/u.test(value[index])) { pendingSpace = length > 0; continue; }
        if (pendingSpace) { length++; pendingSpace = false; }
        if (hasVisibleText) {
          range.setStart(node, index); range.setEnd(node, index + 1);
          if (Array.from(range.getClientRects()).some(visible)) { found = length; return; }
        }
        length++;
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const block = blocks.has((node as Element).tagName);
      if (block) pendingSpace = length > 0;
      for (const child of Array.from(node.childNodes)) visit(child);
      if (block) pendingSpace = length > 0;
    }
  };
  visit(root); return found ?? 0;
}
