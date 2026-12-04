import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from "react";
import {
  Info,
  X } from
"lucide-react";
import { useLocation } from 'react-router-dom';
import TrendMark from "@/components/glucose/TrendMark";
import { useQueryClient } from "@tanstack/react-query";
import { mealReviewState, migrateLegacyResolvedMeals } from "@/lib/mealReviewState";
import { formatMonitoringEndTime } from "@/lib/mealMonitoring";
import { useMonitoringStatus } from "@/hooks/useMonitoringStatus";
import {
  generateActivityCurve,
  getDoseIOB,
  getDoseStatus,
  getDoseTimingInfo,
  getInsulinCategory,
  getInsulinProfile,
  getTotalBolusIOB,
  getTotalIOB,
  INSULIN_PROFILES,
  isBolusInsulinType,
  isBasalInsulinType } from
"@/lib/insulinPharmacology";
import { formatRemaining as formatRemainingUnits } from "@/lib/remainingInsulin";
import { getBasalRegimenStatus } from "@/lib/basalActivityModel";
import { getGlucoseBeforeMeal } from "@/lib/glucoseBeforeMeal";
import {
  generateCarbCurve,
  getActiveCarbsNow,
  getCarbAbsorptionAt } from
"@/lib/carbAbsorption";
import { mealInPlayWindowMinutes } from "@/lib/mealInPlayWindow";
import { AnimatePresence, motion } from "framer-motion";
import DashboardCard from "@/components/dashboard/DashboardCard";
import RightNowView from "@/components/rightnow/RightNowView";
import ComfortZoneCard from "./ComfortZoneCard";
import DailyBalanceSection from "./dailybalance/DailyBalanceSection";
import CurrentGlucoseNote from "./glucose/CurrentGlucoseNote";
import CurrentGlucoseCard from "./graph/CurrentGlucoseCard";
import LiveReadingPlaceholder from "./graph/LiveReadingPlaceholder";
import { filterReadingsForStats } from "@/lib/timeInRange";
import { homeDaySummary } from '@/lib/homeDaySummary';
import { resolveHomeGlucoseTrend } from "@/lib/glucoseTrend";
import { useDexcomConnection } from "@/hooks/useDexcomConnection";
import { useGlucoseStaleness } from "@/hooks/useGlucoseStaleness";
import { getLatestDexcomReading, STALE_READING_MINUTES } from "@/lib/glucoseStaleness";
import StaleReadingBanner from "@/components/StaleReadingBanner";
import RefreshStatusLine from "@/components/glucose/RefreshStatusLine";
import useGlucoseRefreshState from "@/hooks/useGlucoseRefreshState";
import { useDexcomRefresh } from "@/hooks/useDexcomRefresh";
import { useAuth } from "@/lib/AuthContext";
import { deriveGlucoseFreshness } from "@/lib/glucoseRefresh/verification";
import { isRescueCarbEntry } from "@/lib/rescueCarbDetection";
import { GLUCOSE_STATUS_COLORS, classifyGlucose, readHighReference, FIXED_LOW_REFERENCE, getCurrentGlucoseZone, getCurrentGlucoseNote } from "@/lib/glucoseStatus";
import AnchorNumber from "@/components/editorial/AnchorNumber";
import GlucoseTicker from "@/components/graph/GlucoseTicker";
import HairlineSection from "@/components/editorial/HairlineSection";
import CardErrorBoundary from "@/components/CardErrorBoundary";
import { format } from "date-fns";
import {
  formatGlucose, glucoseUnitLabel, isMmolMode, formatGlucoseAbsDelta, glucoseDeltaUnit,
  formatGlucoseReading, glucoseReadingUnit, glucoseReadingSpoken, glucoseReadingState,
} from "@/lib/glucoseUnits";

// A reading as one phrase: "133 mg/dL", or just "LOW" — the unit is meaningless
// for a reading the sensor reported as LOW or HIGH.
const readingPhrase = (value) => {
  const text = formatGlucoseReading(value);
  const unit = glucoseReadingUnit(value);
  return unit ? `${text} ${unit}` : text;
};
import {
  buildMealEventGroups,
  getEntryTime,
  getDoseTime,
  isMealCoverageInsulin,
  getDefaultMealInsulinTypes,
  getActiveMealGroups,
  DEFAULT_PRE_MEAL_WINDOW_MINUTES,
  DEFAULT_POST_MEAL_WINDOW_MINUTES,
  DEFAULT_OUTCOME_WINDOW_MINUTES,
} from "@/lib/concurrentMeals";

// Flip to false to instantly revert to the original dense dashboard layout.
const CLEAN_LAYOUT = true;

const SAMPLE_STEP_MS = 5 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function readTargetRange() {
  if (typeof window === "undefined") return { low: 70, high: 180 };

  const low = Number(window.localStorage.getItem("target_range_low") || 70);
  const high = Number(window.localStorage.getItem("target_range_high") || 180);

  return {
    low: Number.isFinite(low) ? low : 70,
    high: Number.isFinite(high) ? high : 180
  };
}

function readMealInsulinTypes() {
  try {
    const parsed = JSON.parse(localStorage.getItem("meal_insulin_types") || "null");
    return Array.isArray(parsed) && parsed.length ? parsed : getDefaultMealInsulinTypes();
  } catch {
    return getDefaultMealInsulinTypes();
  }
}

function readInsulinSettings() {
  const insulinSensitivityMgDlPerUnit = Number(
    localStorage.getItem("insulin_sensitivity_mgdl_per_unit")
  );
  const mealInsulinUnitsPer5g = Number(
    localStorage.getItem("meal_insulin_units_per_5g")
  );
  const correctionTargetGlucose = Number(
    localStorage.getItem("correction_target_glucose") || 110
  );
  const preMealWindowMinutes = Number(
    localStorage.getItem("meal_prebolus_window_minutes")
  );
  const postMealWindowMinutes = Number(
    localStorage.getItem("meal_postbolus_window_minutes")
  );
  const outcomeWindowMinutes = Number(
    localStorage.getItem("meal_outcome_window_minutes")
  );
  const targetLow = Number(localStorage.getItem("target_range_low") || 70);
  const targetHigh = Number(localStorage.getItem("target_range_high") || 180);
  const settingsConfirmed = localStorage.getItem("settings_confirmed") === "true";

  return {
    insulinSensitivityMgDlPerUnit,
    mealInsulinUnitsPer5g,
    mealInsulinTypes: readMealInsulinTypes(),
    preMealWindowMinutes: preMealWindowMinutes > 0 ? preMealWindowMinutes : DEFAULT_PRE_MEAL_WINDOW_MINUTES,
    postMealWindowMinutes: postMealWindowMinutes > 0 ? postMealWindowMinutes : DEFAULT_POST_MEAL_WINDOW_MINUTES,
    outcomeWindowMinutes: outcomeWindowMinutes > 0 ? outcomeWindowMinutes : DEFAULT_OUTCOME_WINDOW_MINUTES,
    targetLow,
    targetHigh,
    correctionTargetGlucose: correctionTargetGlucose > 0 ? correctionTargetGlucose : 110,
    targetGlucose: correctionTargetGlucose > 0 ? correctionTargetGlucose : 110,
    settingsConfirmed,
    // Dose-derived math is blocked until the user explicitly confirms their
    // insulin settings as their own prescribed plan. Unconfirmed users see a
    // "Setup needed" prompt instead of default/placeholder numbers.
    isComplete:
    settingsConfirmed &&
    insulinSensitivityMgDlPerUnit > 0 &&
    mealInsulinUnitsPer5g > 0
  };
}

