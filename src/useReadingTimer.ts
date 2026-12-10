import { useCallback, useEffect, useRef, useState } from 'react';
import { appIsActive, isNative } from './platform';

export function useReadingTimer(bookId: string, onTime: (id: string, seconds: number, end: number) => void) {
  const latest = useRef(onTime);
  latest.current = onTime;
  const pauseRef = useRef<() => void>(() => {});
  const pauseReading = useCallback(() => pauseRef.current(), []);
  const [session, setSession] = useState(0);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    let started: number | null = null;
    let sessionTime = 0;
    let nativeActive = appIsActive;
    let windowFocused = document.hasFocus() || isNative;
    const flush = () => {
      if (started === null) return;
      const now = performance.now();
      const seconds = Math.min(5, Math.max(0, (now - started) / 1000));
      started = now;
      if (seconds > 0) { sessionTime += seconds; latest.current(bookId, seconds, Date.now()); setSession(sessionTime); }
    };
    const eligibility = () => document.visibilityState === 'visible' && windowFocused && nativeActive && location.hash === `#/read/${bookId}`;
    const sync = () => {
      if (eligibility()) { if (started === null) started = performance.now(); setRunning(true); }
      else { flush(); started = null; setRunning(false); }
    };
    const stop = () => { windowFocused = false; flush(); started = null; setRunning(false); };
    pauseRef.current = stop;
    const routeChanged = () => { if (location.hash !== `#/read/${bookId}`) stop(); };
    const focus = () => { windowFocused = true; sync(); };
    const visibility = () => { windowFocused = document.hasFocus() || (isNative && nativeActive); sync(); };
    const activity = (event: Event) => {
      nativeActive = (event as CustomEvent<{ isActive: boolean }>).detail.isActive;
      if (nativeActive) { windowFocused = true; sync(); } else stop();
    };
    const tick = window.setInterval(() => { if (!eligibility()) sync(); else { sync(); flush(); } }, 1000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', focus); window.addEventListener('blur', stop);
    window.addEventListener('pagehide', stop); window.addEventListener('pageshow', visibility);
    window.addEventListener('qidu:activity', activity); window.addEventListener('qidu:reader-exit', stop);
    window.addEventListener('hashchange', routeChanged);
    sync();
    return () => {
      flush(); clearInterval(tick); pauseRef.current = () => {};
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', focus); window.removeEventListener('blur', stop);
      window.removeEventListener('pagehide', stop); window.removeEventListener('pageshow', visibility);
      window.removeEventListener('qidu:activity', activity); window.removeEventListener('qidu:reader-exit', stop);
      window.removeEventListener('hashchange', routeChanged);
    };
  }, [bookId]);
  return { session, running, pauseReading };
}
