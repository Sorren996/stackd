import {useState} from 'react';
import ReviewDisclosure from '@/components/mealreview/ReviewDisclosure';
import ReviewBasal from '@/components/mealreview/ReviewBasal';
import ReviewDoseBar from '@/components/mealreview/ReviewDoseBar';
import IobDecayChart from '@/components/insulin/IobDecayChart';
import {clock} from '@/components/mealreview/reviewDisplay';
import {formatRemainingValue} from '@/lib/remainingInsulin';
import {isBasalInsulinType} from '@/lib/insulinPharmacology';
export default function ReviewInsulin({totalUnits,breakdown=[],visible,estimateAt,basal}) {
 const [graph,setGraph]=useState(false),active=breakdown.filter(d=>d.iob>0&&!isBasalInsulinType(d.type)).sort((a,b)=>a.time-b.time);
 return <><section className="mr-meal"><header className="text-xs"><strong className="uppercase tracking-[.15em]">Insulin on board</strong> <span className="text-ink-muted">Estimated</span></header>
 <p className="my-2"><span className="font-display text-4xl">{active.length?formatRemainingValue(totalUnits):'Nothing on board'}</span>{active.length>0 && <span className="ml-2 text-ink-muted">u on board</span>}</p><div className="flex justify-between text-xs text-ink-muted"><span>{active.length} active {active.length===1?'dose':'doses'}</span><span>as of {clock(estimateAt)}</span></div>
 {active.length>0 && <><h3 className="mt-5 mb-2 text-[10px] font-bold uppercase tracking-[.15em]">Remaining by dose</h3><p className="flex flex-wrap gap-x-3 text-xs text-ink-muted">{['Estimated remaining','Logged amount'].map((label,i)=><span key={label}><i className="mr-1 inline-block size-2 rounded-full" style={{background:i?'var(--mr-line)':'var(--mr-copper)'}}/>{label}</span>)}</p>
 {active.map(d=><ReviewDoseBar key={d.id} dose={d} visible={visible}/>)}<p className="my-3 text-xs text-ink-muted">Each bar is scaled to its own logged amount. The fill shows the share estimated to remain, not the strength of its activity.</p>
 <ReviewDisclosure heading={<strong className="mr-auto text-sm">View activity</strong>} open={graph} onToggle={()=>setGraph(g=>!g)}><IobDecayChart bolusDoses={active} basalDoses={[]} now={estimateAt}/><p className="text-xs text-ink-muted">The curves share one scale, so a larger dose draws a taller curve.</p></ReviewDisclosure></>}</section><ReviewBasal basal={basal}/></>;
}