import { monotoneXPath } from '@/lib/monotonePath';
export default function ReviewTiming({picture:{curves,start,end}}) {
  const [carbs,insulin]=curves;
  if (!carbs && !insulin) return null;
  const x=t=>5+290*(t-start)/(end-start), diff=carbs && insulin ? insulin.offset-carbs.offset : null;
  return <div className="mr-timing"><svg viewBox="0 0 300 56" width="100%" height="56" preserveAspectRatio="none" role="img" aria-label="Estimated carb absorption and insulin activity after this meal">
    {curves.map((c,i)=>{if(!c)return null; const color=i?'var(--mr-ink)':'var(--mr-marker)', px=x(c.peak.t), ly=i?19:9;
      return <g key={i}><path d={monotoneXPath(c.points.map(p=>({x:x(p.t),y:53-28*p.v/c.peak.v})))} fill="none" stroke={color} strokeOpacity={i ? 0.55 : 1} strokeWidth="1.9" strokeLinecap="round" vectorEffect="non-scaling-stroke"/><line x1={px} x2={px} y1={ly+2} y2="53" stroke={color} strokeDasharray="2 3"/><text x={Math.max(36,Math.min(264,px))} y={ly} textAnchor="middle" fontSize="9" fill={color}>{i?'insulin':'carbs'} {c.offset} min</text></g>;})}
  </svg>{diff!=null && <p>{diff===0?'Carbs and insulin reach their highest activity together.':diff>0?`Carbs land first. The dose catches up ${diff} ${diff===1?'minute':'minutes'} later.`:`Insulin activity comes first. Carbs follow ${-diff} ${diff===-1?'minute':'minutes'} later.`}</p>}</div>;
}