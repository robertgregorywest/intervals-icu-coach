import type { Prescription } from "../../prescription/index.js";
import { middleBandBounds } from "../../../shared/middle-band.js";
import { mondayOf, shiftDate } from "../../../shared/dates.js";
import type { DayLabel, ForecastFlag } from "./types.js";

/**
 * The coaching philosophy's day-order principles, read off a planned week.
 * The definitions of hard, moderate, easy and off are the philosophy's
 * (`coaching-philosophy/structure.md`); a change there is a change here.
 */

/** Planned time at or above the middle band's floor that makes a day hard. */
const HARD_SECONDS = 10 * 60;
/**
 * Planned time above the middle band that makes a day high intensity, and so
 * hard. Long enough that a 3-min submaximal test or a set of 8 s sprints does
 * not count, short enough that 6 × 1 min at MAP does.
 */
const HIGH_INTENSITY_SECONDS = 5 * 60;
/** A ride this long is no light day, whatever its intensity. */
const LONG_RIDE_SECONDS = 150 * 60;
/** Hard days in a row the philosophy allows. */
const MAX_HARD_RUN = 2;

/**
 * Days read either side of the window, so a sequence crossing its edge is
 * seen: a run of three hard days can start two days before the first.
 */
export const EDGE_DAYS = MAX_HARD_RUN;

/** What one session asks of the day it sits on. */
export interface SessionDemand {
  date: string;
  gym?: "heavy" | "light" | "undeclared";
  race?: boolean;
  seconds: number;
  /** Seconds planned at or above the middle band's floor. */
  workSeconds: number;
  /** Seconds planned above the middle band. */
  highSeconds: number;
  /** Seconds with no readable target: work, for all the plan says. */
  unknownSeconds: number;
}

/** Reads a ride's steps by intensity, whatever their labels declare. */
export function rideDemand(
  date: string,
  prescription: Prescription | undefined,
  ftp: number
): SessionDemand {
  const demand: SessionDemand = {
    date,
    seconds: prescription?.totalSeconds ?? 0,
    workSeconds: 0,
    highSeconds: 0,
    unknownSeconds: 0,
  };
  if (!prescription?.steps.length || prescription.discarded.length > 0) {
    demand.unknownSeconds = Infinity;
  }
  const { lowW, highW } = middleBandBounds(ftp);
  for (const step of prescription?.steps ?? []) {
    if (!step.durationSeconds || step.midpointWatts === undefined) {
      demand.unknownSeconds += step.durationSeconds || Infinity;
      continue;
    }
    if (step.midpointWatts >= lowW) demand.workSeconds += step.durationSeconds;
    if (step.midpointWatts > highW) demand.highSeconds += step.durationSeconds;
  }
  return demand;
}

function total(
  sessions: SessionDemand[],
  key: "seconds" | "workSeconds" | "highSeconds" | "unknownSeconds"
): number {
  return sessions.reduce((sum, s) => sum + s[key], 0);
}

function isHighIntensity(sessions: SessionDemand[]): boolean {
  return (
    sessions.some((s) => s.race) ||
    total(sessions, "highSeconds") >= HIGH_INTENSITY_SECONDS
  );
}

export function labelDay(sessions: SessionDemand[]): DayLabel {
  if (sessions.length === 0) return "off";
  const work = total(sessions, "workSeconds");
  if (
    sessions.some((s) => s.gym) ||
    isHighIntensity(sessions) ||
    work >= HARD_SECONDS
  ) {
    return "hard";
  }
  // Unreadable time that could make the day hard leaves it unlabelled: calling
  // it easy would be a guess.
  if (work + total(sessions, "unknownSeconds") >= HARD_SECONDS) {
    return "unclassified";
  }
  return total(sessions, "seconds") >= LONG_RIDE_SECONDS ? "moderate" : "easy";
}

export interface DayOrderInput {
  /** The window, in date order. */
  dates: string[];
  /** Sessions in the window and up to `EDGE_DAYS` either side. */
  demands: SessionDemand[];
  /** Any date in each recovery or taper week, where the order rules rest. */
  recoveryWeeks?: string[];
}

