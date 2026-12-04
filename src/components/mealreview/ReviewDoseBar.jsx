import {useReducedMotion} from 'framer-motion';
import {formatRemaining} from '@/lib/remainingInsulin';
import {clock,number} from '@/components/mealreview/reviewDisplay';
export default function ReviewDoseBar({dose,visible}) {
 const reduced=useReducedMotion(), pct=Math.min(100,Math.max(0,Math.round(100*dose.iob/dose.units))),m=Math.ceil(dose.timingInfo.remainingMin);
 const duration=m>=60?`${Math.floor(m/60)}h${m%60?' '+m%60+'m':''}`:`${m}m`;
 return <div className="py-3 border-b" style={{borderColor:'var(--mr-line)'}}><div className="flex justify-between gap-2 text-xs"><span><strong>{dose.type} {number(dose.units)}u</strong> logged, {clock(dose.time)}</span><strong className="text-right">{formatRemaining(dose.iob)} remaining</strong></div>
 <div className="my-2 flex items-center gap-2"><div className="h-2 grow overflow-hidden rounded-full" style={{background:'var(--mr-line)'}}><div style={{width:`${pct}%`,height:'100%',background:'var(--mr-copper)',transformOrigin:'left',animation:visible&&!reduced?'review-fill-in .4s ease-out both':'none'}}/></div><small>{pct}%</small></div><p className="text-xs text-ink-muted">{dose.statusLabel} · clears in {duration}</p></div>;
}