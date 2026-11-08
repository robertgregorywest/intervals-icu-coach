import { MIDDLE_BAND_LOW_PCT_FTP } from "../../shared/middle-band.js";
import type { RenderAnchors } from "./render.js";
import { walk, type WorkoutTemplate } from "./template.js";

/**
 * **Easy steps** stay below the Middle band.
 *
 * A step whose label names it a warm-up, recovery, cool-down or endurance step
 * must render, at the anchors it is synced with, below the Middle band's floor
 * (76% FTP). A percentage of MAP that is easy for one rider is tempo for
 * another: at a low FTP:MAP ratio, 65% MAP is ~94% FTP. Checking the rendered
 * watts against FTP catches a template written for a typical ratio before it
 * reaches the head unit.
 *
 * Steps under a minute are exempt — the 15 s off of a 30/15 is part of the
 * rep, not recovery. Unlabelled steps are exempt: a progressive warm-up build
 * climbs through the band on purpose.
 */

const EASY_WORDS: ReadonlySet<string> = new Set([
  "warm",
  "warmup",
  "recovery",
  "rec",
  "off",
  "easy",
  "cool",
  "cooldown",
  "endurance",
]);

const MIN_EASY_SECONDS = 60;
const WATTS_RE = /^(\d+)w(?:-(\d+)w)?$/i;
const TIME_RE = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i;

export interface EasyStepBreach {
  seedId: string;
  label: string;
  /** The step's top target, in watts at the supplied anchors. */
  topWatts: number;
  /** The Middle band's floor at the supplied FTP. */
  ceilingWatts: number;
}

function isEasyLabel(label: string): boolean {
  return label
    .toLowerCase()
    .split(/[\s\-–(),]+/)
    .some((w) => EASY_WORDS.has(w));
}

/** Seconds for a time duration; a distance step (`2km`) always qualifies. */
function longEnough(duration: string): boolean {
  const m = duration.match(TIME_RE);
  if (!m) return true;
  const seconds =
    Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return seconds >= MIN_EASY_SECONDS;
}

/**
 * Every Easy step of `template` that would render at or above the Middle band
 * floor. Needs `ftpWatts`; an anchored step whose basis has no anchor is not
 * rendered by sync either, so it is not checked.
 */
export function easyStepBreaches(
  template: WorkoutTemplate,
  anchors: RenderAnchors
): EasyStepBreach[] {
  const ftp = anchors.ftpWatts;
  if (ftp === undefined) return [];
  const ceiling = (ftp * MIDDLE_BAND_LOW_PCT_FTP) / 100;
  const basisWatts =
    template.basis === "MAP"
      ? anchors.mapWatts
      : template.basis === "FTP"
        ? ftp
        : undefined;

  const breaches: EasyStepBreach[] = [];
  walk(template.steps, (step) => {
    if (!step.label || !isEasyLabel(step.label)) return;
    if (!longEnough(step.duration)) return;

    let top: number | undefined;
    if (step.anchored !== undefined) {
      if (basisWatts === undefined) return;
      const pct = Array.isArray(step.anchored)
        ? step.anchored[1]
        : step.anchored;
      top = (pct / 100) * basisWatts;
    } else if (step.target) {
      const w = step.target.match(WATTS_RE);
      if (w) top = Number(w[2] ?? w[1]);
    }
    if (top === undefined || top < ceiling) return;

    breaches.push({
      seedId: template.seedId,
      label: step.label,
      topWatts: Math.round(top),
      ceilingWatts: Math.round(ceiling),
    });
  });
  return breaches;
}

/** The sync warning for one breach, naming the fix. */
export function describeBreach(b: EasyStepBreach, ftpWatts: number): string {
  return (
    `${b.seedId}: easy step "${b.label}" tops out at ${b.topWatts} W, inside the middle band ` +
    `(from ${b.ceilingWatts} W at FTP ${ftpWatts}). Lower its percentage, or anchor the template on FTP.`
  );
}
