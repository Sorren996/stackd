import { useMemo } from 'react';
import { useMealModelResolution } from '@/hooks/useMealModelResolution';
import { formatRemaining } from '@/lib/remainingInsulin';
import ReviewTiming from '@/components/mealreview/ReviewTiming';
import {clock,number,timingPicture} from '@/components/mealreview/reviewDisplay';
export default function ReviewDetail({entry,now}) {
  const d=entry.insight.details, {resolution}=useMealModelResolution(true);
  const picture=useMemo(()=>timingPicture(d,resolution,now),[d,resolution,now]);
  const doses=d.mealGroup?.doses || [], taken=d.loggedTotalUnits, diff=d.coverageGapUnits;
  return <div className="mr-detail"><div className="mr-columns"><div><h4>Dose</h4>
    {taken>0 ? <><div className="mr-number">{number(taken)}u</div><p>{[...doses].sort((a,b)=>Date.parse(a.administered_at)-Date.parse(b.administered_at)).map(v=>`${number(Number(v.units))}u at ${clock(Date.parse(v.administered_at || v.created_date))}`).join(', ')}</p>
    {Number.isFinite(d.grossDoseEstimate) && Number.isFinite(diff) && <p>Your plan's math {number(d.grossDoseEstimate)}u, <strong>{Number(diff.toFixed(1))===0?'the same amount':`${number(Math.abs(diff))}u ${diff>0?'more':'less'}`}</strong></p>}</> : <p>No insulin logged for this meal.</p>}</div>
    <div><h4>Absorption</h4><div className="mr-number">{picture.absorbed==null?'—':`${number(picture.absorbed)} g`}</div>
    {Number.isFinite(picture.finish) ? <p>{picture.finish<=now?'Estimated finish':'Expected to finish'} at {clock(picture.finish)}.</p>:<p>Absorption details are not available yet.</p>}
    {picture.curves[0] && <p>{number(picture.curves[0].peak.v*60)} g/hour through the peak.</p>}</div></div>
    <ReviewTiming picture={picture}/>{taken>0 && <p className="mr-still">Still in play · {formatRemaining(picture.active)}{Number.isFinite(picture.clear)?`, the last clearing at ${clock(picture.clear)}`:''}.</p>}</div>;
}