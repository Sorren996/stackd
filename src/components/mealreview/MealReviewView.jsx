import {useLayoutEffect,useRef,useState} from 'react';
import {X,ChevronDown} from 'lucide-react';
import MealWindowChart from '@/components/mealreview/MealWindowChart';
import ReviewMeal from '@/components/mealreview/ReviewMeal';
import ReviewTabs from '@/components/mealreview/ReviewTabs';
import ReviewInsulin from '@/components/mealreview/ReviewInsulin';
import ReviewFooter from '@/components/mealreview/ReviewFooter';
import useReviewWindow from '@/components/mealreview/useReviewWindow';
import {clock} from '@/components/mealreview/reviewDisplay';
import '@/components/mealreview/compactReview.css';
export default function MealReviewView({meals,mealInsight,glucoseReadings,focusMealId,totalUnits,breakdown,estimateAt,basal}) {
  const [selected,setSelected]=useState(focusMealId?1:0);
  const {entries,open,focus,toggle,from,to}=useReviewWindow(meals,mealInsight,focusMealId,selected===1);
  const [visible,setVisible]=useState(true), now=Date.now(),readings=glucoseReadings || [];
  const sheet=useRef(null),scrolled=useRef(false);
  useLayoutEffect(()=>{if(selected===1 && focus && open.includes(focus) && !scrolled.current){sheet.current?.scrollIntoView({block:'start',behavior:'instant'});scrolled.current=true;}},[selected,focus,open]);
  const d=entries[0]?.insight.details, empty=mealInsight?.details;
  return <section ref={sheet} className="mr-sheet" aria-label="Right now"><header className="mr-header"><div className="mr-auto"><small className="uppercase tracking-[.15em]">At a glance</small><h2 style={{fontFamily:'var(--font-display)',fontSize:24,textTransform:'none',letterSpacing:0}}>Right now</h2></div>
    <button type="button" className="mr-close" onClick={()=>{setSelected(0);setVisible(v=>!v);}} aria-expanded={visible} aria-label={visible?'Close Right now':'Open Right now'}>{visible?<X size={16}/>:<ChevronDown size={16}/>}</button></header>
    {visible && <><ReviewTabs selected={selected} setSelected={setSelected} insulin={<ReviewInsulin visible={selected===0} totalUnits={totalUnits} breakdown={breakdown} estimateAt={estimateAt} basal={basal}/>} meal={entries.length ? <><p className="my-2 text-xs text-ink-muted">Review window: {clock(from)} to {clock(to)}</p><MealWindowChart glucoseReadings={readings} from={from} to={to} now={now} targetLow={d.targetLow} targetHigh={d.targetHigh} markers={entries} startValue={entries.at(-1).insight.details.glucoseValue}/>
      {entries.map(entry=><ReviewMeal key={entry.id} entry={entry} open={open.includes(entry.id)} onToggle={()=>toggle(entry.id)} readings={readings} now={now}/>)}<ReviewFooter entries={entries}/></>:
      <div className="mr-empty">{empty?.noActiveMeal?'No meal to review yet.':mealInsight && !empty?.meal?<><b>{mealInsight.value}</b><p>Add your insulin-to-carb ratio and sensitivity in Settings to see meal balance.</p></>:<><b>Meal review is gathering</b><p>Once your most recent nourishment and support are in, the review opens here.</p></>}</div>}/></>}
  </section>;
}