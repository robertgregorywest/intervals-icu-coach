import { describe, it, expect } from "vitest";
import { loadTemplates } from "../../../src/services/workout-library/loader.js";
import { renderDescription } from "../../../src/services/workout-library/render.js";
import { easyStepBreaches } from "../../../src/services/workout-library/easy-steps.js";

/**
 * Anchors are fixed, not the athlete's live MAP/FTP: the snapshot pins what the
 * renderer does, not what today's fitness happens to be.
 */
const MAP_WATTS = 415;
const FTP_WATTS = 290;

const templates = loadTemplates();

describe("shipped templates", () => {
  it("all parse", () => {
    expect(templates.length).toBeGreaterThan(0);
  });

  it("every template has a purpose", () => {
    for (const t of templates) {
      expect(t.purpose.trim(), `${t.seedId} purpose`).not.toBe("");
    }
  });

  it("seedIds are unique", () => {
    const ids = templates.map((t) => t.seedId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every anchored template declares a basis", () => {
    for (const t of templates) {
      const steps = JSON.stringify(t.steps);
      const anchored =
        steps.includes('"anchored"') || steps.includes('"ladder"');
      expect(Boolean(t.basis), `${t.seedId} basis`).toBe(anchored);
    }
  });
});

/**
 * Easy steps must stay below the middle band at any plausible FTP:MAP ratio.
 * 0.68 is below this athlete's lowest on record (~0.69, a top-heavy pursuiter);
 * 0.85 is a diesel. A %MAP warm-up or endurance band that is easy at a typical
 * ratio is tempo at a low one — this is the check that would have caught the
 * 50–65% MAP Z2 band rendering at 94% FTP.
 */
describe("easy steps", () => {
  for (const ratio of [0.68, 0.75, 0.85]) {
    it(`stay below the middle band at FTP:MAP ${ratio}`, () => {
      const anchors = {
        mapWatts: MAP_WATTS,
        ftpWatts: Math.round(MAP_WATTS * ratio),
      };
      const breaches = templates.flatMap((t) => easyStepBreaches(t, anchors));
      expect(breaches).toEqual([]);
    });
  }
});

/**
 * The full description of every template, exactly as `sync_workout_library`
 * will write it to Intervals.icu.
 *
 * This guards the renderer: edit render/parse/template code and any unintended
 * change to a shipped workout shows up here across every template at once. It
 * is deliberately regenerable — when you edit a template on purpose, run
 * `npm test -- -u` and the diff in the committed snapshot becomes the review
 * artifact for the session you'll actually ride.
 */
describe("rendered descriptions", () => {
  it("match the committed snapshot", async () => {
    const rendered = templates
      .map((t) =>
        [
          "=".repeat(72),
          `seedId: ${t.seedId}`,
          `name:   ${t.name}`,
          `folder: ${t.folder}`,
          `basis:  ${t.basis ? `${t.basis} @ ${t.basis === "MAP" ? MAP_WATTS : FTP_WATTS}w` : "(none)"}`,
          `type:   ${t.type}`,
          "-".repeat(72),
          renderDescription(t, { mapWatts: MAP_WATTS, ftpWatts: FTP_WATTS }),
        ].join("\n")
      )
      .join("\n\n");

    await expect(
      `# Rendered at MAP=${MAP_WATTS}W FTP=${FTP_WATTS}W\n\n${rendered}\n`
    ).toMatchFileSnapshot("../../fixtures/rendered-templates.txt");
  });
});
