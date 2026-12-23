import type { IEventsApi } from "../../events/index.js";
import type { IWellnessApi } from "../../wellness/index.js";
import type { SportSetting } from "../../athlete/index.js";
import type { IPrescription } from "../../prescription/index.js";
import type { IAthleteAnchors } from "../../athlete-anchors/index.js";
import type { IntervalsEvent, WorkoutDoc } from "../../../types.js";
import { deriveLoad } from "./load.js";
import {
  DEFAULT_ATL_DAYS,
  DEFAULT_CTL_DAYS,
  RAMP_LOOKBACK_DAYS,
  eachDate,
  project,
  shiftDate,
  type TrajectoryDay,
} from "./trajectory.js";
import { mondayOf } from "../../../shared/dates.js";
import { dateRange } from "../../../shared/date-range.js";
import { formZone } from "../../../shared/form-zone.js";
import { strengthKind } from "../../../shared/strength-words.js";
import {
  EDGE_DAYS,
  readDayOrder,
  rideDemand,
  type SessionDemand,
} from "./day-order.js";
import type {
  ForecastBasis,
  ForecastFlag,
  ForecastOptions,
  ForecastResult,
  ForecastSession,
  ForecastWeek,
  ProposedSession,
} from "./types.js";

/**
 * Sports Intervals.icu assigns no training load to, and excludes from its own
 * projection. Every `WeightTraining` event and activity on the account carries
 * `icu_training_load: null`. The forecast does the same rather than inventing a
 * figure that would make every number diverge from the dashboard.
 */
const UNMODELLED_SPORTS = new Set(["WeightTraining"]);

/**
 * Calendar entries that are training. Everything else — notes, holidays,
 * sickness and injury spans, season markers — is a marker with no sport and no
 * load, and is not a session: costing one yields a phantom "underivable" entry
 * on its first day, and a null sport the output schema rejects.
 */
const SESSION_CATEGORIES = new Set<string>([
  "WORKOUT",
  "RACE_A",
  "RACE_B",
  "RACE_C",
]);

const STRENGTH_NOTE =
  "Strength sessions contribute no load, matching Intervals.icu, which assigns " +
  "none either. A block running two gym sessions a week is therefore " +
  "under-read on fatigue by this forecast — a stated limit, not a modelling claim.";

const FORM_ZONE_NOTE =
  "Form zones count modelled load only. Strength has none, so a day after " +
  "heavy lifting is likely more tiring than its zone suggests.";

export interface ForecastDeps {
  eventsApi: IEventsApi;
  wellnessApi: IWellnessApi;
  anchors: IAthleteAnchors;
  /** Reads each prescription into the steps its load is derived from. */
  prescription: IPrescription;
}

/**
 * A forecast window is a block, not a season. Long enough for a build block
 * and its taper; short enough that the day-by-day series stays readable — and
 * the model compounds, so a projection further out reflects the assumed
 * sessions more than the athlete.
 */
export const MAX_FORECAST_DAYS = 120;

export class TrainingLoadForecast {
  private deps: ForecastDeps;

  constructor(deps: ForecastDeps) {
    this.deps = deps;
  }

