import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import MealWindowChart from '@/components/mealreview/MealWindowChart';
import WindowBalanceRow from '@/components/mealreview/WindowBalanceRow';
import { buildWindowBalance, plotX } from '@/lib/mealWindowBalance';

// "7:11" — a key is read at a glance, so the meridiem is left off.
const keyTime = (time) => Number.isFinite(time)
  ? new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
  : '';

function balanceSentence(balance) {
  const carbs = balance.carbsRemainingPct, insulin = balance.insulinRemainingPct;
  const at = `At ${keyTime(balance.end)}`;
  if (carbs != null && insulin != null) return `${at}, carbs have ${carbs}% left to absorb and insulin ${insulin}% left to act.`;
  if (carbs != null) return `${at}, carbs have ${carbs}% left to absorb.`;
  if (insulin != null) return `${at}, insulin has ${insulin}% left to act.`;
  return null;
}

// The glucose plot and the carbs/insulin band are one figure: one time domain,
// one playhead, one key, one sentence.
export default function MealWindowFigure({ entries = [], doses = [], from, to, now, ...chartProps }) {
  const host = useRef(null), keyRow = useRef(null);
  const [width, setWidth] = useState(320), [compactKey, setCompactKey] = useState(false);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => { if (el.clientWidth) setWidth(el.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A narrower window gets a fresh chance to show names before falling back.
  useLayoutEffect(() => { setCompactKey(false); }, [width]);
  useLayoutEffect(() => {
    const el = keyRow.current;
    if (!el || compactKey) return;
    if (el.scrollWidth > el.clientWidth + 1) setCompactKey(true);
  });

  const balance = useMemo(
    () => buildWindowBalance({ entries, doses, from, to, now }),
    [entries, doses, from, to, now],
  );
  const sentence = balance ? balanceSentence(balance) : null;

  return <div className="mr-window" ref={host}>
    <div className="mr-plot-pair">
      <MealWindowChart from={from} to={to} now={now} {...chartProps} />
      {balance && <WindowBalanceRow balance={balance} width={width} />}
      {balance && <span className="mr-playhead" aria-hidden="true" style={{ left: `${plotX(balance.end, width, from, to)}px` }} />}
    </div>

    {balance && <>
      <div className="mr-axis" aria-hidden="true">
        <span style={{ left: '6%' }}>{keyTime(from)}</span>
        <span style={{ left: '50%', transform: 'translateX(-50%)' }}>{keyTime(from + (to - from) / 2)}</span>
        <span style={{ left: '94%', transform: 'translateX(-100%)' }}>{keyTime(to)}</span>
      </div>
      <div className="mr-key" ref={keyRow}>
        {balance.keyEntries.map((entry) => <span className="mr-key-item" key={entry.key}>
          <i className="mr-key-dot" style={{ background: entry.color }} />
          <span className="mr-key-time">{keyTime(entry.t)}</span>
          {!compactKey && <><span className="mr-key-sep">·</span><span className="mr-key-name">{entry.name}</span></>}
        </span>)}
      </div>
      {sentence && <p className="mr-balance-line">{sentence}</p>}
    </>}
  </div>;
}