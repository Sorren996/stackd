import CardErrorBoundary from '@/components/CardErrorBoundary';
import MealReviewView from '@/components/mealreview/MealReviewView';
export default function RightNowView({freshnessPending,currentStatusUnavailable,mealInsight,activeMeals,glucoseReadings,totalUnits,breakdown,basalRegimenStatus,focusMealId,estimateAt,doses,onEditLog}) {
  return <div className="resume-sensitive relative" aria-busy={freshnessPending}>
    <p className="resume-placeholder absolute inset-x-0 top-4 rounded-xl bg-paper p-4 text-sm text-ink" role="status">Updating your saved view</p>
    {currentStatusUnavailable && !freshnessPending && <p className="mb-2 text-xs text-field-ink">Based on last saved logs, not a confirmed current glucose picture.</p>}
    <div className="resume-values" aria-hidden={freshnessPending || undefined}><CardErrorBoundary><MealReviewView basal={basalRegimenStatus} estimateAt={estimateAt} doses={doses} onEditLog={onEditLog} totalUnits={totalUnits} breakdown={breakdown} meals={activeMeals?.length?activeMeals:null} mealInsight={mealInsight} glucoseReadings={glucoseReadings} focusMealId={focusMealId}/></CardErrorBoundary></div>
  </div>;
}