  async forecastTrainingLoad(
    options: ForecastOptions
  ): Promise<ForecastResult> {
    const { oldest, newest } = options;
    dateRange(oldest, newest, {
      maxDays: MAX_FORECAST_DAYS,
      why:
        "Forecast a block at a time — the model compounds, and a projection " +
        "four months out says more about the assumed sessions than about the athlete.",
    });

    // The seed is the last delivered day before the window — what the athlete
    // delivered, not the platform's projection onto planned work, which on a
    // day carrying both differs. Ramp needs a week of fitness behind that again.
    const seedDate = shiftDate(oldest, -1);
    const historyStart = shiftDate(seedDate, -RAMP_LOOKBACK_DAYS);

    const [athlete, events, wellness] = await Promise.all([
      this.deps.anchors.getAthleteAnchors(),
      this.deps.eventsApi.getEvents(
        shiftDate(oldest, -EDGE_DAYS),
        shiftDate(newest, EDGE_DAYS)
      ),
      this.deps.wellnessApi.getWellness(historyStart, seedDate),
    ]);

    const { cycling, ftp: athleteFtp, powerZones } = athlete;
    const ftp = options.ftp ?? athleteFtp;
    if (!ftp || ftp <= 0) {
      throw new Error(
        "No FTP available to resolve targets against — set one on the " +
          "athlete's cycling sport settings or pass one with the forecast."
      );
    }
    const anchors = { ftp, powerZones };

    const settingsCtl = numberOrNull(cycling, "ctl_days");
    const settingsAtl = numberOrNull(cycling, "atl_days");
    const constants = {
      ctlDays: settingsCtl ?? DEFAULT_CTL_DAYS,
      atlDays: settingsAtl ?? DEFAULT_ATL_DAYS,
    };

    const seedRecord = wellness.find((w) => w.id === seedDate);
    const seed =
      options.seed ??
      (seedRecord ? { ctl: seedRecord.ctl, atl: seedRecord.atl } : undefined);
    if (!seed) {
      throw new Error(
        `No delivered wellness record for ${seedDate} to seed from. Supply a ` +
          "starting fitness and fatigue instead."
      );
    }

    const sessions = this.assembleSessions(
      events,
      options.sessions ?? [],
      anchors,
      oldest,
      newest
    );

    const loadByDate = new Map<string, number>();
    for (const s of sessions) {
      loadByDate.set(s.date, (loadByDate.get(s.date) ?? 0) + s.load);
    }

    const dates = eachDate(oldest, newest);
    const days = project(
      seed,
      dates.map((date) => ({ date, load: loadByDate.get(date) ?? 0 })),
      constants,
      // Delivered fitness behind the window, so day one's ramp is measured
      // against what actually happened rather than being withheld for a week.
      wellness
        .map((w) => ({ date: w.id, ctl: w.ctl }))
        .concat({
          date: seedDate,
          ctl: seed.ctl,
        })
    );

    const basis: ForecastBasis = {
      ftp,
      ftpSource: options.ftp ? "caller-supplied" : "athlete-sport-settings",
      powerZones: anchors.powerZones,
      ctlDays: constants.ctlDays,
      atlDays: constants.atlDays,
      timeConstantsSource:
        settingsCtl !== null || settingsAtl !== null
          ? "athlete-sport-settings"
          : "platform-defaults",
      seedDate,
      seedSource: options.seed ? "caller-supplied" : "delivered-wellness",
      seedCtl: seed.ctl,
      seedAtl: seed.atl,
      historyDays: wellness.length,
    };

    const demands = this.assembleDemands(
      events,
      options.sessions ?? [],
      anchors
    );
    const order = readDayOrder({
      dates,
      demands,
      recoveryWeeks: options.recoveryWeeks,
    });

    return {
      oldest,
      newest,
      basis,
      days: days.map((d) => ({
        ...d,
        formZone: formZone(d.ctl, d.atl),
        label: order.labels.get(d.date)!,
      })),
      peakRollingRamp: peakRamp(days),
      flags: [...loadFlags(days, options.maxRollingRamp), ...order.flags],
      weeks: rollUpWeeks(days, sessions, seed.ctl, oldest, newest),
      sessions,
      notes: [
        STRENGTH_NOTE,
        FORM_ZONE_NOTE,
        ...undeclaredStrengthNote(demands, oldest, newest),
      ],
    };
  }

  /**
   * What each session asks of its day, for the day-order rules. Reaches past
   * the window by whatever the calendar read did, under the same overlay: a
   * proposed session replaces its date's planned work.
   */
  private assembleDemands(
    events: IntervalsEvent[],
    proposed: ProposedSession[],
    anchors: { ftp: number; powerZones: number[] | null }
  ): SessionDemand[] {
    const replaced = new Set(proposed.map((p) => p.date));
    const demand = (
      date: string,
      session: { type?: string | null; name?: string },
      source: WorkoutDoc | string | undefined
    ): SessionDemand =>
      UNMODELLED_SPORTS.has(session.type ?? "")
        ? {
            date,
            gym: strengthKind(session.name) ?? "undeclared",
            seconds: 0,
            workSeconds: 0,
            highSeconds: 0,
            unknownSeconds: 0,
          }
        : rideDemand(
            date,
            source ? this.deps.prescription.read(source, anchors) : undefined,
            anchors.ftp
          );

    return [
      ...events
        .filter((e) => SESSION_CATEGORIES.has(e.category))
        .map((e) => ({ e, date: e.start_date_local.slice(0, 10) }))
        .filter(({ date }) => !replaced.has(date))
        .map(({ e, date }) => ({
          ...demand(date, e, e.workout_doc ?? e.description),
          race: e.category !== "WORKOUT",
        })),
      // A load of 0 with no steps clears its date: the caller drafting a day off.
      ...proposed
        .filter(
          (p) =>
            p.load !== 0 || p.description || UNMODELLED_SPORTS.has(p.type ?? "")
        )
        .map((p) => demand(p.date, p, p.description)),
    ];
  }

