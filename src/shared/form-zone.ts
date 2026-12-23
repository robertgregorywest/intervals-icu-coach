import { round } from "./round.js";

/**
 * The **Form zone** a day's fitness and fatigue put it in, as Intervals.icu's
 * fitness chart names it. Shared so today's status and a planned day are read
 * against one set of boundaries.
 *
 * The edges and the rounding are the platform's own, read from its web app on
 * 2026-12-23 (`calcForm` and `calcFormClass`): each boundary belongs to the
 * zone further from zero, and form is taken between fitness and fatigue each
 * rounded to a whole point. So a zone can sit up to a point either side of the
 * unrounded TSB beside it — agreeing with the chart is worth more than that.
 */

export const FORM_ZONES = [
  "transition",
  "fresh",
  "grey",
  "optimal",
  "high-risk",
] as const;

export type FormZone = (typeof FORM_ZONES)[number];

export function formZone(ctl: number, atl: number): FormZone {
  const form = round(ctl, 0) - round(atl, 0);
  if (form <= -30) return "high-risk";
  if (form <= -10) return "optimal";
  if (form >= 20) return "transition";
  if (form >= 5) return "fresh";
  return "grey";
}
