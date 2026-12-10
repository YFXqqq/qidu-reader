import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, X } from 'lucide-react';
import { addBackHandler } from './platform';

export function Logo({ small = false }: { small?: boolean }) {
  return <div className={`brand ${small ? 'small' : ''}`}><span className="brand-mark"><BookOpen size={small ? 22 : 25} strokeWidth={1.5} /><i /></span><div><strong>栖读<span className="brand-dot">.</span></strong>{!small && <span className="brand-caption">给故事一点时间</span>}</div></div>;
}
export function Modal({ title, subtitle, onClose, children, className = '' }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; className?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    const removeBackHandler = addBackHandler(() => { close.current(); return true; });
    document.body.style.overflow = 'hidden';
    container.current?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close.current(); }
      if (event.key === 'Tab') {
        const targets = Array.from(container.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]') ?? []).filter(target => target.offsetParent !== null);
        if (!targets.length) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === targets[0] || document.activeElement === container.current)) { event.preventDefault(); targets.at(-1)?.focus(); }
        else if (!event.shiftKey && (document.activeElement === targets.at(-1) || document.activeElement === container.current)) { event.preventDefault(); targets[0]?.focus(); }
      }
    };
    document.addEventListener('keydown', handle, true);
    return () => { removeBackHandler(); document.removeEventListener('keydown', handle, true); document.body.style.overflow = oldOverflow; previous?.focus(); };
  }, []);
  return createPortal(<div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={container} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <header className="modal-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" aria-label="关闭弹窗" onClick={onClose}><X size={21} /></button></header>
      {children}
    </div>
  </div>, document.body);
}
