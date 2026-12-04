import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue } from 'framer-motion';
import { Pencil, Trash2 } from 'lucide-react';

// Two 52px actions sit behind every row. A drag follows the finger with a small
// elastic, snaps open past half their width, and commits the delete past 55% of
// the row. Taps still reach the row: a click that follows a drag is swallowed.
const ACTIONS = 104;
const SPRING = { type: 'spring', stiffness: 380, damping: 30 };

export default function SwipeRow({ open, onOpenChange, onEdit, onDelete, children }) {
  const x = useMotionValue(0), host = useRef(null), committing = useRef(false), moved = useRef(false);
  const [width, setWidth] = useState(280);

  useLayoutEffect(() => {
    const el = host.current;
    const measure = () => { if (el?.clientWidth) setWidth(el.clientWidth); };
    measure();
    const ro = new ResizeObserver(measure);
    if (el) ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => { if (!committing.current) animate(x, open ? -ACTIONS : 0, SPRING); }, [open, x]);

  // Only one row is open at a time: a press anywhere outside this one closes it.
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!host.current?.contains(e.target)) onOpenChange?.(false); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, onOpenChange]);

  function commit() {
    if (committing.current) return;
    committing.current = true;
    animate(x, -width, SPRING);
    Promise.resolve(onDelete?.()).finally(() => {
      committing.current = false;
      onOpenChange?.(false);
    });
  }

  function settle(offset) {
    if (offset > width * 0.55) return commit();
    onOpenChange?.(offset > ACTIONS / 2);
  }

  return (
    <div ref={host} className="mr-swipe">
      <div className="mr-swipe-actions" aria-hidden={!open}>
        <button type="button" className="mr-action" style={{ background: 'var(--mr-ink)' }}
          tabIndex={open ? 0 : -1} aria-label="Edit" onClick={() => onEdit?.()}>
          <Pencil size={15} /><span>Edit</span>
        </button>
        <button type="button" className="mr-action" style={{ background: 'var(--mr-danger)' }}
          tabIndex={open ? 0 : -1} aria-label="Delete" onClick={() => onDelete?.()}>
          <Trash2 size={15} /><span>Delete</span>
        </button>
      </div>
      <motion.div className="mr-swipe-inner" style={{ x }} drag="x" dragDirectionLock dragMomentum={false}
        dragElastic={0.12} dragConstraints={{ left: -width, right: 0 }}
        onDrag={(_, info) => { if (Math.abs(info.offset.x) > 6) moved.current = true; }}
        onDragEnd={(_, info) => { settle(Math.max(0, -info.offset.x)); setTimeout(() => { moved.current = false; }, 80); }}
        onClickCapture={(e) => {
          if (moved.current) { e.stopPropagation(); e.preventDefault(); return; }
          if (open) { e.stopPropagation(); e.preventDefault(); onOpenChange?.(false); }
        }}>
        {children}
      </motion.div>
    </div>
  );
}