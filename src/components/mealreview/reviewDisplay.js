import { generateCarbCurve, getCarbAbsorptionAt } from '@/lib/carbAbsorption';
import { generateActivityCurve, getDoseTimingInfo } from '@/lib/insulinPharmacology';
import { entrySpeedFactorFromResolution } from '@/lib/mealModelResolution';

export const clock = t => Number.isFinite(t) ? new Date(t).toLocaleTimeString([], {hour:'numeric',minute:'2-digit',hour12:true}) : '';
export const number = n => Number.isFinite(n) ? String(Number(n.toFixed(1))) : '—';
const minute = 60000;
// Resample existing modeled rates onto a common clock strictly for the drawing.
function rate(curve, t, field) {
  if (!curve.length || t < curve[0].time || t > curve.at(-1).time) return 0;
  const i = curve.findIndex(p => p.time >= t), b = curve[i], a = curve[i-1];
  return a ? a[field] + (b[field]-a[field])*(t-a.time)/(b.time-a.time) : b[field];
}
export function timingPicture(d, resolution, now) {
  const meal = d.meal.time, foods = (d.mealGroup?.carbEntries || [d.meal]).filter(f=>Number.isFinite(f.carbs) && f.carbs>0 && Number.isFinite(Date.parse(f.consumed_at)));
  const opts = { speedFactor:entrySpeedFactorFromResolution(resolution, foods[0]) ?? 1 };
  const samples = foods.map(f=>({...f,is_custom:false,absorption_profile:f.absorption_profile || 'medium'}));
  const carbs = samples.map(f=>generateCarbCurve(f,opts)).filter(c=>c.length);
  const doses = d.mealGroup?.doses || [], insulin = doses.map(v=>generateActivityCurve(v,3)).filter(c=>c.length);
  const all = [...carbs,...insulin], start=Math.min(meal,...all.map(c=>c[0].time)), end=Math.max(meal,...all.map(c=>c.at(-1).time));
  const curves = [carbs,insulin].map((set,k)=>{
    if (!set.length || !(end>start)) return null;
    const points=[];
    for(let t=start;t<=end;t+=minute) points.push({t,v:set.reduce((n,c)=>n+rate(c,t,k?'activityUnitsPerMinute':'absorptionRateGPerMin'),0)});
    const peak=points.reduce((a,b)=>a.v>=b.v?a:b);
    return peak.v>0 ? {points,peak,offset:Math.round((peak.t-meal)/minute)} : null;
  });
  const foodEnds=carbs.map(c=>c[0].time+c[0].windowMin*minute);
  const ownIds=new Set(doses.map(v=>v.id).filter(Boolean));
  const active=(d.bolusIOBBreakdown || []).filter(v=>ownIds.has(v.id));
  const ends=active.map(v=>v.time+getDoseTimingInfo({administered_at:new Date(v.time).toISOString(),insulin_type:v.type,units:v.units},now).totalDurationMin*minute);
  return {curves,start,end,absorbed:carbs.length ? samples.reduce((n,f)=>n+getCarbAbsorptionAt(f,now,opts).absorbedGrams,0):null,finish:Math.max(...foodEnds),active:active.reduce((n,v)=>n+v.iob,0),clear:Math.max(...ends)};
}