import {useId} from 'react';
import {LayoutGroup,motion,useReducedMotion} from 'framer-motion';
const tabs=['Insulin on board','Meal review'];
export default function ReviewTabs({meal,insulin,selected,setSelected}) {
  const id=useId(),reduced=useReducedMotion();
  function keys(e,i){const next=({ArrowRight:1-i,ArrowLeft:1-i,Home:0,End:1})[e.key];if(next==null)return;e.preventDefault();setSelected(next);document.getElementById(`${id}-tab-${next}`)?.focus();}
  return <LayoutGroup id={id}><div role="tablist" aria-label="Review views" className="flex rounded-full p-1 my-2" style={{background:'rgba(63,56,48,.07)'}}>
    {tabs.map((label,i)=><button key={label} type="button" id={`${id}-tab-${i}`} role="tab" aria-selected={i===selected} aria-controls={`${id}-panel-${i}`} tabIndex={i===selected?0:-1} onKeyDown={e=>keys(e,i)} onClick={()=>setSelected(i)} className="relative flex-1 rounded-full px-2 py-2 text-xs font-semibold">
      {selected===i && <motion.span aria-hidden layoutId="review-active-pill" className="absolute inset-0 rounded-full" style={{background:'var(--mr-copper)',boxShadow:'0 1px 2px rgba(63,56,48,.10)'}} transition={reduced?{duration:0}:{type:'spring',stiffness:380,damping:32}}/>}<span className="relative" style={{color:selected===i?'var(--mr-card)':'var(--mr-ink)'}}>{label}</span></button>)}
  </div><div className="grid items-start">{[insulin,meal].map((panel,i)=><motion.div key={tabs[i]} role="tabpanel" id={`${id}-panel-${i}`} aria-labelledby={`${id}-tab-${i}`} aria-hidden={i!==selected} inert={i!==selected?'':undefined} className="col-start-1 row-start-1 min-w-0" initial={false} animate={{opacity:i===selected?1:0,height:i===selected?'auto':0}} transition={{opacity:{duration:reduced?0:.18},height:{duration:reduced?0:.18}}} style={{pointerEvents:i===selected?'auto':'none',overflow:i===selected?'visible':'hidden'}}>{panel}</motion.div>)}</div></LayoutGroup>;
}