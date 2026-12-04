import { useEffect, useMemo, useState } from "react";
import MealReviewCard from "./MealReviewCard";
import MealReviewHero from "./MealReviewHero";
import TimelineCard from "./TimelineCard";
import MealAccordionRow from "./MealAccordionRow";
import MealReviewAtAGlance from "@/components/rightnow/MealReviewAtAGlance";
import { MR } from "./mealReviewTheme";
import { analyzeGlucoseResponse } from "@/lib/mealGlucoseResponse";
import { formatGlucoseReading } from "@/lib/glucoseUnits";
import MealCollapsibleRow from "@/components/rightnow/MealCollapsibleRow";
import { markMealReviewOpened } from "@/lib/mealReviewState";

/**
 * Meal Review — one card, one story.
 *
 * A single shared measured timeline for the window being reviewed, the window's
 * own figures beneath it, then every represented meal as a row that opens its
 * own details inline. Nothing that belongs to one meal is printed for another:
 * the chart and its figures are the window's, and the estimates live inside the
 * meal they came from.
 *
 * Works identically for one meal and for several overlapping ones.
 */



// Minutes as words, so a timing reads as a sentence rather than a code:
// "1 hr 11 min", "35 min".
function formatSpanWords(min) {
  if (!Number.isFinite(min) || min < 0) return null;
  const total = Math.round(min);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const r = total % 60;
  return r ? `${h} hr ${r} min` : `${h} hr`;
}

function formatClock(time) {
  if (!Number.isFinite(time)) return null;
  return new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
}

function elapsedHeadline(time, now) {
  if (!Number.isFinite(time) || time > now) return null;
  const minutes = Math.round((now - time) / 60000);
  const wholeHours = { 60: "One hour in.", 120: "Two hours in.", 180: "Three hours in.", 240: "Four hours in." };
  return wholeHours[minutes] ?? `${formatSpanWords(minutes)} in.`;
}

