import { useId } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
const spring = { type: 'spring', stiffness: 340, damping: 36 };
export default function ReviewDisclosure({ open, onToggle, heading, children }) {
  const id = useId(), reduced = useReducedMotion();
  const closed = reduced ? { opacity: 0 } : { height: 0, opacity: 0 };
  const expanded = reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 };
  return <div className="mr-disclosure"><button type="button" className="mr-row" id={`${id}-button`} aria-controls={id} aria-expanded={open} onClick={onToggle}>
    {heading}<motion.span aria-hidden="true" className="shrink-0" initial={false} animate={{ rotate: open ? 180 : 0 }} transition={reduced ? { duration: 0 } : spring}><ChevronDown size={15} /></motion.span>
  </button><div id={id} role="region" aria-labelledby={`${id}-button`} aria-hidden={!open}>
    <AnimatePresence initial={false}>{open && <motion.div key="details" initial={closed} animate={expanded} exit={closed} transition={reduced ? { duration: 0 } : spring} style={{ overflow: 'hidden' }}>{children}</motion.div>}</AnimatePresence>
  </div></div>;
}