import MealCollapsibleRow from "@/components/rightnow/MealCollapsibleRow";
import StillInPlaySection from "./StillInPlaySection";
import EstimatedInsulinRow from "./EstimatedInsulinRow";
import DoseAndPlanSection from "./DoseAndPlanSection";
import WhatYouAteSection from "./WhatYouAteSection";
import { MR, SERIF_ITALIC } from "./mealReviewTheme";

export default function DosePlanCard({ stillInPlay, summary, timeline, insulin, dose, footer, actions }) {
  return (
    <div className="px-5 pt-4">
      <div className="space-y-1 pb-3" style={{ fontSize: 14, lineHeight: 1.5, color: MR.ink }}>
        {summary.map((line) => <p key={line}>{line}</p>)}
      </div>
      <MealCollapsibleRow label={<span style={{ ...SERIF_ITALIC, fontSize: 13, color: MR.sec }}>Where this comes from</span>}>
        {timeline}
        <StillInPlaySection {...stillInPlay} />
        <EstimatedInsulinRow iob={insulin.iob}>{insulin.children}</EstimatedInsulinRow>
        {dose && (
          <MealCollapsibleRow
            label="Your dose and your plan"
            preview={<span className="tabular-nums" style={{ fontSize: 12.5, color: MR.sec }}>
              {dose.taken > 0 ? `${dose.taken.toFixed(1)}u logged` : "No dose logged"}
            </span>}
          >
            <DoseAndPlanSection {...dose} />
          </MealCollapsibleRow>
        )}
        <WhatYouAteSection {...footer} />
        {actions}
      </MealCollapsibleRow>
    </div>
  );
}