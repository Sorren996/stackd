import { describe, it, expect } from "vitest";
import {
  formatGlucoseReading,
  glucoseReadingState,
  glucoseReadingUnit,
  glucoseReadingSpoken,
  glucosePlotValue,
  GLUCOSE_REPORTED_MIN,
  GLUCOSE_REPORTED_MAX,
} from "@/lib/glucoseUnits";

// Dexcom reports LOW below 40 and HIGH above 400. A reading must never be
// printed as a numeral outside that band, and the boundaries themselves are
// real measurements.

describe("glucoseReadingState", () => {
  it("treats everything strictly below 40 as LOW", () => {
    expect(glucoseReadingState(39)).toBe("low");
    expect(glucoseReadingState(19)).toBe("low");
    expect(glucoseReadingState(0)).toBe("low");
  });

  it("keeps 40 as a measurement", () => {
    expect(glucoseReadingState(40)).toBeNull();
  });

  it("keeps 400 as a measurement", () => {
    expect(glucoseReadingState(400)).toBeNull();
  });

  it("treats everything strictly above 400 as HIGH", () => {
    expect(glucoseReadingState(401)).toBe("high");
    expect(glucoseReadingState(450)).toBe("high");
  });

  it("lets a stored qualifier win over the number", () => {
    expect(glucoseReadingState(40, "low")).toBe("low");
    expect(glucoseReadingState(400, "high")).toBe("high");
  });
});

describe("formatGlucoseReading", () => {
  it("renders LOW and HIGH without a numeral", () => {
    expect(formatGlucoseReading(39)).toBe("LOW");
    expect(formatGlucoseReading(19)).toBe("LOW");
    expect(formatGlucoseReading(401)).toBe("HIGH");
  });

  it("renders the boundaries as their own number", () => {
    expect(formatGlucoseReading(40)).toBe("40");
    expect(formatGlucoseReading(400)).toBe("400");
  });

  it("renders an ordinary reading as today", () => {
    expect(formatGlucoseReading(133)).toBe("133");
    expect(formatGlucoseReading(133.4)).toBe("133");
  });

  it("honours the stored qualifier at the boundary", () => {
    expect(formatGlucoseReading(40, "low")).toBe("LOW");
    expect(formatGlucoseReading(400, "high")).toBe("HIGH");
  });
});

describe("glucoseReadingUnit", () => {
  it("carries no unit for LOW and HIGH", () => {
    expect(glucoseReadingUnit(39)).toBe("");
    expect(glucoseReadingUnit(401)).toBe("");
  });

  it("keeps the unit for a measurement", () => {
    expect(glucoseReadingUnit(133)).toBe("mg/dL");
    expect(glucoseReadingUnit(40)).toBe("mg/dL");
  });
});

describe("glucoseReadingSpoken", () => {
  it("names the boundary out loud", () => {
    expect(glucoseReadingSpoken(39)).toBe("below 40");
    expect(glucoseReadingSpoken(401)).toBe("above 400");
  });

  it("speaks a measurement with its unit", () => {
    expect(glucoseReadingSpoken(133)).toBe("133 mg/dL");
  });
});

describe("glucosePlotValue", () => {
  it("draws a reading on the boundary line, never past it", () => {
    expect(glucosePlotValue(39)).toBe(GLUCOSE_REPORTED_MIN);
    expect(glucosePlotValue(19)).toBe(GLUCOSE_REPORTED_MIN);
    expect(glucosePlotValue(401)).toBe(GLUCOSE_REPORTED_MAX);
  });

  it("leaves a measurement where it is", () => {
    expect(glucosePlotValue(133)).toBe(133);
    expect(glucosePlotValue(40)).toBe(40);
    expect(glucosePlotValue(400)).toBe(400);
  });
});