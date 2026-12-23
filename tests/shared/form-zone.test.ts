import { describe, it, expect } from "vitest";
import { formZone } from "../../src/shared/form-zone.js";

describe("formZone", () => {
  // Each boundary and the whole point inside it, from the platform's chart code.
  it.each([
    [80, 60, "transition"],
    [79, 60, "fresh"],
    [65, 60, "fresh"],
    [64, 60, "grey"],
    [51, 60, "grey"],
    [50, 60, "optimal"],
    [31, 60, "optimal"],
    [30, 60, "high-risk"],
  ])("puts fitness %d, fatigue %d in %s", (ctl, atl, zone) => {
    expect(formZone(ctl, atl)).toBe(zone);
  });

  it("rounds fitness and fatigue before subtracting, as the chart does", () => {
    // Unrounded form is -29.2; the chart shows 60 - 90 = -30.
    expect(formZone(60.4, 89.6)).toBe("high-risk");
  });
});
