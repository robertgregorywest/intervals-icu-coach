import { describe, it, expect } from "vitest";
import { easyStepBreaches } from "../../../src/services/workout-library/easy-steps.js";
import { parseTemplate } from "../../../src/services/workout-library/template.js";

function template(basis: "MAP" | "FTP" | null, body: string) {
  return parseTemplate(
    [
      "---",
      "seedId: t",
      "name: t",
      "folder: f",
      "purpose: p",
      ...(basis ? [`basis: ${basis}`] : []),
      "---",
      "",
      body,
      "",
    ].join("\n"),
    "t.md"
  );
}

// FTP 286 → middle band from 217.36 W.
const ANCHORS = { mapWatts: 415, ftpWatts: 286 };

describe("easyStepBreaches", () => {
  it("flags a %MAP endurance step that renders inside the middle band", () => {
    const breaches = easyStepBreaches(
      template("MAP", "- Endurance 2h 50-65%"),
      ANCHORS
    );
    expect(breaches).toEqual([
      { seedId: "t", label: "Endurance", topWatts: 270, ceilingWatts: 217 },
    ]);
  });

  it("passes a step whose top sits just below the band floor", () => {
    expect(
      easyStepBreaches(template("FTP", "- Endurance 2h 56-75%"), ANCHORS)
    ).toEqual([]);
  });

  it("flags a step whose top lands exactly on the band floor", () => {
    expect(
      easyStepBreaches(template("FTP", "- Recovery 5m 76%"), ANCHORS)
    ).toHaveLength(1);
  });

  it("reads the top of a range, not its bottom", () => {
    expect(
      easyStepBreaches(template("FTP", "- Warm-up 10m 50-80%"), ANCHORS)
    ).toHaveLength(1);
  });

  it("recognises easy words anywhere in the label, hyphenated or not", () => {
    for (const label of ["Warm up", "Cool Down", "Series rec", "Off", "Easy"]) {
      expect(
        easyStepBreaches(template("FTP", `- ${label} 5m 90%`), ANCHORS),
        label
      ).toHaveLength(1);
    }
  });

  it("checks literal watts against the same floor", () => {
    expect(
      easyStepBreaches(template(null, "- Cooldown 10m 230w"), ANCHORS)
    ).toHaveLength(1);
    expect(
      easyStepBreaches(template(null, "- Cooldown 10m 160w-200w"), ANCHORS)
    ).toEqual([]);
  });

  it("checks steps inside repeat blocks", () => {
    expect(
      easyStepBreaches(
        template("MAP", "4x\n  - On 4m 85%\n  - Off 4m 60%"),
        ANCHORS
      )
    ).toHaveLength(1);
  });

  it("ignores work steps, unlabelled steps, sub-minute steps and zone targets", () => {
    const t = template(
      "FTP",
      [
        "- Tempo 20m 85%",
        "- 1m 105%",
        "- Off 15s 90%",
        "- Cooldown 10m Z1",
      ].join("\n")
    );
    expect(easyStepBreaches(t, ANCHORS)).toEqual([]);
  });

  it("checks nothing without an FTP, and skips anchored steps whose basis is missing", () => {
    const t = template("MAP", "- Endurance 2h 65%");
    expect(easyStepBreaches(t, { mapWatts: 415 })).toEqual([]);
    expect(easyStepBreaches(t, { ftpWatts: 286 })).toEqual([]);
  });
});