function getDosePartIOB(dose, targetTime = Date.now(), selectUnits = (item) => item.units) {
  const totalUnits = Number(dose?.units);
  const selectedUnits = Number(selectUnits(dose));
  if (
  !Number.isFinite(totalUnits) ||
  totalUnits <= 0 ||
  !Number.isFinite(selectedUnits) ||
  selectedUnits <= 0)
  {
    return 0;
  }

  return getDoseIOB(dose, targetTime) * Math.min(1, selectedUnits / totalUnits);
}

function getSelectedDoseIOB(doses, targetTime = Date.now(), selectUnits = (dose) => dose.units) {
  return (Array.isArray(doses) ? doses : []).reduce((sum, dose) => {
    if (!isBolusInsulinType(dose?.insulin_type)) return sum;
    return sum + getDosePartIOB(dose, targetTime, selectUnits);
  }, 0);
}

function getTotalMealIOB(doses, targetTime = Date.now()) {
  // Older records predate the meal/correction split, so retain their prior behavior.
  return getSelectedDoseIOB(doses, targetTime, (dose) => dose.meal_units ?? dose.units);
}

function getTotalCorrectionIOB(doses, targetTime = Date.now()) {
  return getSelectedDoseIOB(doses, targetTime, (dose) => dose.correction_units ?? 0);
}

function getActiveCarbsAt(entries, targetTime) {
  return (Array.isArray(entries) ? entries : []).reduce(
    (sum, entry) => sum + getCarbAbsorptionAt(entry, targetTime).remainingGrams,
    0
  );
}

function getClosestGlucose(readings, targetTime, maxDistanceMinutes = 30) {
  const maxDistance = maxDistanceMinutes * MINUTE_MS;
  return (Array.isArray(readings) ? readings : []).reduce((closest, reading) => {
    const time = new Date(reading.recorded_at).getTime();
    const distance = Math.abs(time - targetTime);
    if (!Number.isFinite(time) || distance > maxDistance) return closest;
    if (!closest || distance < closest.distance) return { reading, distance };
    return closest;
  }, null)?.reading ?? null;
}

function sumDoseUnits(doses, selectUnits) {
  return doses.reduce((sum, dose) => {
    const units = Number(selectUnits(dose));
    return Number.isFinite(units) && units > 0 ? sum + units : sum;
  }, 0);
}

// The review outlives absorption. Once a meal has finished arriving the card
// keeps showing that meal's post-meal behaviour — it only stops speaking about
// "still in play" absorption. A meal logged earlier today (or, in the small
// hours, one from the last eight hours) is therefore still reviewable.
const REVIEW_AFTER_MEAL_MS = 8 * 60 * 60 * 1000;

function isReviewableToday(mealTime, now) {
  if (!Number.isFinite(mealTime)) return false;
  const meal = new Date(mealTime);
  const today = new Date(now);
  const sameDay =
    meal.getFullYear() === today.getFullYear() &&
    meal.getMonth() === today.getMonth() &&
    meal.getDate() === today.getDate();
  return sameDay || now - mealTime <= REVIEW_AFTER_MEAL_MS;
}

