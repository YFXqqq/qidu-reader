import { createRoot } from 'react-dom/client';
import App from './App';
import { initializePlatform, isNative } from './platform';
import './style.css';
import './reader.css';
import './narration.css';

void initializePlatform().catch(() => { /* Browser lifecycle events remain available as a fallback. */ });
createRoot(document.getElementById('root')!).render(<App />);
if (!isNative && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* Local reading still works without install support. */ });
  });
}
