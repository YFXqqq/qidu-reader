import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';

export const isNative = Capacitor.isNativePlatform();
export let appIsActive = true;
const ReaderScreen = registerPlugin<{
  setReading(options: { enabled: boolean }): Promise<void>;
  setBackground(options: { color: string }): Promise<void>;
}>('ReaderScreen');
const backHandlers: (() => boolean)[] = [];
export function addBackHandler(handler: () => boolean): () => void {
  backHandlers.push(handler);
  return () => { const index = backHandlers.indexOf(handler); if (index >= 0) backHandlers.splice(index, 1); };
}
export async function handleBack(): Promise<void> {
  for (let i = backHandlers.length - 1; i >= 0; i--) if (backHandlers[i]()) return;
  if (location.hash && !['#/library', '#/', '#'].includes(location.hash)) {
    window.dispatchEvent(new Event('qidu:reader-exit'));
    location.hash = '/library';
  }
  else if (isNative) { window.dispatchEvent(new Event('qidu:flush')); await App.minimizeApp(); }
}
export async function setSystemTheme(night: boolean, color = '#f7f5ef'): Promise<void> {
  if (isNative) await Promise.allSettled([
    SystemBars.setStyle({ style: night ? SystemBarsStyle.Dark : SystemBarsStyle.Light }),
    ReaderScreen.setBackground({ color }),
  ]);
}
export async function setReadingScreen(enabled: boolean): Promise<void> {
  if (isNative) await ReaderScreen.setReading({ enabled }).catch(() => {});
}
export async function initializePlatform(): Promise<void> {
  window.addEventListener('qidu:back', () => { void handleBack(); });
  if (!isNative) return;
  document.documentElement.dataset.platform = 'android';
  // Android handles cutouts and system bars in its native container.
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=contain');
  const dispatch = (active: boolean) => {
    appIsActive = active;
    window.dispatchEvent(new CustomEvent('qidu:activity', { detail: { isActive: active } }));
    if (!active) queueMicrotask(() => window.dispatchEvent(new Event('qidu:flush')));
  };
  await App.addListener('appStateChange', ({ isActive }) => dispatch(isActive));
  await App.addListener('backButton', () => { void handleBack(); });
  const state = await App.getState();
  dispatch(state.isActive);
}