function computeMealAlignmentInsight(doses, carbEntries, glucoseReadings, latestGlucose, insulinSettings, targetGroup = null) {
  if (!insulinSettings.isComplete) {
    return {
      value: "Setup needed",
      status: "Add insulin plan in Settings",
      color: "#8a5a12",
      sub: "Enter I:C ratio and sensitivity",
      details: null
    };
  }

  const now = Date.now();
  let mealGroup = targetGroup;
  if (!mealGroup) {
    const groups = buildMealEventGroups(carbEntries, doses, insulinSettings, glucoseReadings, insulinSettings.targetLow).sort((a, b) => b.mealTime - a.mealTime);
    // The one in-play window: scaled by the size of the meal. The projection
    // reads the same rule, so the review never ends while the forecast still
    // has carbs on board. Rescue carbs never open a meal review on their own.
    mealGroup = groups.find(
      (group) => now - group.mealTime <= mealInPlayWindowMinutes(group.carbs, insulinSettings.outcomeWindowMinutes) * MINUTE_MS
    );
    // Nothing still absorbing? The review is not blank just because absorption
    // finished: the most recent meal of the day keeps its post-meal review.
    if (!mealGroup) {
      mealGroup = groups.find((group) => isReviewableToday(group.mealTime, now)) || null;
    }
  }

  if (!mealGroup) {
    return {
      value: "No meal data",
      status: "Log carbs to see your rhythm",
      color: "#8a5a12",
      sub: "Waiting for carb log",
      details: {
        noActiveMeal: true,
        rescueCarbs: 0,
        recentNormalCarbs: 0,
        activeInsulin: getTotalBolusIOB(doses, now),
        latestGlucoseValue: Number.isFinite(Number(latestGlucose?.value)) ? Number(latestGlucose?.value) : null
      }
    };
  }

  const mealTime = mealGroup.mealTime;
  const mealFatGrams = (mealGroup.carbEntries || []).reduce((s, e) => s + Number(e.fat_grams || 0), 0);
  const mealProteinGrams = (mealGroup.carbEntries || []).reduce((s, e) => s + Number(e.protein_grams || 0), 0);
  // The review's window ends exactly when the meal leaves play, so the chart's
  // shading, the "still in play" copy and the forecast all agree. Absorption
  // finished means the review keeps its figures but stops speaking about a meal
  // that is still arriving.
  const outcomeWindowMs = mealInPlayWindowMinutes(mealGroup.carbs, insulinSettings.outcomeWindowMinutes) * MINUTE_MS;
  const mealStillUnderReview = now - mealTime < outcomeWindowMs;
  const windowStart = mealGroup.start;
  const windowEnd = mealGroup.end;
  const pairedDoses = mealGroup.doses;
  const mealCoverageDoses = (Array.isArray(doses) ? doses : []).filter((dose) => isMealCoverageInsulin(dose, insulinSettings));
  const glucoseAtMeal = getGlucoseBeforeMeal(glucoseReadings, mealTime);
  const glucoseValue = Number(glucoseAtMeal?.value);
  const glucoseTime = Number.isFinite(glucoseAtMeal?.time) ? glucoseAtMeal.time : NaN;
  const glucoseMinutesFromMeal = Number.isFinite(glucoseTime) ?
  Math.round(Math.abs(glucoseTime - mealTime) / MINUTE_MS) :
  null;
  const outcomeReadings = (Array.isArray(glucoseReadings) ? glucoseReadings : []).
  map((reading) => ({ ...reading, time: new Date(reading.recorded_at).getTime(), value: Number(reading.value) })).
  filter((reading) =>
  Number.isFinite(reading.time) &&
  Number.isFinite(reading.value) &&
  reading.time >= mealTime + 60 * MINUTE_MS &&
  reading.time <= mealTime + outcomeWindowMs
  );
  const peakOutcome = outcomeReadings.reduce((peak, reading) => !peak || reading.value > peak.value ? reading : peak, null);
  const lowOutcome = outcomeReadings.reduce((low, reading) => !low || reading.value < low.value ? reading : low, null);

  // Glucose at the end of the meal review window — frozen once the window
  // completes. While the window is still active, this is the latest reading
  // within the window; once it ends, it locks to the last reading at or
  // before mealWindowEnd so the comparison stays stable over time.
  const mealWindowEnd = mealTime + outcomeWindowMs;
  const windowEndCutoff = mealStillUnderReview ? now : mealWindowEnd;
  const windowEndGlucoseReading = (Array.isArray(glucoseReadings) ? glucoseReadings : []).
  map((reading) => ({ time: new Date(reading.recorded_at).getTime(), value: Number(reading.value) })).
  filter((reading) =>
  Number.isFinite(reading.time) &&
  Number.isFinite(reading.value) &&
  reading.time >= mealTime &&
  reading.time <= windowEndCutoff
  ).
  sort((a, b) => a.time - b.time).
  pop() ?? null;
  const windowEndGlucoseValue = Number.isFinite(windowEndGlucoseReading?.value) ? windowEndGlucoseReading.value : null;

  const correctiveInsulinDoses = peakOutcome ?
  (Array.isArray(doses) ? doses : []).filter((dose) => {
    const doseTime = getDoseTime(dose);
    return (
      isMealCoverageInsulin(dose, insulinSettings) &&
      Number.isFinite(doseTime) &&
      doseTime > peakOutcome.time &&
      doseTime <= mealTime + outcomeWindowMs);

  }) :
  [];

  const correctiveCarbEntries = lowOutcome ?
  (Array.isArray(carbEntries) ? carbEntries : []).filter((entry) => {
    const entryTime = getEntryTime(entry);
    return (
      Number.isFinite(entryTime) &&
      entryTime > lowOutcome.time &&
      entryTime <= mealTime + outcomeWindowMs);

  }) :
  [];

  const hasCorrectiveInsulin = correctiveInsulinDoses.length > 0;
  const hasCorrectiveCarbs = correctiveCarbEntries.length > 0;

  const latestGlucoseValue = Number(latestGlucose?.value);
  const latestGlucoseTime = new Date(latestGlucose?.recorded_at).getTime();
  const latestIsAfterMeal = Number.isFinite(latestGlucoseTime) && latestGlucoseTime >= mealTime;
  const latestInRange =
  Number.isFinite(latestGlucoseValue) &&
  latestGlucoseValue >= insulinSettings.targetLow &&
  latestGlucoseValue <= insulinSettings.targetHigh;
  const latestHigh =
  Number.isFinite(latestGlucoseValue) &&
  latestGlucoseValue > insulinSettings.targetHigh;
  const latestLow =
  Number.isFinite(latestGlucoseValue) &&
  latestGlucoseValue < insulinSettings.targetLow;
  const correctionGlucoseValue = glucoseValue;
  const correctionGlucoseAvailable = Number.isFinite(correctionGlucoseValue);
  const correctionGlucoseLow =
  correctionGlucoseAvailable && correctionGlucoseValue < insulinSettings.targetLow;
  const gramsPerUnit = 5 / insulinSettings.mealInsulinUnitsPer5g;
  // Round the carb ratio to one decimal for BOTH display and calculation so
  // the user can always verify the math by hand: displayed ratio → displayed units.
  const gramsPerUnitDisplayed = Math.round(gramsPerUnit * 10) / 10;
  const bolusIOB = getTotalBolusIOB(mealCoverageDoses, now);
  const loggedMealUnits = sumDoseUnits(pairedDoses, (dose) => dose.meal_units ?? dose.units);
  const loggedCorrectionUnits = sumDoseUnits(pairedDoses, (dose) => dose.correction_units ?? 0);
  const loggedTotalUnits = loggedMealUnits + loggedCorrectionUnits;
  // Safety gate. A units figure worked out from the saved plan (carbs divided
  // by the ratio, plus any correction from sensitivity and the correction
  // target) is only ever exposed for a meal that already has a logged dose
  // paired to it. Until a dose is logged, the plan figures stay null, so no
  // card, tooltip, detail row or label can render one. This lives at the data
  // level on purpose: a hidden string alone would leave the figure readable.
  const hasLoggedDose = loggedTotalUnits > 0;
  const expectedMealUnits = hasLoggedDose ? mealGroup.carbs / gramsPerUnitDisplayed : null;
  const correctionUnitsNeeded = !hasLoggedDose ? null : correctionGlucoseAvailable && correctionGlucoseValue > insulinSettings.targetHigh ?
    Math.max(0, (correctionGlucoseValue - insulinSettings.correctionTargetGlucose) / insulinSettings.insulinSensitivityMgDlPerUnit) : 0;
  const grossDoseEstimate = hasLoggedDose ? Math.max(0, expectedMealUnits + correctionUnitsNeeded) : null;
  // Active insulin now (biexponential IOB, summed per bolus). This is the live
  // number the review reports. It is never interpreted as a shortfall as it
  // decays. The expected total is a point-in-time snapshot reference.
  const activeIOB = bolusIOB;
  // Sorted glucose readings within the meal window, used for recent slope and
  // misalignment / falling-too-fast detection.
  const windowReadingsSorted = (Array.isArray(glucoseReadings) ? glucoseReadings : []).
  map((reading) => ({ time: new Date(reading.recorded_at).getTime(), value: Number(reading.value) })).
  filter((reading) =>
  Number.isFinite(reading.time) &&
  Number.isFinite(reading.value) &&
  reading.time >= mealTime &&
  reading.time <= now).
  sort((a, b) => a.time - b.time);
  // Recent glucose slope over the last ~30 min of readings.
  let recentSlopeMgDlPerMin = null;
  if (windowReadingsSorted.length >= 2) {
    const tail = windowReadingsSorted.slice(-4);
    if (tail.length >= 2) {
      const first = tail[0];
      const last = tail[tail.length - 1];
      const dtMin = (last.time - first.time) / MINUTE_MS;
      if (dtMin > 0) recentSlopeMgDlPerMin = (last.value - first.value) / dtMin;
    }
  }
  const minutesSinceMeal = Math.round((now - mealTime) / MINUTE_MS);
  // Kept for backward compatibility but no longer drive prescriptive status.
  const estimatedAdditionalUnits = hasLoggedDose ? Math.max(0, grossDoseEstimate - loggedTotalUnits) : null;
  const ratio = hasLoggedDose && grossDoseEstimate > 0 ? loggedTotalUnits / grossDoseEstimate : null;
  const mealRatio = hasLoggedDose && expectedMealUnits > 0 ? loggedMealUnits / expectedMealUnits : null;
  const coverageGapUnits = hasLoggedDose ? loggedTotalUnits - grossDoseEstimate : null;
  const coverageGapAbs = coverageGapUnits === null ? null : Math.abs(coverageGapUnits);
  const coveragePercent = ratio === null ? null : Math.round(ratio * 100);
  const mealCount = mealGroup.carbEntries.length;
  // One item is named by itself; a group is named as the group, so a card never
  // presents the first food's name over the whole group's grams.
  const mealGroupName =
    mealCount === 1
      ? mealGroup.carbEntries[0]?.food_name || mealGroup.carbEntries[0]?.name || "Meal"
      : `${mealCount} foods`;
  const doseCount = pairedDoses.length;
  const bolusIOBBreakdown = mealCoverageDoses.
  map((dose) => {
    const iob = getDoseIOB(dose, now);
    if (iob <= 0 || !isBolusInsulinType(dose.insulin_type)) return null;
    const profile = INSULIN_PROFILES[dose.insulin_type];
    const status = getDoseStatus(dose, now);
    return {
      id: dose.id,
      type: dose.insulin_type,
      time: getDoseTime(dose),
      color: profile?.color || "#5ba3b8",
      category: profile?.category || "Bolus insulin",
      iob,
      units: Number(dose.units) || 0,
      status
    };
  }).
  filter(Boolean).
  sort((a, b) => b.iob - a.iob);

  // Split active doses into this meal's own vs prior (from other meals/doses
  // still active). Prior IOB is shown as informational context only — never
  // folded into the current meal's needed-vs-logged comparison.
  const pairedDoseIds = new Set((pairedDoses || []).map((dose) => dose.id));
  const priorDoseBreakdown = bolusIOBBreakdown.filter((dose) => !pairedDoseIds.has(dose.id));
  const priorActiveIOB = priorDoseBreakdown.reduce((sum, dose) => sum + dose.iob, 0);
  const topPriorDose = priorDoseBreakdown[0] || null;

  let value = formatRemainingUnits(activeIOB);
  let status = "Active support";
  let color = "#4d5742";
  let sub = hasLoggedDose ?
  `${Math.round(mealGroup.carbs)}g carbs, ${loggedTotalUnits.toFixed(1)}u logged` :
  `${Math.round(mealGroup.carbs)}g carbs`;

  // --- Descriptive status (describes, never prescribes) ---
  // The expected total is a point-in-time snapshot. Active IOB is the live
  // number. Falling active insulin is never treated as a shortfall or a
  // reason to dose more. The review reports what was taken, what is active,
  // and what glucose is doing.
  if (!hasLoggedDose) {
    value = formatRemainingUnits(activeIOB);
    status = "No insulin logged for this meal.";
    color = "#8a5a12";
  } else if (ratio === null) {
    value = "Review";
    status = "Not enough data yet.";
    color = "#8a5a12";
  } else if (correctionGlucoseLow) {
    value = "Review";
    status = "Glucose was below range at the time. Take care first.";
    color = "#9c3f2e";
  } else {
    value = formatRemainingUnits(activeIOB);
    status = `${formatRemainingUnits(activeIOB)} active now. You logged ${loggedTotalUnits.toFixed(1)}u. Your plan's math was ${grossDoseEstimate.toFixed(1)}u.`;
    color = "#4d5742";
  }

  // --- Continuous monitoring (descriptive, never prescriptive) ---
  let outcomeAssessment = null;

  if (mealStillUnderReview && ratio !== null && !correctionGlucoseLow) {
    const glucoseDelta = Number.isFinite(latestGlucoseValue) && Number.isFinite(glucoseValue) ?
    latestGlucoseValue - glucoseValue : null;

    // Falling-too-fast caution (a watch, not a command).
    if (recentSlopeMgDlPerMin != null && recentSlopeMgDlPerMin <= -2 && minutesSinceMeal >= 30) {
      outcomeAssessment = {
        label: "Falling steadily",
        message: `Glucose is dropping about ${formatGlucoseAbsDelta(recentSlopeMgDlPerMin)} ${glucoseUnitLabel()} each minute. Worth watching closely as it settles.`,
        color: "#9c3f2e"
      };
      value = "Falling steadily";
      status = outcomeAssessment.message;
      color = "#9c3f2e";
    }
    // Misalignment heads-up after roughly 1 to 2 hours. Does not suggest dosing.
    else if (minutesSinceMeal >= 60 && minutesSinceMeal <= 150 &&
    glucoseDelta != null && glucoseDelta > 40 &&
    recentSlopeMgDlPerMin != null && recentSlopeMgDlPerMin > 0.5) {
      outcomeAssessment = {
        label: "Still rising",
        message: "Glucose is still rising since this meal.",
        color: "#8a5a12"
      };
      value = "Still rising";
      status = outcomeAssessment.message;
      color = "#8a5a12";
    }
    // In range now.
    else if (latestIsAfterMeal && latestInRange) {
      const startPart = correctionGlucoseAvailable ?
      `Started at ${readingPhrase(glucoseValue)}` :
      "Started this meal";
      outcomeAssessment = {
        label: "In range",
        message: `${startPart}, now at ${readingPhrase(latestGlucoseValue)}. ${formatRemainingUnits(activeIOB)} still active.`,
        color: "#4d5742"
      };
      value = "In range";
      status = outcomeAssessment.message;
      color = "#4d5742";
    }
    // Below range now.
    else if (latestIsAfterMeal && latestLow) {
      outcomeAssessment = {
        label: "Below range",
        message: `Glucose is at ${readingPhrase(latestGlucoseValue)}, below your range. ${formatRemainingUnits(activeIOB)} still active.`,
        color: "#9c3f2e"
      };
      value = "Below range";
      status = outcomeAssessment.message;
      color = "#9c3f2e";
    }
    // Above range now.
    else if (latestIsAfterMeal && latestHigh) {
      outcomeAssessment = {
        label: "Above range",
        message: `Glucose is at ${readingPhrase(latestGlucoseValue)}, above your range. ${formatRemainingUnits(activeIOB)} still active.`,
        color: "#8a5a12"
      };
      value = "Above range";
      status = outcomeAssessment.message;
      color = "#8a5a12";
    }
  }

  // Rescue carb entries logged within this meal's response window. Surfaced
  // in the Meal Review so the user can compare treatment carbs alongside
  // insulin. Never included in the meal's carb-coverage math.
  const rescueCarbEntries = (Array.isArray(carbEntries) ? carbEntries : []).filter((entry) => {
    if (entry.is_rescue_carb !== true && entry.classification !== "rescue_carbs" && !isRescueCarbEntry(entry, glucoseReadings, doses, insulinSettings.targetLow)) return false;
    const eTime = getEntryTime(entry);
    return Number.isFinite(eTime) && eTime >= mealTime && eTime <= mealTime + outcomeWindowMs;
  });
  const rescueCarbTotal = rescueCarbEntries.reduce((sum, entry) => sum + Number(entry.carbs || 0), 0);

  return {
    value,
    status,
    color,
    sub,
    details: {
      // A single-item meal keeps its own record. A group keeps its identity (the
      // first entry's id, which the review verdict is stored against) but is
      // labelled as the group, and its items stay listed separately.
      meal:
        mealCount === 1
          ? { ...mealGroup.carbEntries[0], carbs: mealGroup.carbs, time: mealTime }
          : {
              id: mealGroup.carbEntries[0]?.id,
              food_name: mealGroupName,
              name: mealGroupName,
              item_count: mealCount,
              carbs: mealGroup.carbs,
              time: mealTime
            },
      mealGroup,
      gramsPerUnit: gramsPerUnitDisplayed,
      // Null for a meal with no logged dose (see hasLoggedDose above).
      expectedMealUnits: hasLoggedDose ? expectedMealUnits : null,
      correctionUnitsNeeded: hasLoggedDose ? correctionUnitsNeeded : null,
      correctionGlucoseAvailable,
      correctionGlucoseLow,
      correctionTargetGlucose: insulinSettings.correctionTargetGlucose,
      insulinSensitivityMgDlPerUnit: insulinSettings.insulinSensitivityMgDlPerUnit,
      mealInsulinUnitsPer5g: insulinSettings.mealInsulinUnitsPer5g,
      targetLow: insulinSettings.targetLow,
      targetHigh: insulinSettings.targetHigh,
      correctionGlucoseValue: Number.isFinite(correctionGlucoseValue) ? correctionGlucoseValue : null,
      glucoseMinutesFromMeal,
      grossDoseEstimate: hasLoggedDose ? grossDoseEstimate : null,
      bolusIOB,
      activeIOB,
      recentSlopeMgDlPerMin,
      minutesSinceMeal,
      bolusIOBBreakdown,
      priorActiveIOB,
      topPriorDose,
      estimatedAdditionalUnits,
      expectedTotalUnits: hasLoggedDose ? grossDoseEstimate : null,
      loggedMealUnits,
      loggedCorrectionUnits,
      loggedTotalUnits,
      ratio,
      coverageGapUnits,
      coveragePercent,
      mealCount,
      doseCount,
      glucoseValue: Number.isFinite(glucoseValue) ? glucoseValue : null,
      latestGlucoseValue: Number.isFinite(latestGlucoseValue) ? latestGlucoseValue : null,
      windowEndGlucoseValue: Number.isFinite(windowEndGlucoseValue) ? windowEndGlucoseValue : null,
      peakOutcome: peakOutcome?.value ?? null,
      peakOutcomeTime: peakOutcome?.time ?? null,
      lowOutcome: lowOutcome?.value ?? null,
      outcomeAssessment,
      hasCorrectiveInsulin,
      hasCorrectiveCarbs,
      mealStillUnderReview,
      rescueCarbs: Math.round(rescueCarbTotal),
      rescueCarbEntries,
      windowStart,
      windowEnd,
      reviewWindowEnd: mealTime + outcomeWindowMs
    }
  };
}

