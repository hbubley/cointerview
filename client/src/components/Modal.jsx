import { useEffect } from 'react';

export default function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-20 flex items-start justify-center overflow-auto bg-black/55 px-4 py-[6vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`w-full rounded-xl border border-line bg-panel ${wide ? 'max-w-[720px]' : 'max-w-[480px]'}`} role="dialog" aria-label={title}>
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h3 className="text-base">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