export function readDayOrder({
  dates,
  demands,
  recoveryWeeks = [],
}: DayOrderInput): { labels: Map<string, DayLabel>; flags: ForecastFlag[] } {
  const byDate = new Map<string, SessionDemand[]>();
  for (const d of demands) {
    byDate.set(d.date, [...(byDate.get(d.date) ?? []), d]);
  }
  const on = (date: string) => byDate.get(date) ?? [];

  const inWindow = new Set(dates);
  const edge = Array.from({ length: EDGE_DAYS }, (_, i) => i + 1);
  const span = [
    ...edge.map((n) => shiftDate(dates[0]!, -n)).reverse(),
    ...dates,
    ...edge.map((n) => shiftDate(dates.at(-1)!, n)),
  ];
  const labels = new Map<string, DayLabel>(
    span.map((date) => [
      date,
      // An empty day outside the window may just not be planned yet.
      !inWindow.has(date) && on(date).length === 0
        ? "unclassified"
        : labelDay(on(date)),
    ])
  );

  const resting = new Set(recoveryWeeks.map(mondayOf));
  const isLoadWeek = (date: string) => !resting.has(mondayOf(date));
  const isLight = (date: string) =>
    labels.get(date) === "easy" || labels.get(date) === "off";

  const flags: ForecastFlag[] = [];
  const flag = (rule: ForecastFlag["rule"], at: string[], detail: string) => {
    if (at.some((date) => inWindow.has(date))) {
      flags.push({ rule, dates: at, detail });
    }
  };

  for (const run of runs(
    span,
    (d) => isLoadWeek(d) && labels.get(d) === "hard"
  )) {
    if (run.length > MAX_HARD_RUN) {
      flag(
        "hard-days-in-a-row",
        run,
        `${run.length} hard days in a row; the limit is ${MAX_HARD_RUN}.`
      );
    }
  }
  for (const run of runs(span, (d) => isLoadWeek(d) && isLight(d))) {
    if (run.length > 1) {
      flag(
        "light-days-in-a-row",
        run,
        `${run.length} light days (easy or off) in a row.`
      );
    }
  }

  span.slice(1).forEach((date, i) => {
    const before = span[i]!;
    const pair = [before, date];
    const loadWeeks = pair.every(isLoadWeek);
    if (
      loadWeeks &&
      labels.get(before) === "easy" &&
      labels.get(date) === "off"
    ) {
      flag(
        "easy-day-before-day-off",
        pair,
        "An easy day directly before a day off; a day off follows the hardest day available."
      );
    }
    if (loadWeeks && pair.every((d) => on(d).some((s) => s.gym))) {
      flag(
        "gym-sessions-under-48h",
        pair,
        "Gym sessions on consecutive days, under 48 h apart (judged by date)."
      );
    }
    // An execution rule, not a load-week principle: it holds in every week.
    if (
      on(before).some((s) => s.gym === "heavy") &&
      isHighIntensity(on(date))
    ) {
      flag(
        "high-intensity-after-heavy-strength",
        pair,
        "High-intensity work the day after heavy strength."
      );
    }
  });
  for (const date of dates) {
    if (isLoadWeek(date) && on(date).filter((s) => s.gym).length > 1) {
      flag("gym-sessions-under-48h", [date], "Two gym sessions on one day.");
    }
  }

  return {
    labels,
    flags: flags.sort((a, b) => a.dates[0]!.localeCompare(b.dates[0]!)),
  };
}

/** Maximal stretches of consecutive dates that pass `test`. */
function runs(dates: string[], test: (date: string) => boolean): string[][] {
  const out: string[][] = [];
  let open: string[] = [];
  for (const date of dates) {
    if (test(date)) {
      open.push(date);
      continue;
    }
    if (open.length) out.push(open);
    open = [];
  }
  if (open.length) out.push(open);
  return out;
}