function computeNetCarbTrajectory(doses, carbEntries, latestGlucose, insulinSettings) {
  const now = Date.now();
  let horizon = now;
  const safeDoses = (Array.isArray(doses) ? doses : []).filter((dose) => isMealCoverageInsulin(dose, insulinSettings));
  const safeCarbEntries = Array.isArray(carbEntries) ? carbEntries : [];

  safeDoses.forEach((dose) => {
    const curve = generateActivityCurve(dose);
    if (curve.length) horizon = Math.max(horizon, curve[curve.length - 1].time);
  });

  safeCarbEntries.forEach((entry) => {
    const curve = generateCarbCurve(entry);
    if (curve.length) horizon = Math.max(horizon, curve[curve.length - 1].time);
  });

  const glucoseAsOf = latestGlucose?.recorded_at ?
  new Date(latestGlucose.recorded_at).getTime() :
  null;

  if (horizon <= now || !insulinSettings.isComplete) {
    return { points: [], peak: null, trough: null, atNow: 0, glucoseAsOf };
  }

  const gramsPerUnit = 5 / insulinSettings.mealInsulinUnitsPer5g;
  const points = [];

  for (let time = now; time <= horizon; time += SAMPLE_STEP_MS) {
    const bolusIOB = getTotalBolusIOB(safeDoses, time);
    const mealIOB = getTotalMealIOB(safeDoses, time);
    const activeCarbs = getActiveCarbsAt(safeCarbEntries, time);

    points.push({
      time,
      bolusIOB,
      mealIOB,
      activeCarbs,
      net: activeCarbs - mealIOB * gramsPerUnit
    });
  }

  const peak = points.reduce((highest, point) => point.net > highest.net ? point : highest, points[0]);
  const trough = points.reduce((lowest, point) => point.net < lowest.net ? point : lowest, points[0]);

  return {
    points,
    peak,
    trough,
    atNow: points[0]?.net ?? 0,
    glucoseAsOf
  };
}