export default function MealReviewView({ meals = null, mealInsight = null, glucoseReadings, focusMealId = null }) {
  const now = Date.now();

  // One normalised list for both cases: several overlapping meals, or the
  // single meal the review has always shown. Newest first, and every id is
  // stable across readings so an open row stays open while glucose polls.
  const entries = useMemo(() => {
    const list = Array.isArray(meals) && meals.length
      ? meals
      : mealInsight
        ? [{ insight: mealInsight }]
        : [];

    return list
      .map((meal, index) => {
        const d = meal?.insight?.details || {};
        const time = meal?.mealTime ?? d.meal?.time ?? null;
        return {
          id: String(d.mealGroup?.id || d.meal?.id || time || `meal-${index}`),
          insight: meal?.insight,
          name: meal?.name || d.meal?.food_name || d.meal?.name || "Meal",
          time: Number.isFinite(time) ? time : null,
          carbs: Math.round(meal?.carbs ?? d.mealGroup?.carbs ?? d.meal?.carbs ?? 0),
          reviewWindowEnd: Number.isFinite(d.reviewWindowEnd) ? d.reviewWindowEnd : null,
          startGlucose: Number.isFinite(d.glucoseValue) ? d.glucoseValue : null,
          peakOutcome: Number.isFinite(d.peakOutcome) ? d.peakOutcome : null,
          latestGlucose: Number.isFinite(d.latestGlucoseValue)
            ? d.latestGlucoseValue
            : Number.isFinite(d.windowEndGlucoseValue)
              ? d.windowEndGlucoseValue
              : null,
          targetLow: d.targetLow || 70,
          targetHigh: d.targetHigh || 180,
          hasMeal: Boolean(d.meal),
          // The log entry a reminder points at, so its link can open this row.
          mealId: String(d.meal?.id || ""),
        };
      })
      .sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  }, [meals, mealInsight]);

  const idsKey = entries.map((entry) => entry.id).join("|");
  const [openIds, setOpenIds] = useState([]);

  // Meals start closed. Refreshes preserve only the user's explicit choices;
  // newly arriving meals never open automatically.
  useEffect(() => {
    const ids = idsKey ? idsKey.split("|") : [];
    setOpenIds((prev) => prev.filter((id) => ids.includes(id)));
  }, [idsKey]);

  // Arriving from that meal's own reminder: its row is already open.
  useEffect(() => {
    if (!focusMealId) return;
    const match = entries.find((entry) => entry.mealId && entry.mealId === String(focusMealId));
    if (!match) return;
    setOpenIds((prev) => (prev.includes(match.id) ? prev : [...prev, match.id]));
  }, [focusMealId, entries]);

  const toggleMeal = (id) =>
    setOpenIds((prev) => (prev.includes(id) ? prev.filter((openId) => openId !== id) : [...prev, id]));

  const times = entries.map((entry) => entry.time).filter(Number.isFinite);
  const ends = entries.map((entry) => entry.reviewWindowEnd).filter(Number.isFinite);
  const windowFrom = times.length ? Math.min(...times) : null;
  const windowTo = ends.length ? Math.max(...ends) : now;

  const startValues = entries.filter((entry) => entry.time === windowFrom && Number.isFinite(entry.startGlucose));
  const windowStartValue = startValues.length ? startValues[0].startGlucose : null;

  const primary = entries[0] || null;
  const targetLow = primary?.targetLow ?? 70;
  const targetHigh = primary?.targetHigh ?? 180;
  const singleMeal = entries.length === 1;

  // Opening a meal's review is recorded once on the meal itself, so the reminder
  // worker can tell an opened review from an untouched one. A single meal's
  // review is open as soon as this view is; otherwise a row is open once its
  // accordion is — which is also how the reminder's own link arrives.
  const openedMealIds = useMemo(() => {
    const ids = new Set();
    if (singleMeal && primary?.mealId) ids.add(primary.mealId);
    entries.forEach((entry) => {
      if (entry.mealId && openIds.includes(entry.id)) ids.add(entry.mealId);
    });
    return [...ids];
  }, [entries, openIds, singleMeal, primary?.mealId]);
  const openedKey = openedMealIds.join("|");
  useEffect(() => {
    if (!openedKey) return;
    for (const id of openedKey.split("|")) markMealReviewOpened(id).catch(() => {});
  }, [openedKey]);

  const analysis = useMemo(() => {
    if (!Number.isFinite(windowFrom)) return {};
    return analyzeGlucoseResponse(glucoseReadings, windowFrom, targetLow, targetHigh, now, windowStartValue);
  }, [glucoseReadings, windowFrom, targetLow, targetHigh, windowStartValue]);

  const readings = Array.isArray(glucoseReadings) ? glucoseReadings : [];
  const hasPostMealReading =
    Number.isFinite(windowFrom) && readings.some((reading) => new Date(reading?.recorded_at).getTime() > windowFrom);

  if (!entries.length || !primary?.hasMeal) {
    return (
      <MealReviewCard>
        <div className="space-y-1 px-6 py-5">
          <p style={{ fontSize: 14, fontWeight: 600, color: MR.ink }}>Meal review is gathering</p>
          <p style={{ fontSize: 12, lineHeight: 1.6, color: MR.sec }}>
            Once your most recent nourishment and support are in, the review opens here.
          </p>
        </div>
      </MealReviewCard>
    );
  }

  // The window's own figures, labelled as the window's. A single meal's peak
  // timing is valid for that meal; with several meals it is not attributed.
  const stats = [];
  if (hasPostMealReading && Number.isFinite(analysis.timeInRangePct)) {
    stats.push({ label: "In target range", value: `${Math.round(analysis.timeInRangePct)}% of this window` });
  }
  if (hasPostMealReading && Number.isFinite(analysis.backInRangeMin)) {
    stats.push({ label: "Back in range", value: `${formatSpanWords(analysis.backInRangeMin)} after eating` });
  }
  if (singleMeal && Number.isFinite(primary.peakOutcome) && Number.isFinite(analysis.timeToPeakMin)) {
    stats.push({
      label: "Peak",
      value: `${formatGlucoseReading(primary.peakOutcome, readings.find(r => Number(r.value) === primary.peakOutcome && Date.parse(r.recorded_at) >= windowFrom && Math.abs(Date.parse(r.recorded_at) - windowFrom - analysis.timeToPeakMin * 60000) <= 30000)?.value_qualifier)} · ${formatSpanWords(analysis.timeToPeakMin)} after this meal`,
    });
  }

  const note = singleMeal
    ? null
    : `${entries.length} meals share this timeline. These figures describe the window as a whole, not one meal.`;

  const chartProps = {
    glucoseReadings,
    from: windowFrom,
    to: windowTo,
    now,
    targetLow,
    targetHigh,
    markers: singleMeal ? [] : entries.map((entry) => ({ time: entry.time, name: entry.name })),
    startValue: singleMeal ? primary.startGlucose : windowStartValue,
    peakValue: singleMeal ? primary.peakOutcome : null,
    timeToPeakMin: singleMeal ? analysis.timeToPeakMin : null,
    allowHighest: !singleMeal,
    peakMode: singleMeal ? "peak" : "highest",
  };

  const headline = elapsedHeadline(singleMeal ? primary.time : windowFrom, now);
  const timeline = <TimelineCard title="Your glucose" stats={stats} note={note} chartProps={chartProps} />;

  return (
    <div className="space-y-4 pb-2">
      {headline && <MealReviewHero headline={headline} />}
      <MealReviewCard>
        {singleMeal ? (
          <MealReviewAtAGlance key={primary.id} mealInsight={primary.insight} glucoseReadings={glucoseReadings} timeline={timeline} />
        ) : (
          <>
            {entries.map((entry, index) => (
              <MealAccordionRow
                key={entry.id}
                first={index === 0}
                name={entry.name}
                time={formatClock(entry.time)}
                carbs={entry.carbs}
                open={openIds.includes(entry.id)}
                onToggle={() => toggleMeal(entry.id)}
              >
                <MealReviewAtAGlance mealInsight={entry.insight} glucoseReadings={glucoseReadings} />
              </MealAccordionRow>
            ))}
            <div className="px-5">
              <MealCollapsibleRow label="Where this comes from">{timeline}</MealCollapsibleRow>
            </div>
          </>
        )}
      </MealReviewCard>
    </div>
  );
}