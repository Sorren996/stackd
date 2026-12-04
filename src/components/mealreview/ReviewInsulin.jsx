import { useState } from 'react';
import ReviewDisclosure from '@/components/mealreview/ReviewDisclosure';
import ReviewBasal from '@/components/mealreview/ReviewBasal';
import ReviewDoseBar from '@/components/mealreview/ReviewDoseBar';
import IobDecayChart from '@/components/insulin/IobDecayChart';
import { clock } from '@/components/mealreview/reviewDisplay';
import { formatRemainingValue } from '@/lib/remainingInsulin';
import { isBasalInsulinType } from '@/lib/insulinPharmacology';

export default function ReviewInsulin({ totalUnits, breakdown = [], visible, estimateAt, basal, doses = [], actions, openRow, setOpenRow }) {
  const [graph, setGraph] = useState(false);
  const byId = new Map(doses.map((dose) => [dose.id, dose]));
  const active = breakdown.filter((d) => d.iob > 0 && !isBasalInsulinType(d.type)).sort((a, b) => a.time - b.time);

  return (
    <>
      <section className="mr-section" style={{ borderTop: 'none', paddingTop: 2 }}>
        <header className="flex items-baseline justify-between">
          <span className="mr-label">Insulin on board</span>
          <span className="mr-note">Estimated</span>
        </header>
        {active.length ? (
          <p style={{ marginTop: 10 }}>
            <span className="mr-value">{formatRemainingValue(totalUnits)}</span>
            <span className="mr-unit">u on board</span>
          </p>
        ) : <p className="mr-text" style={{ marginTop: 10 }}>Nothing on board right now.</p>}
        <p className="mr-text" style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
          <span>{active.length} active {active.length === 1 ? 'dose' : 'doses'}</span>
          <span>as of {clock(estimateAt)}</span>
        </p>
      </section>

      {active.length > 0 && (
        <>
          <section className="mr-section">
            <h3 className="mr-label">Remaining by dose</h3>
            <p className="mr-legend" style={{ marginTop: 6 }}>
              <span><i className="mr-dot" style={{ background: 'var(--mr-marker)' }} />Estimated remaining</span>
              <span><i className="mr-dot" style={{ background: 'var(--mr-track)' }} />Logged amount</span>
            </p>
            {active.map((dose) => {
              const raw = byId.get(dose.id) || null;
              return (
                <ReviewDoseBar key={dose.id} dose={dose} visible={visible}
                  open={openRow === dose.id}
                  onOpenChange={(next) => setOpenRow(next ? dose.id : null)}
                  onTap={(rect) => raw && actions.dose.tap(raw, rect)}
                  onEdit={() => raw && actions.dose.edit(raw)}
                  onDelete={() => raw && actions.dose.remove(raw)} />
              );
            })}
            <p className="mr-note" style={{ marginTop: 8 }}>
              Each bar is scaled to its own logged amount. The fill shows the share estimated to remain, not the strength of its activity.
            </p>
          </section>

          <ReviewDisclosure heading={<strong className="mr-label">View activity</strong>} open={graph} onToggle={() => setGraph((g) => !g)}>
            <IobDecayChart bolusDoses={active} basalDoses={[]} now={estimateAt} />
            <p className="mr-note" style={{ paddingBottom: 10 }}>The curves share one scale, so a larger dose draws a taller curve.</p>
          </ReviewDisclosure>
        </>
      )}

      <ReviewBasal basal={basal} actions={actions} openRow={openRow} setOpenRow={setOpenRow} />
    </>
  );
}