function formatRelativeAge(time) {
  if (!time) return null;

  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${hours}h ${remainingMinutes}m ago` : `${hours}h ago`;
}

function formatClockTime(time) {
  if (!time) return null;
  return new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function AmbientOrb({ color, duration = 6 }) {
  return (
    <motion.div
      animate={{ scale: [1, 1.18, 1], opacity: [0.45, 0.7, 0.45] }}
      transition={{ duration, repeat: Infinity, ease: "easeInOut" }}
      className="h-14 w-14 rounded-full"
      style={{
        background: `radial-gradient(circle, ${color}cc 0%, ${color}44 50%, transparent 75%)`,
        filter: "blur(8px)"
      }} />);


}

function RiskSparkline({ points, color }) {
  if (points.length < 2) return null;

  const width = 240;
  const height = 36;
  const values = points.map((point) => point.net);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const range = max - min || 1;

  const path = points.
  map((point, index) => {
    const x = index / (points.length - 1) * width;
    const y = height - (point.net - min) / range * height;
    return `${index ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).
  join(" ");

  const zeroY = height - (0 - min) / range * height;

  return (
    <svg className="balance-sparkline" viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none">
      <line x1="0" y1={zeroY} x2={width} y2={zeroY} stroke="rgba(255,255,255,0.15)" strokeWidth="1" strokeDasharray="3,3" />
      <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>);

}

function MetricCard({ label, value, sub, status, color, tooltipId, openTooltip, setOpenTooltip, footer }) {
  return (
    <motion.div
      whileTap={{ scale: 0.985 }}
      className="metric-card relative col-span-2 overflow-hidden rounded-2xl border p-4 backdrop-blur-sm"
      style={{
        borderColor: "rgba(255,255,255,0.09)",
        boxShadow: "0 8px 32px rgba(0,0,0,0.12), inset 0 1px 1px rgba(255,255,255,0.10), inset 0 0 28px rgba(91,168,138,0.025)"
      }}>
      
      <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
        <AmbientOrb color={color} />
      </div>

      <div className="relative z-10 mb-1 flex items-start justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "#eef2e9" }}>{label}</span>
        {tooltipId &&
        <button
          onClick={() => setOpenTooltip(openTooltip === tooltipId ? null : tooltipId)}
          className="transition-colors hover:text-white/50"
          style={{ color: "#cdd9cd" }}>
          
            <Info className="h-3 w-3" />
          </button>
        }
      </div>

      <div className="relative z-10 mt-1">
        <span className="text-2xl font-bold leading-none" style={{ color: "#f7f1e8" }}>{value}</span>
        {sub && <p className="mt-1 text-[11px]" style={{ color: "#eef2e9" }}>{sub}</p>}
      </div>

      <span className="relative z-10 mt-2 text-xs font-semibold" style={{ color }}>
        {status}
      </span>
      {footer &&
      <div className="relative z-10 mt-3 space-y-1.5 border-t border-white/10 pt-3">
          {footer}
        </div>
      }
    </motion.div>);

}

