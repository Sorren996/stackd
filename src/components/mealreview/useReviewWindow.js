import {useEffect,useMemo,useRef,useState} from 'react';
import {markMealReviewOpened} from '@/lib/mealReviewState';
export default function useReviewWindow(meals,mealInsight,focusMealId,viewingMeals){
  const entries=useMemo(()=> (meals?.length?meals:mealInsight?[{insight:mealInsight}]:[]).map(({insight,name,mealTime,carbs},i)=>{
    const d=insight?.details || {}, time=mealTime ?? d.meal?.time;
    return {insight,id:String(d.mealGroup?.id || d.meal?.id || time || i),mealId:d.meal?.id,name:name || d.meal?.food_name || d.meal?.name || 'Meal',time,carbs:Math.round(carbs ?? d.mealGroup?.carbs ?? d.meal?.carbs ?? 0),peakOutcome:d.peakOutcome};
  }).filter(e=>e.insight?.details?.meal).sort((a,b)=>b.time-a.time),[meals,mealInsight]);
  const [open,setOpen]=useState([]), focused=useRef(null);
  const focus=entries.find(e=>focusMealId && (e.mealId===focusMealId || e.insight.details.mealGroup?.carbEntries?.some(c=>c.id===focusMealId)))?.id;
  useEffect(()=>{if(focus && focused.current!==focus){focused.current=focus;setOpen(prev=>prev.includes(focus)?prev:[...prev,focus]);}},[focus]);
  const openedKey=entries.filter(e=>entries.length===1 || open.includes(e.id)).map(e=>e.mealId).filter(Boolean).join('|');
  useEffect(()=>{if(viewingMeals && openedKey)for(const id of openedKey.split('|'))void markMealReviewOpened(id);},[openedKey,viewingMeals]);
  const times=entries.map(e=>e.time).filter(Number.isFinite), ends=entries.map(e=>e.insight.details.reviewWindowEnd).filter(Number.isFinite);
  return {entries,open,focus,toggle:id=>setOpen(prev=>prev.includes(id)?prev.filter(k=>k!==id):[...prev,id]),from:Math.min(...times),to:ends.length?Math.max(...ends):Date.now()};
}