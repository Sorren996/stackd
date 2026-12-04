import { useRef, useState } from 'react';
import InfoPopover from '@/components/graph/InfoPopover';

// Press and hold for half a second on any row to reach Edit and Delete without
// swiping. The same menu opens on a right-click or a keyboard context-menu key.
export default function LongPressMenu({ label, onEdit, onDelete, children }) {
  const [rect, setRect] = useState(null), host = useRef(null), timer = useRef(0), origin = useRef(null), fired = useRef(false);
  const openMenu = () => host.current && setRect(host.current.getBoundingClientRect());
  const clear = () => { clearTimeout(timer.current); origin.current = null; };

  const start = (e) => {
    if (e.button != null && e.button !== 0) return;
    fired.current = false;
    origin.current = { x: e.clientX, y: e.clientY };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { origin.current = null; fired.current = true; openMenu(); }, 500);
  };
  const move = (e) => {
    if (!origin.current) return;
    if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 8) clear();
  };

  return (
    <div ref={host} onPointerDown={start} onPointerMove={move} onPointerUp={clear} onPointerCancel={clear}
      onPointerLeave={clear} onContextMenu={(e) => { e.preventDefault(); openMenu(); }}
      onClickCapture={(e) => { if (fired.current) { e.stopPropagation(); e.preventDefault(); fired.current = false; } }}>
      {children}
      {rect && (
        <InfoPopover anchorRect={rect} onClose={() => setRect(null)} editorial>
          <p className="mr-label" style={{ paddingBottom: 6, borderBottom: '1px solid #EADCCF' }}>{label}</p>
          <div className="flex flex-col" style={{ marginTop: 6 }}>
            <button type="button" onClick={() => { setRect(null); onEdit?.(); }}
              style={{ textAlign: 'left', padding: '9px 0', fontSize: 11, fontWeight: 600, color: '#3F3830' }}>Edit</button>
            <button type="button" onClick={() => { setRect(null); onDelete?.(); }}
              style={{ textAlign: 'left', padding: '9px 0', fontSize: 11, fontWeight: 600, color: '#B4402F' }}>Delete</button>
          </div>
        </InfoPopover>
      )}
    </div>
  );
}