export default function ActiveInsulinBanner({ doses = [], latestGlucose, liveReadingPending = false, liveReadingRefreshing = false, liveReadingUnverified = false, snapshotNow, resumeRevision = 0, secondaryUnverified = false, glucoseReadings = [], balanceReadings = glucoseReadings, historyReady = true, historyLoading = false, historyError = false, carbEntries = [], graphSlot = null, onEditGlucose = null, onEditDose = null, onDeleteDose = null, connectBanner = null }) {
  const [insulinSettings, setInsulinSettings] = useState(readInsulinSettings);
  const [targetRange, setTargetRange] = useState(readTargetRange);
  const [centerGlucoseStatus, setCenterGlucoseStatus] = useState(null);
  const [clockMinute, setNowMinute] = useState(() => Math.floor(Date.now() / MINUTE_MS));
  const nowMinute = snapshotNow ? Math.floor(snapshotNow / MINUTE_MS) : clockMinute;
  const { connected: dexcomConnected } = useDexcomConnection();
  const queryClient = useQueryClient();
  const safeDoses = Array.isArray(doses) ? doses : [];
  const safeGlucoseReadings = Array.isArray(glucoseReadings) ? glucoseReadings : [];
  const safeCarbEntries = Array.isArray(carbEntries) ? carbEntries : [];

  const latestDexcomReading = useMemo(
    () => getLatestDexcomReading(safeGlucoseReadings),
    [safeGlucoseReadings]
  );
  const isGlucoseStale = useGlucoseStaleness(latestDexcomReading, dexcomConnected);

  // One refresh lifecycle, shared with launch/foreground/manual refresh. The
  // stale warning is only allowed to speak once THIS lifecycle has a completed
  // source check — a cached old reading on reopen shows the checking line, and
  // a failed attempt says so instead of blaming the sensor.
  const { user } = useAuth();
  const { requestRefresh } = useDexcomRefresh();
  const refreshState = useGlucoseRefreshState(user?.id);
  const refreshFreshness = useMemo(
    () =>
      deriveGlucoseFreshness({
        reading: latestDexcomReading,
        now: nowMinute * MINUTE_MS,
        connected: dexcomConnected,
        verification: refreshState.verification,
        checking: refreshState.status === "checking",
      }),
    [latestDexcomReading, nowMinute, dexcomConnected, refreshState.verification, refreshState.status]
  );

  useEffect(() => {
    const refreshSettings = () => {
      setInsulinSettings(readInsulinSettings());
      setTargetRange(readTargetRange());
    };
    window.addEventListener("insulin-settings-updated", refreshSettings);
    window.addEventListener("target-range-updated", refreshSettings);
    window.addEventListener("storage", refreshSettings);

    return () => {
      window.removeEventListener("insulin-settings-updated", refreshSettings);
      window.removeEventListener("target-range-updated", refreshSettings);
      window.removeEventListener("storage", refreshSettings);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMinute(Math.floor(Date.now() / MINUTE_MS));
    }, 30 * 1000);

    return () => window.clearInterval(timer);
  }, []);

  // Listen for the graph marker's glucose status so the card glow reflects
  // what the user is scrolling over, not just the latest reading.
  useEffect(() => {
    const handler = (e) => setCenterGlucoseStatus(e.detail ?? null);
    window.addEventListener("stackd-center-glucose-status", handler);
    return () => window.removeEventListener("stackd-center-glucose-status", handler);
  }, []);

  const mealCoverageDoses = useMemo(
    () => safeDoses.filter((dose) => isMealCoverageInsulin(dose, insulinSettings)),
    [safeDoses, insulinSettings]
  );
  const location = useLocation();
  const focusMealId = new URLSearchParams(location.search).get('meal');
  const estimateAt = useMemo(() => Date.now(), [safeDoses, nowMinute]);
  const activeUnits = useMemo(() => getTotalIOB(safeDoses.filter(d=>!isBasalInsulinType(d.insulin_type)), estimateAt), [safeDoses, estimateAt]);
  const basalRegimenStatus = useMemo(() => getBasalRegimenStatus(safeDoses, Date.now()), [safeDoses, nowMinute]);
  const activeMealUnits = useMemo(() => getTotalMealIOB(mealCoverageDoses, Date.now()), [mealCoverageDoses, nowMinute]);
  const activeCorrectionUnits = useMemo(() => getTotalCorrectionIOB(mealCoverageDoses, Date.now()), [mealCoverageDoses, nowMinute]);
  const activeInsulinBreakdown = useMemo(() => {
    const now = estimateAt;
    return safeDoses.
    map((dose) => {
      const iob = getDoseIOB(dose, now);
      const doseTime = getDoseTime(dose);
      // Doses whose model has reached its endpoint are removed immediately —
      // they no longer appear in the IOB card, meal review, or timeline. Any
      // positive remainder stays listed, however small.
      if (iob <= 0) return null;

      const profile = getInsulinProfile(dose.insulin_type);
      const status = getDoseStatus(dose, now);
      return {
        id: dose.id,
        type: dose.insulin_type,
        shortName: dose.insulin_type?.split(" ")[0] || "Insulin",
        category: profile?.category || "Insulin",
        color: profile?.color || "#5ba3b8",
        iob,
        units: Number(dose.units) || 0,
        statusLabel: status.label,
        classification: dose.classification,
        mealUnits: dose.meal_units,
        correctionUnits: dose.correction_units,
        timingInfo: getDoseTimingInfo(dose, now),
        time: doseTime
      };
    }).
    filter(Boolean).
    sort((a, b) => b.iob - a.iob);
  }, [safeDoses, estimateAt]);
  const activeCarbs = useMemo(() => getActiveCarbsNow(safeCarbEntries), [safeCarbEntries, nowMinute]);

  const trajectory = useMemo(
    () => computeNetCarbTrajectory(safeDoses, safeCarbEntries, latestGlucose, insulinSettings),
    [safeDoses, safeCarbEntries, latestGlucose, insulinSettings, nowMinute]
  );

  const worstPoint = useMemo(() => {
    if (!trajectory.peak || !trajectory.trough) return null;
    return Math.abs(trajectory.peak.net) >= Math.abs(trajectory.trough.net) ?
    trajectory.peak :
    trajectory.trough;
  }, [trajectory]);

  // Active status is derived live from the qualifying meals and current
  // time — never a sticky persisted flag. The hook schedules its own expiry
  // timeout so the alert resolves when the window ends, even without a data
  // refresh. Recomputes after meal edits/deletions (carbEntries changes).
  const highProteinFatStatus = useMonitoringStatus(safeCarbEntries);

  const mealInsightRaw = useMemo(
    () =>
    computeMealAlignmentInsight(
      safeDoses,
      safeCarbEntries,
      safeGlucoseReadings,
      latestGlucose,
      insulinSettings
    ),
    [
    safeDoses,
    safeCarbEntries,
    safeGlucoseReadings,
    latestGlucose,
    insulinSettings,
    nowMinute]

  );

  // A meal's verdict on its review lives on the meal record itself, written by
  // the review card and read by the reminder worker on the server — so it
  // survives a device change and the retry can be answered.
  const reviewStateByMealId = useMemo(() => {
    const map = new Map();
    for (const entry of safeCarbEntries) {
      const state = mealReviewState(entry);
      if (state) map.set(entry.id, state);
    }
    return map;
  }, [safeCarbEntries]);

  // One-time: the ids this device kept before the state lived on the meal.
  useEffect(() => {
    migrateLegacyResolvedMeals()
      .then((moved) => {
        if (moved) queryClient.invalidateQueries({ queryKey: ["carb-entries"] });
      })
      .catch(() => {});
  }, []);

  const currentMealId = mealInsightRaw?.details?.meal?.id;
  const currentMealReviewState = currentMealId ? reviewStateByMealId.get(currentMealId) || null : null;
  const isMealResolved = currentMealReviewState === "reviewed";

  // Reviewed keeps the card in its completed state; dismissed takes it away.
  const mealInsight = !mealInsightRaw?.details ?
  mealInsightRaw :
  currentMealReviewState === "dismissed" ?
  null :
  isMealResolved ?
  { ...mealInsightRaw, details: { ...mealInsightRaw.details, mealStillUnderReview: false } } :
  mealInsightRaw;

  // Active meals still within their glucose-response window. When 2+ meals
  // are active, the Meal Review renders one full card per meal (most recent
  // first). Single-meal behavior is unchanged (activeMeals has one entry,
  // and RightNowView falls back to the single-card path).
  const activeMeals = useMemo(() => {
    if (!insulinSettings.isComplete) return [];
    const stackNow = nowMinute * MINUTE_MS;
    const groups = buildMealEventGroups(safeCarbEntries, safeDoses, insulinSettings, safeGlucoseReadings, insulinSettings.targetLow);
    const active = getActiveMealGroups(groups, insulinSettings, stackNow);
    const linked = focusMealId && groups.find(g=>g.carbEntries.some(e=>e.id===focusMealId));
    return (linked && !active.includes(linked) ? [...active, linked] : active)
      .map((group) => {
        const rawInsight = computeMealAlignmentInsight(safeDoses, safeCarbEntries, safeGlucoseReadings, latestGlucose, insulinSettings, group);
        const mealId = rawInsight?.details?.meal?.id;
        const mealState = mealId ? reviewStateByMealId.get(mealId) || null : null;
        const insight = mealState === "reviewed" && rawInsight?.details
          ? { ...rawInsight, details: { ...rawInsight.details, mealStillUnderReview: false } }
          : rawInsight;
        // A group of several foods is labelled as the group, never by its first
        // item's name over the whole group's grams.
        const name =
          group.carbEntries.length === 1
            ? group.carbEntries[0]?.food_name || group.carbEntries[0]?.name || "Meal"
            : `${group.carbEntries.length} foods`;
        const carbs = group.carbs;
        const units = (group.doses || []).reduce((s, d) => s + (Number(d.units) || 0), 0);
        // Either verdict takes that meal's card out of the stack.
        return { group, insight, name, mealTime: group.mealTime, carbs, units, _settled: Boolean(mealState) };
      })
      .filter((meal) => !meal._settled || meal.group===linked);
  }, [safeDoses, safeCarbEntries, safeGlucoseReadings, latestGlucose, insulinSettings, nowMinute, reviewStateByMealId, focusMealId]);

  const netActiveCarbs = worstPoint?.net ?? 0;
  const netPeakTime = worstPoint?.time ?? null;
  const isPeakInFuture = Boolean(netPeakTime && netPeakTime > Date.now() + 60000);
  const needsInsulinPlan = !insulinSettings.isComplete;
  const correctionOnlyActive =
  activeCorrectionUnits > 0.01 &&
  activeMealUnits <= 0.01 &&
  activeCarbs <= 0.5;

  const netValue = needsInsulinPlan ?
  "Setup needed" :
  correctionOnlyActive ?
  "Correction active" :
  netActiveCarbs > 5 ?
  "High Carb Activity" :
  netActiveCarbs < -5 ?
  "High Insulin Activity" :
  "In balance";

  const netLabel = needsInsulinPlan ?
  "Add insulin plan in Settings" :
  correctionOnlyActive ?
  "No meal carbs digesting" :
  netActiveCarbs > 5 ?
  "Glucose may rise" :
  netActiveCarbs < -5 ?
  "Glucose may fall" :
  "Carbs and insulin are aligned";

  const netColor = needsInsulinPlan || correctionOnlyActive ?
  "#8a5a12" :
  netActiveCarbs > 5 ?
  "#9c3f2e" :
  netActiveCarbs < -5 ?
  "#8a5a12" :
  "#4d5742";

  const dailyAverage = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const readingsToday = filterReadingsForStats(
      safeGlucoseReadings.filter((reading) => new Date(reading.recorded_at) >= today),
      dexcomConnected
    );
    if (!readingsToday.length) return null;
    return Math.round(readingsToday.reduce((sum, reading) => sum + reading.value, 0) / readingsToday.length);
  }, [safeGlucoseReadings, dexcomConnected]);

  const daySummary = useMemo(() => homeDaySummary(balanceReadings, {
    ready: historyReady, now: snapshotNow || nowMinute * MINUTE_MS,
    targetLow: insulinSettings.targetLow, targetHigh: insulinSettings.targetHigh,
    breakdownLow: targetRange.low, breakdownHigh: targetRange.high,
  }), [balanceReadings, historyReady, snapshotNow, nowMinute, insulinSettings.targetLow, insulinSettings.targetHigh, targetRange.low, targetRange.high]);
  const { percentage: comfortZonePercentage, breakdown: dailyTimeBreakdown, isGathering } = daySummary;

  const resolvedTrend = resolveHomeGlucoseTrend(latestGlucose, safeGlucoseReadings, snapshotNow ?? Date.now(), latestGlucose?.value < targetRange.low);

  const glucoseValue = latestGlucose?.value;
  const targetLow = targetRange.low;
  const targetHigh = targetRange.high;
  const glucoseColor = !glucoseValue ?
  GLUCOSE_STATUS_COLORS.inRange :
  glucoseValue < targetLow ?
  GLUCOSE_STATUS_COLORS.low :
  glucoseValue > targetHigh ?
  GLUCOSE_STATUS_COLORS.high :
  GLUCOSE_STATUS_COLORS.inRange;

  const inRange = glucoseValue == null ? null : glucoseValue >= targetLow && glucoseValue <= targetHigh;
  const glucoseReadingAgeMinutes = latestGlucose?.recorded_at ?
  Math.floor((Date.now() - new Date(latestGlucose.recorded_at).getTime()) / MINUTE_MS) :
  null;
  // When the latest reading is older than 15 minutes the in-range status is no
  // longer reassurance, so it falls back to a neutral label.
  const STALE_COMFORT_MINUTES = 15;
  const isCgmReading = ['dexcom', 'dexcom_share'].includes(latestGlucose?.source);
  const comfortLabelStale = glucoseReadingAgeMinutes != null &&
    (isCgmReading ? glucoseReadingAgeMinutes >= STALE_READING_MINUTES : glucoseReadingAgeMinutes > STALE_COMFORT_MINUTES);
  // Zone, direction, and note copy are all withheld whenever the data is old —
  // by the CGM stale flag or the 15-minute age gate — so nothing reads as
  // current when it isn't.
  const sourceTime = Date.parse(latestGlucose?.recorded_at);
  const statusCopyStale = liveReadingPending || liveReadingUnverified || isGlucoseStale || comfortLabelStale ||
    !Number.isFinite(sourceTime) || sourceTime > Date.now() || latestGlucose?.source === 'system';

  // The hero number rolls on exactly one trigger: a genuinely new reading, i.e.
  // a new record identity (its id, else its recorded_at). A re-render, a poll
  // returning the same measurement, a unit switch and a changed trend arrow all
  // swap instantly, and so do the saved and unavailable states. The ticker
  // itself never animates its first paint, and it snaps by itself whenever the
  // string length changes (99 → 100, or a switch to mmol/L).
  const heroTickerRef = useRef(null);
  const heroReadingKeyRef = useRef(null);
  const heroReadingState = glucoseReadingState(glucoseValue, latestGlucose?.value_qualifier);
  const heroNumberText = glucoseValue != null
    ? formatGlucoseReading(glucoseValue, latestGlucose?.value_qualifier)
    : "-";
  const heroReadingKey = latestGlucose?.id || latestGlucose?.recorded_at || null;
  useEffect(() => {
    const ticker = heroTickerRef.current;
    if (!ticker) return;
    const previousKey = heroReadingKeyRef.current;
    heroReadingKeyRef.current = heroReadingKey;
    const isNewReading = previousKey != null && heroReadingKey != null && previousKey !== heroReadingKey;
    // LOW and HIGH swap instantly: a word is not a digit rolling over.
    ticker.setValue(heroNumberText, isNewReading && !statusCopyStale && heroReadingState === null);
  }, [heroReadingKey, heroNumberText, statusCopyStale, heroReadingState]);

  const glucoseZone = getCurrentGlucoseZone(glucoseValue, targetLow, targetHigh, statusCopyStale);
  // The same resolved pair drives the icon, accessible label and zone line.
  const trend = statusCopyStale ? null : resolvedTrend;
  const rawDirection = trend?.word || null;
  const displayDirection =
  glucoseZone.zone === "urgentLow" ? null : rawDirection;
  const rangeCardLabel =
  displayDirection ? `${glucoseZone.label}, ${displayDirection}` : glucoseZone.label;
  const glucoseNote = getCurrentGlucoseNote(glucoseZone.zone, rawDirection, statusCopyStale);
  const rangeSparkColor =
  glucoseValue == null ?
  `${GLUCOSE_STATUS_COLORS.inRange}88` :
  glucoseValue < targetLow ?
  `${GLUCOSE_STATUS_COLORS.low}88` :
  glucoseValue > targetHigh ?
  `${GLUCOSE_STATUS_COLORS.high}88` :
  `${GLUCOSE_STATUS_COLORS.inRange}88`;
  const stackingAlertsEnabled =
  typeof window !== "undefined" && window.localStorage.getItem("stacking_alerts_enabled") !== "false";

  // Counts rapid/short-acting doses whose model still has a remainder. A dose
  // counts until its own endpoint, never dropping out early.
  const activeRapidCount = useMemo(() => {
    const now = Date.now();
    return safeDoses.filter((dose) => {
      if (!["Rapid-Acting", "Short-Acting"].includes(getInsulinCategory(dose.insulin_type))) return false;
      return getDoseIOB(dose, now) > 0;
    }).length;
  }, [safeDoses, nowMinute]);

  const glucoseStatus = (value) => {
    if (!value) return "No data";
    if (value < targetLow) return "Below comfort zone";
    if (value > targetHigh) return "Above comfort zone";
    return "In comfort zone";
  };



  const dexcomModel = useMemo(() => {
    try {
      return window.localStorage.getItem("cgm_model") || "G7";
    } catch {
      return "G7";
    }
  }, []);



  return (
    <div className="space-y-5">
      {/* 1. YOUR DAY CARD — Header + Current Glucose + Daily Balance */}
      <DashboardCard className="p-[18px]">
        {/* Card header — "Your day" + current date/time */}
        <div className="flex items-baseline justify-between">
          <h1 className="hdr">Today</h1>
          
        </div>

        <div className="section-label mt-5 flex items-center justify-between">
          <span>{statusCopyStale ? 'Saved Glucose' : 'Current Glucose'}</span>
          {liveReadingRefreshing && latestGlucose && <span className="normal-case tracking-normal font-normal">Refreshing…</span>}
        </div>
        <div className="relative min-h-[132px]" aria-busy={liveReadingRefreshing}>
          {liveReadingPending && !latestGlucose ? <LiveReadingPlaceholder /> : <div>
        {/* The reading rolls in the same ticker the Daily Flow mini hero uses:
            same component, same 500 ms and curve, same per-digit direction. It
            takes the anchor's own class and style, so the type is unchanged,
            and its per-digit width reservation means the unit and the trend
            arrow beside it never shift during a roll. */}
        <AnchorNumber
          valueNode={({ className, style }) => (
            <>
              {/* Spoken once, in full. The rolling layers are hidden from
                  assistive technology and carry no live region, so a screen
                  reader hears "119 mg/dL" rather than every frame. */}
              <span className="sr-only">
                {glucoseValue != null ? glucoseReadingSpoken(glucoseValue, latestGlucose?.value_qualifier) : heroNumberText}
              </span>
              {/* The anchor class and style sit on the ticker's own wrapper, so
                  the digits inherit the hero's type exactly. The zero-width
                  strut beside them only supplies the text baseline the wrapper
                  reports: the ticker's masked digit columns report their bottom
                  edge instead, and without this the unit and the trend arrow
                  would sit a descender lower than they do today. It draws
                  nothing and takes no width. */}
              <span className={className} style={style}>
                <GlucoseTicker
                  ref={heroTickerRef}
                  ariaHidden
                  initialValue={heroNumberText}
                  style={{ width: "3ch", minWidth: "3ch", justifyContent: "flex-end" }} />
                <span aria-hidden="true" style={{ display: "inline-block", lineHeight: 1 }}>{"\u200b"}</span>
              </span>
            </>
          )}
          unit={glucoseReadingUnit(glucoseValue, latestGlucose?.value_qualifier)}
          caption={statusCopyStale ? (latestGlucose ? 'Last known reading' : 'Reading unavailable') : rangeCardLabel}
          trendIcon={glucoseValue != null && resolvedTrend ? <TrendMark trend={resolvedTrend} /> : null}
          trendColor={inRange ? "#3f3830" : glucoseColor}
          subcaption={
          <span className="font-serif-italic" title={Number.isFinite(sourceTime) ? new Date(sourceTime).toLocaleString() : undefined}>{latestGlucose ? 'reading ' : ''}{(() => {
              if (!Number.isFinite(sourceTime) || sourceTime > Date.now()) return 'Time unavailable';
              const mins = Math.max(0, Math.round((nowMinute * MINUTE_MS - new Date(latestGlucose.recorded_at).getTime()) / 60000));
              if (mins < 1) return "just now";
              if (mins < 60) return `${mins}m ago`;
              return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
            })()}</span>
          } />
        {!liveReadingPending && refreshFreshness.showChecking &&
        <RefreshStatusLine mode="checking" />}
        {!liveReadingPending && !refreshFreshness.showChecking && refreshFreshness.showRefreshError &&
        <RefreshStatusLine
          mode="error"
          retrying={refreshState.status === "checking"}
          onRetry={() => { requestRefresh(true).catch(() => {}); }} />}
        {!liveReadingPending && !refreshFreshness.showChecking && !refreshFreshness.showRefreshError &&
        (refreshFreshness.showStaleWarning ?
        <StaleReadingBanner visible /> :
        !statusCopyStale && <CurrentGlucoseNote note={glucoseNote} tone={glucoseZone.zone} />
        )}
          </div>}
        </div>

        <DailyBalanceSection
          percentage={comfortZonePercentage}
          readingShare={daySummary.readingShare}
          breakdown={dailyTimeBreakdown}
          isGathering={isGathering}
          loading={!historyReady && historyLoading}
          unavailable={historyError || !historyReady && !historyLoading}
          coverage={daySummary.coverage}
          readings={daySummary.readings}
          targetLow={targetRange.low}
          targetHigh={targetRange.high} />
      </DashboardCard>

      {/* 2. YOUR FLOW CARD */}
      <DashboardCard className="overflow-hidden p-0">
        <div className="flex items-center justify-between px-[18px] pt-4">
          <h1 className="hdr">Daily <em>Flow</em></h1>
          <div id="daily-flow-controls" className="flex items-center gap-2" />
        </div>
        <div className="relative pt-3 my-3">
          <CardErrorBoundary>
            {isValidElement(graphSlot)
              ? cloneElement(graphSlot, { activeInsulinBreakdown })
              : graphSlot}
          </CardErrorBoundary>
        </div>
      </DashboardCard>

      {/* Connect prompt — below the Daily Flow graph */}
      {connectBanner &&
      <div className="pt-1">{connectBanner}</div>
      }

      {/* Right Now — at-a-glance combined IOB + Meal Review */}
      <RightNowView key={focusMealId ? location.key : 'right-now'} focusMealId={focusMealId} estimateAt={estimateAt}
        freshnessPending={false}
        resumeRevision={resumeRevision}
        currentStatusUnavailable={statusCopyStale || secondaryUnverified}
        totalUnits={activeUnits}
        breakdown={activeInsulinBreakdown}
        basalRegimenStatus={basalRegimenStatus}
        mealInsight={mealInsight}
        activeMeals={activeMeals}
        monitoringStatus={highProteinFatStatus}
        glucoseTrend={trend}
        glucoseReadings={safeGlucoseReadings}
        onEditDose={onEditDose ? (id) => {
          const dose = safeDoses.find((d) => d.id === id);
          if (dose) onEditDose({ type: "insulin", item: dose });
        } : null}
        onDeleteDose={onDeleteDose ? (id) => {
          const dose = safeDoses.find((d) => d.id === id);
          if (dose) onDeleteDose({ type: "insulin", item: dose });
        } : null}
        onAddLog={() => {
          if (typeof window !== "undefined") {
            window.dispatchEvent(new Event("stackd-open-log-menu"));
          }
        }} />
      
    </div>);


}