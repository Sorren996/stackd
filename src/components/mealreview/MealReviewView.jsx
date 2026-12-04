import {useState} from 'react';
import {X,ChevronDown} from 'lucide-react';
import MealWindowChart from '@/components/mealreview/MealWindowChart';
import ReviewMeal from '@/components/mealreview/ReviewMeal';
import ReviewTabs from '@/components/mealreview/ReviewTabs';
import ReviewInsulin from '@/components/mealreview/ReviewInsulin';
import ReviewFooter from '@/components/mealreview/ReviewFooter';
import useReviewWindow from '@/components/mealreview/useReviewWindow';
import {clock} from '@/components/mealreview/reviewDisplay';
import '@/components/mealreview/compactReview.css';
export default function MealReviewView({meals,mealInsight,glucoseReadings,focusMealId,totalUnits,breakdown}) {
  const {entries,open,toggle,from,to}=useReviewWindow(meals,mealInsight,focusMealId);
  const [visible,setVisible]=useState(true), now=Date.now(),readings=glucoseReadings || [];
  const d=entries[0]?.insight.details, empty=mealInsight?.details;
  return <section className="mr-sheet" aria-label="Meal review"><header className="mr-header"><h2>Meal review</h2><time>{entries.length>0 && `${clock(from)} to ${clock(to)}`}</time>
    <button type="button" className="mr-close" onClick={()=>setVisible(v=>!v)} aria-expanded={visible} aria-label={visible?'Close meal review':'Open meal review'}>{visible?<X size={16}/>:<ChevronDown size={16}/>}</button></header>
    {visible && <><ReviewTabs insulin={<ReviewInsulin totalUnits={totalUnits} breakdown={breakdown} entries={entries}/>} meal={entries.length ? <><MealWindowChart glucoseReadings={readings} from={from} to={to} now={now} targetLow={d.targetLow} targetHigh={d.targetHigh} markers={entries} startValue={entries.at(-1).insight.details.glucoseValue}/>
      {entries.map(entry=><ReviewMeal key={entry.id} entry={entry} open={open.includes(entry.id)} onToggle={()=>toggle(entry.id)} readings={readings} now={now}/>)}</>:
      <div className="mr-empty">{empty?.noActiveMeal?'No meal to review yet.':mealInsight && !empty?.meal?<><b>{mealInsight.value}</b><p>Add your insulin-to-carb ratio and sensitivity in Settings to see meal balance.</p></>:<><b>Meal review is gathering</b><p>Once your most recent nourishment and support are in, the review opens here.</p></>}</div>}/>{entries.length>0 && <ReviewFooter entries={entries}/>}</>}
  </section>;
}