import {useState} from 'react';
import ReviewDisclosure from '@/components/mealreview/ReviewDisclosure';
import {clock,number} from '@/components/mealreview/reviewDisplay';
import {formatRemaining} from '@/lib/remainingInsulin';
import {isBasalInsulinType} from '@/lib/insulinPharmacology';
const endOf=d=>d.timingInfo?.totalDurationMin>0?d.time+d.timingInfo.totalDurationMin*60000:NaN;
function coverage(d,entries) {
  const meal=entries.find(e=>e.insight.details.mealGroup?.doses?.some(v=>v.id===d.id));
  const food=meal?.name || (d.mealUnits>0 || d.classification==='meal'?'Meal coverage':null);
  const correction=d.correctionUnits>0 || d.classification==='correction';
  if(food && correction)return `${food} and correction`;
  return food || (correction?'Correction':isBasalInsulinType(d.type)?'Background coverage':'Coverage not recorded');
}
export default function ReviewInsulin({totalUnits,breakdown=[],entries}) {
  const [open,setOpen]=useState([]),active=breakdown.filter(d=>d.iob>0).sort((a,b)=>a.time-b.time);
  const ends=active.map(endOf).sort((a,b)=>b-a),overlapEnd=ends.every(Number.isFinite)?ends[1]:null;
  return <section className="py-2"><div className="mb-4"><div className="mr-number" style={{fontSize:40}}>{Number.isFinite(totalUnits)?formatRemaining(totalUnits):'—'}</div><p className="text-xs" style={{color:'var(--mr-muted)'}}>Active insulin, estimated from your logs</p></div>
    {!active.length && <p className="mr-empty">No active doses in your logs.</p>}
    {active.map(d=>{const context=coverage(d,entries),end=endOf(d);return <ReviewDisclosure key={d.id} open={open.includes(d.id)} onToggle={()=>setOpen(prev=>prev.includes(d.id)?prev.filter(id=>id!==d.id):[...prev,d.id])} heading={<><span className="mr-title"><b>{d.type} · {number(d.units)}u</b><small>{clock(d.time)} · {context}</small></span><span className="mr-peak"><span className="mr-number">{formatRemaining(d.iob)}</span><small>Left</small></span></>}>
      <div className="mr-detail pt-3"><p>{Number.isFinite(end)?`Estimated to clear at ${clock(end)}.`:'Clearance time is not available.'}</p><p>{context==='Coverage not recorded'?'No coverage details were logged.':`Coverage: ${context}.`}</p></div></ReviewDisclosure>;})}
    <p className="mr-detail mt-3">{active.length<2?'No doses overlap right now.':overlapEnd?`These doses overlap until about ${clock(overlapEnd)}.`:'These doses overlap. The end time is not available.'}</p>
  </section>;
}