  /**
   * Planned events across the window with the proposed sessions overlaid on
   * them by date. A date carrying a proposed session drops whatever the
   * calendar had for it — a replanned day is replanned, not doubled.
   */
  private assembleSessions(
    events: IntervalsEvent[],
    proposed: ProposedSession[],
    anchors: { ftp: number; powerZones: number[] | null },
    oldest: string,
    newest: string
  ): ForecastSession[] {
    const replaced = new Set(proposed.map((p) => p.date));

    const planned = events
      .filter((e) => SESSION_CATEGORIES.has(e.category))
      .map((e) => ({ event: e, date: e.start_date_local.slice(0, 10) }))
      .filter(
        ({ date }) => date >= oldest && date <= newest && !replaced.has(date)
      )
      .map(({ event, date }) => this.fromEvent(event, date, anchors));

    const overlaid = proposed
      .filter((p) => p.date >= oldest && p.date <= newest)
      .map((p) => this.fromProposed(p, anchors));

    return [...planned, ...overlaid].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  }

  private fromEvent(
    event: IntervalsEvent,
    date: string,
    anchors: { ftp: number; powerZones: number[] | null }
  ): ForecastSession {
    const base = {
      date,
      name: event.name,
      type: event.type ?? undefined,
      eventId: event.id,
      origin: "planned" as const,
      durationSeconds: event.moving_time ?? event.workout_doc?.duration,
    };

    if (UNMODELLED_SPORTS.has(event.type ?? "")) {
      return { ...base, load: 0, source: "unmodelled-strength" };
    }

    // The platform's own figure beats a reproduction of it, and it keeps the
    // forecast anchored to the dashboard the athlete reads.
    if (typeof event.icu_training_load === "number") {
      return { ...base, load: event.icu_training_load, source: "platform" };
    }

    const derived = this.derive(event.workout_doc, event.description, anchors);
    if (!derived) {
      return {
        ...base,
        load: 0,
        source: "underivable",
        note:
          "The platform assigned no load and the prescription could not be " +
          "resolved to watts, so this session contributes none.",
      };
    }
    return { ...base, ...derived };
  }

  private fromProposed(
    session: ProposedSession,
    anchors: { ftp: number; powerZones: number[] | null }
  ): ForecastSession {
    const base = {
      date: session.date,
      name: session.name,
      type: session.type ?? "Ride",
      origin: "proposed" as const,
    };

    if (UNMODELLED_SPORTS.has(session.type ?? "")) {
      return {
        ...base,
        load: 0,
        durationSeconds: session.durationSeconds,
        source: "unmodelled-strength",
      };
    }

    if (session.description) {
      const derived = this.derive(undefined, session.description, anchors);
      if (derived) return { ...base, ...derived };
      return {
        ...base,
        load: 0,
        durationSeconds: session.durationSeconds,
        source: "underivable",
        note:
          "No step in this prescription could be resolved to watts, so it " +
          "contributes no load. Give absolute watts, or supply a load figure.",
      };
    }

    if (typeof session.load === "number") {
      return {
        ...base,
        load: Math.round(session.load),
        durationSeconds: session.durationSeconds,
        source: "caller-supplied",
      };
    }

    return {
      ...base,
      load: 0,
      durationSeconds: session.durationSeconds,
      source: "underivable",
      note: "Session carries neither a workout description nor a load figure.",
    };
  }

