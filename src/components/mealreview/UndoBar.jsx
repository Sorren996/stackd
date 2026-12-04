import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BAR_HEIGHT } from '@/components/nav/navGeometry';

// A quiet bar above the dock: the removed log can come back for six seconds.
export default function UndoBar({ message, onUndo, onDismiss }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => onDismiss?.(), 6000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;

  return createPortal(
    <div role="status" aria-live="polite" className="fixed inset-x-0 z-[70]"
      style={{ bottom: `calc(env(safe-area-inset-bottom) + ${BAR_HEIGHT + 18}px)`, maxWidth: '28rem', margin: '0 auto', padding: '0 16px' }}>
      <div className="flex items-center justify-between gap-3"
        style={{ background: '#3F3830', color: '#FDF9F2', borderRadius: 14, padding: '11px 14px', fontSize: 11 }}>
        <span>{message}</span>
        <button type="button" onClick={() => onUndo?.()}
          style={{ fontSize: 11, fontWeight: 600, color: '#FDF9F2', textDecoration: 'underline' }}>Undo</button>
      </div>
    </div>,
    document.body
  );
}