  /**
   * Cost a prescription. Prefers the platform's own parsed document when the
   * event carries one, and falls back to parsing the text locally — which is
   * the whole point for a session that has never been written.
   */
  private derive(
    doc: WorkoutDoc | undefined,
    description: string | undefined,
    anchors: { ftp: number; powerZones: number[] | null }
  ):
    | Pick<
        ForecastSession,
        | "load"
        | "durationSeconds"
        | "source"
        | "normalizedPower"
        | "intensityFactor"
        | "gaps"
      >
    | undefined {
    const source = doc ?? description;
    if (!source) return undefined;

    const { steps } = this.deps.prescription.read(source, anchors);
    const derived = deriveLoad(steps, anchors.ftp);
    if (!derived) return undefined;

    return {
      // Rounded to the whole point the platform stores, and fed into the model
      // that way, so the forecast is a preview of the dashboard rather than a
      // parallel arithmetic that drifts from it by a fraction a day.
      load: Math.round(derived.load),
      durationSeconds: derived.durationSeconds,
      source: "local-parse",
      normalizedPower: derived.normalizedPower,
      intensityFactor: derived.intensityFactor,
      ...(derived.gaps.length > 0 ? { gaps: derived.gaps } : {}),
    };
  }
}

function peakRamp(days: TrajectoryDay[]): ForecastResult["peakRollingRamp"] {
  let peak: ForecastResult["peakRollingRamp"] = null;
  for (const { date, ramp } of days) {
    if (ramp !== undefined && (peak === null || ramp > peak.ramp)) {
      peak = { date, ramp };
    }
  }
  return peak;
}

function loadFlags(
  days: TrajectoryDay[],
  maxRollingRamp: number | undefined
): ForecastFlag[] {
  const flags: ForecastFlag[] = [];
  const highRisk = days.filter((d) => formZone(d.ctl, d.atl) === "high-risk");
  if (highRisk.length) {
    flags.push({
      rule: "high-risk-form",
      dates: highRisk.map((d) => d.date),
      detail: "Form in the high-risk zone (-30 or lower).",
    });
  }
  if (maxRollingRamp === undefined) return flags;
  const over = days.filter((d) => (d.ramp ?? -Infinity) > maxRollingRamp);
  if (over.length) {
    flags.push({
      rule: "rolling-ramp-over-limit",
      dates: over.map((d) => d.date),
      detail: `Rolling 7-day ramp over the limit of ${maxRollingRamp} CTL.`,
    });
  }
  return flags;
}

function undeclaredStrengthNote(
  demands: SessionDemand[],
  oldest: string,
  newest: string
): string[] {
  const dates = demands
    .filter(
      (d) => d.gym === "undeclared" && d.date >= oldest && d.date <= newest
    )
    .map((d) => d.date);
  if (!dates.length) return [];
  return [
    `Gym on ${dates.join(", ")}: the name declares neither heavy nor light, so ` +
      "high-intensity work the day after was not checked.",
  ];
}

/**
 * Weeks run Monday to Sunday, the frame the coaching layer plans in. A week the
 * window only partly covers is reported and flagged rather than dropped: its
 * load is real, its ramp is not comparable to a full week's.
 */
function rollUpWeeks(
  days: TrajectoryDay[],
  sessions: ForecastSession[],
  seedCtl: number,
  oldest: string,
  newest: string
): ForecastWeek[] {
  const durationByDate = new Map<string, number>();
  for (const s of sessions) {
    if (s.durationSeconds === undefined) continue;
    durationByDate.set(
      s.date,
      (durationByDate.get(s.date) ?? 0) + s.durationSeconds
    );
  }

  const weeks = new Map<string, TrajectoryDay[]>();
  for (const day of days) {
    const start = mondayOf(day.date);
    const bucket = weeks.get(start) ?? [];
    bucket.push(day);
    weeks.set(start, bucket);
  }

  let previousCtl = seedCtl;
  return [...weeks.entries()].map(([weekStart, bucket]) => {
    const ctlStart = previousCtl;
    const ctlEnd = bucket.at(-1)!.ctl;
    previousCtl = ctlEnd;
    const weekEnd = shiftDate(weekStart, 6);
    return {
      weekStart,
      weekEnd,
      load: bucket.reduce((sum, d) => sum + d.load, 0),
      durationSeconds: bucket.reduce(
        (sum, d) => sum + (durationByDate.get(d.date) ?? 0),
        0
      ),
      ctlStart,
      ctlEnd,
      ramp: ctlEnd - ctlStart,
      complete: weekStart >= oldest && weekEnd <= newest,
    };
  });
}

function numberOrNull(
  settings: SportSetting | undefined,
  key: string
): number | null {
  const value = settings?.[key];
  return typeof value === "number" && value > 0 ? value : null;
}
