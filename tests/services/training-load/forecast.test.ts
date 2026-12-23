import { describe, it, expect, vi } from "vitest";
import { createPrescription } from "../../../src/services/prescription/index.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HttpClient } from "../../../src/client.js";
import { createEventsApi } from "../../../src/services/events/index.js";
import { createWellnessApi } from "../../../src/services/wellness/index.js";
import { createAthleteApi } from "../../../src/services/athlete/index.js";
import {
  MAX_FORECAST_DAYS,
  createTrainingLoad,
} from "../../../src/services/training-load/index.js";
import type {
  ForecastOptions,
  ProposedSession,
} from "../../../src/services/training-load/index.js";
import { createAthleteAnchors } from "../../../src/services/athlete-anchors/index.js";
import { createMap } from "../../../src/services/map/index.js";
import type { IActivitiesApi } from "../../../src/services/activities/index.js";
import type { IPowerCurvesApi } from "../../../src/services/power-curves/index.js";
import { forecastTrainingLoadTool } from "../../../src/tools/training-load-forecast.js";
import { createWorkoutParser } from "../../../src/services/workout-parser/index.js";

const FIXTURE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        "../../fixtures/training-load-forecast/wellness.json",
        import.meta.url
      )
    ),
    "utf8"
  )
) as {
  harvest: {
    ftp: number;
    timeConstants: { ctlDays: number | null; atlDays: number | null };
  };
  records: Array<{ date: string; ctl: number; atl: number; ctlLoad: number }>;
  events: Array<Record<string, unknown>>;
};

const config = {
  apiKey: "test-api-key",
  athleteId: "i12345",
  baseUrl: "https://intervals.icu",
};

const SPORT_SETTINGS = [
  {
    types: ["Ride", "VirtualRide", "TrackRide"],
    ftp: FIXTURE.harvest.ftp,
    power_zones: [55, 75, 90, 105, 120, 150, 999],
    ctl_days: FIXTURE.harvest.timeConstants.ctlDays,
    atl_days: FIXTURE.harvest.timeConstants.atlDays,
  },
];

/** The window the forecast covers in these tests: a full Monday-to-Sunday week. */
const OLDEST = "2026-08-10";
const NEWEST = "2026-08-16";

interface StubOptions {
  events?: unknown[];
  wellness?: unknown[];
  sportSettings?: unknown;
}

function build(stub: StubOptions = {}) {
  const wellness =
    stub.wellness ??
    FIXTURE.records.map((r) => ({
      id: r.date,
      ctl: r.ctl,
      atl: r.atl,
      ctlLoad: r.ctlLoad,
    }));
  const events = stub.events ?? [];

  const fetchFn = vi.fn(async (url: string, _init?: RequestInit) => {
    const body = /\/wellness\?/.test(url)
      ? (wellness as unknown[]).filter((w) => {
          const record = w as { id: string };
          const [, oldest] = /oldest=([\d-]+)/.exec(url)!;
          const [, newest] = /newest=([\d-]+)/.exec(url)!;
          return record.id >= oldest && record.id <= newest;
        })
      : /\/events\?/.test(url)
        ? events
        : {
            id: config.athleteId,
            sportSettings: stub.sportSettings ?? SPORT_SETTINGS,
          };
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/json" }),
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    } as unknown as Response;
  });

  const httpClient = new HttpClient(config, fetchFn as never);
  const service = createTrainingLoad({
    activitiesApi: {} as IActivitiesApi,
    eventsApi: createEventsApi(httpClient, config.athleteId),
    wellnessApi: createWellnessApi(httpClient, config.athleteId),
    anchors: createAthleteAnchors({
      athleteApi: createAthleteApi(httpClient, config.athleteId),
      map: createMap({ activitiesApi: {} as IActivitiesApi }),
      powerCurvesApi: {} as IPowerCurvesApi,
      today: () => "2026-09-06",
    }),
    prescription: createPrescription({ workoutParser: createWorkoutParser() }),
    today: () => "2026-09-06",
  });
  return { service, fetchFn };
}

function run(options: Partial<ForecastOptions> = {}, stub: StubOptions = {}) {
  const { service, fetchFn } = build(stub);
  return service
    .forecast({ oldest: OLDEST, newest: NEWEST, ...options })
    .then((result) => ({ result, fetchFn }));
}

const ride = (
  date: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> => ({
  id: 1,
  category: "WORKOUT",
  type: "Ride",
  name: "Session",
  start_date_local: `${date}T00:00:00`,
  description: "- 60m 200w",
  ...extra,
});

/** A calendar marker as Intervals.icu returns it: a span, no sport, no load. */
const marker = (
  category: string,
  name: string,
  start: string,
  end: string
): Record<string, unknown> => ({
  id: 2,
  category,
  type: null,
  name,
  start_date_local: `${start}T00:00:00`,
  end_date_local: `${end}T00:00:00`,
  description: null,
  icu_training_load: null,
  moving_time: null,
});

describe("forecast — deriving a session's load", () => {
  it("costs a proposed session from its own workout text", async () => {
    const { result } = await run({
      sessions: [
        { date: "2026-08-12", description: "- 60m 200w", name: "Steady hour" },
      ],
    });
    const session = result.sessions.find((s) => s.date === "2026-08-12")!;
    expect(session.source).toBe("local-parse");
    expect(session.normalizedPower).toBeCloseTo(200, 6);
    // IF 200/286 = 0.6993; 0.6993² × 1h × 100 = 48.9, stored as the whole
    // point the platform would store.
    expect(session.load).toBe(49);
    expect(session.durationSeconds).toBe(3600);
  });

  it("resolves a zone target against the athlete's FTP power zones", async () => {
    const { result } = await run({
      sessions: [{ date: "2026-08-12", description: "- 60m Z2" }],
    });
    // The platform returned 186 W for Z2 at FTP 286, captured in the zone fixture.
    expect(
      result.sessions.find((s) => s.date === "2026-08-12")!.normalizedPower
    ).toBeCloseTo(186, 6);
  });

  it("reports a session it cannot resolve as underivable, not as zero", async () => {
    const { result } = await run(
      { sessions: [{ date: "2026-08-12", description: "- 60m Z2 HR" }] },
      { sportSettings: [{ types: ["Ride"], ftp: 286, power_zones: null }] }
    );
    const session = result.sessions.find((s) => s.date === "2026-08-12")!;
    expect(session.source).toBe("underivable");
    expect(session.load).toBe(0);
    expect(session.note).toMatch(/resolved to watts/i);
  });

  it("takes a caller-supplied load for a session with no shape yet", async () => {
    const { result } = await run({
      sessions: [
        {
          date: "2026-08-15",
          name: "Club run",
          load: 180,
          durationSeconds: 10_800,
        },
      ],
    });
    const session = result.sessions.find((s) => s.date === "2026-08-15")!;
    expect(session).toMatchObject({ source: "caller-supplied", load: 180 });
  });
});

describe("forecast — merging with the calendar", () => {
  it("keeps planned work on a date nothing is proposed for", async () => {
    const { result } = await run(
      {},
      { events: [ride("2026-08-11", { icu_training_load: 90 })] }
    );
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({
      origin: "planned",
      source: "platform",
      load: 90,
    });
  });

  it("replaces the planned work on a date a session is proposed for", async () => {
    const { result } = await run(
      {
        sessions: [
          { date: "2026-08-11", description: "- 30m 150w", name: "Easier" },
        ],
      },
      { events: [ride("2026-08-11", { icu_training_load: 90 })] }
    );
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({
      origin: "proposed",
      name: "Easier",
    });
    expect(result.sessions[0].load).toBeLessThan(90);
  });

  it("prefers the platform's own load on a written session over re-deriving it", async () => {
    // The description would derive ~48.9. The platform says 90. The platform wins:
    // its figure is what the athlete's dashboard shows.
    const { result } = await run(
      {},
      { events: [ride("2026-08-11", { icu_training_load: 90 })] }
    );
    expect(result.sessions[0].load).toBe(90);
    expect(result.sessions[0].normalizedPower).toBeUndefined();
  });

  it("derives a planned session the platform gave no load", async () => {
    const { result } = await run(
      {},
      { events: [ride("2026-08-11", { icu_training_load: undefined })] }
    );
    expect(result.sessions[0].source).toBe("local-parse");
    expect(result.sessions[0].load).toBe(49);
  });

  it("ignores calendar notes, which are not sessions", async () => {
    const { result } = await run(
      {},
      {
        events: [
          {
            id: 9,
            category: "NOTE",
            type: null,
            name: "Travel",
            start_date_local: "2026-08-11T00:00:00",
            description: "",
          },
        ],
      }
    );
    expect(result.sessions).toHaveLength(0);
  });

  it("ignores a holiday, which spans days and carries no sport", async () => {
    const { result } = await run(
      {},
      { events: [marker("HOLIDAY", "Japan trip", "2026-08-11", "2026-08-14")] }
    );
    expect(result.sessions).toHaveLength(0);
    expect(result.days.every((d) => d.load === 0)).toBe(true);
  });

  it.each(["SICK", "INJURED", "SEASON_START"])(
    "ignores a %s marker, which is not a session",
    async (category) => {
      const { result } = await run(
        {},
        { events: [marker(category, "Marker", "2026-08-11", "2026-08-12")] }
      );
      expect(result.sessions).toHaveLength(0);
    }
  );

  it("keeps the sessions around a holiday and leaves its days empty", async () => {
    const { result } = await run(
      {},
      {
        events: [
          ride("2026-08-10", { icu_training_load: 70 }),
          marker("HOLIDAY", "Japan trip", "2026-08-11", "2026-08-14"),
          ride("2026-08-14", { icu_training_load: 50 }),
        ],
      }
    );
    expect(result.sessions.map((s) => s.date)).toEqual([
      "2026-08-10",
      "2026-08-14",
    ]);
    const loads = result.days.map((d) => d.load);
    expect(loads.slice(0, 5)).toEqual([70, 0, 0, 0, 50]);
  });

  it("returns a payload the tool's output schema accepts when a holiday is on the calendar", async () => {
    const { result } = await run(
      {},
      { events: [marker("HOLIDAY", "Japan trip", "2026-08-11", "2026-08-14")] }
    );
    const payload = JSON.parse(JSON.stringify(result));
    expect(() =>
      forecastTrainingLoadTool.outputSchema.parse(payload)
    ).not.toThrow();
  });

  it("counts a race with no sport set, leaving its type out", async () => {
    const { result } = await run(
      {},
      {
        events: [
          ride("2026-08-11", {
            category: "RACE_B",
            type: null,
            icu_training_load: 90,
          }),
        ],
      }
    );
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].load).toBe(90);
    expect(result.sessions[0].type).toBeUndefined();
  });

  it("ignores work outside the window", async () => {
    const { result } = await run({
      sessions: [{ date: "2026-09-01", load: 200 }],
    });
    expect(result.sessions).toHaveLength(0);
  });
});

describe("forecast — what the platform does not model", () => {
  it("gives a strength session no load and says so", async () => {
    const { result } = await run(
      {},
      {
        events: [
          ride("2026-08-11", {
            type: "WeightTraining",
            icu_training_load: undefined,
            description: "",
          }),
        ],
      }
    );
    expect(result.sessions[0]).toMatchObject({
      source: "unmodelled-strength",
      load: 0,
    });
    expect(result.notes.join(" ")).toMatch(/strength/i);
  });

  it("excludes a proposed strength session too", async () => {
    const { result } = await run({
      sessions: [{ date: "2026-08-11", type: "WeightTraining", load: 60 }],
    });
    expect(result.sessions[0]).toMatchObject({
      source: "unmodelled-strength",
      load: 0,
    });
  });
});

describe("forecast — the trajectory and its roll-up", () => {
  it("carries a day for every date in the window", async () => {
    const { result } = await run();
    expect(result.days.map((d) => d.date)).toEqual([
      "2026-08-10",
      "2026-08-11",
      "2026-08-12",
      "2026-08-13",
      "2026-08-14",
      "2026-08-15",
      "2026-08-16",
    ]);
    for (const day of result.days) {
      expect(day.tsb).toBeCloseTo(day.ctl - day.atl, 9);
    }
  });

  it("seeds from the delivered record for the day before the window", async () => {
    const { result } = await run();
    const seed = FIXTURE.records.find((r) => r.date === "2026-08-09")!;
    expect(result.basis.seedDate).toBe("2026-08-09");
    expect(result.basis.seedSource).toBe("delivered-wellness");
    expect(result.basis.seedCtl).toBeCloseTo(seed.ctl, 6);
    expect(result.basis.seedAtl).toBeCloseTo(seed.atl, 6);
  });

  it("uses a caller-supplied seed and records that it was supplied", async () => {
    const { result } = await run({ seed: { ctl: 40, atl: 30 } });
    expect(result.basis).toMatchObject({
      seedSource: "caller-supplied",
      seedCtl: 40,
      seedAtl: 30,
    });
    // A rest week from CTL 40 decays toward zero, not toward the delivered 54.
    expect(result.days[0].ctl).toBeLessThan(40);
  });

  it("defines ramp on the first day of the window from delivered history", async () => {
    const { result } = await run();
    expect(result.days[0].ramp).toBeDefined();
    expect(result.basis.historyDays).toBeGreaterThanOrEqual(7);
  });

  it("rolls the week up to its load, its duration and its fitness change", async () => {
    const { result } = await run({
      sessions: [
        { date: "2026-08-11", load: 100, durationSeconds: 3600 },
        { date: "2026-08-13", load: 60, durationSeconds: 1800 },
      ],
    });
    expect(result.weeks).toHaveLength(1);
    expect(result.weeks[0]).toMatchObject({
      weekStart: "2026-08-10",
      weekEnd: "2026-08-16",
      load: 160,
      durationSeconds: 5400,
      complete: true,
    });
    expect(result.weeks[0].ramp).toBeCloseTo(
      result.weeks[0].ctlEnd - result.weeks[0].ctlStart,
      9
    );
  });

  it("flags a week the window only partly covers", async () => {
    const { result } = await run({
      oldest: "2026-08-12",
      newest: "2026-08-16",
    });
    expect(result.weeks[0].complete).toBe(false);
  });

  it("splits a multi-week window at the Monday", async () => {
    const { result } = await run({
      oldest: "2026-08-10",
      newest: "2026-08-20",
    });
    expect(result.weeks.map((w) => w.weekStart)).toEqual([
      "2026-08-10",
      "2026-08-17",
    ]);
  });
});

describe("forecast — the basis it states", () => {
  it("names the threshold, the time constants and their origin", async () => {
    const { result } = await run();
    expect(result.basis).toMatchObject({
      ftp: FIXTURE.harvest.ftp,
      ftpSource: "athlete-sport-settings",
      ctlDays: 42,
      atlDays: 7,
      timeConstantsSource: "platform-defaults",
    });
  });

  it("reads the athlete's own time constants when they are set", async () => {
    const { result } = await run(
      {},
      {
        sportSettings: [
          {
            types: ["Ride"],
            ftp: 286,
            power_zones: null,
            ctl_days: 30,
            atl_days: 5,
          },
        ],
      }
    );
    expect(result.basis).toMatchObject({
      ctlDays: 30,
      atlDays: 5,
      timeConstantsSource: "athlete-sport-settings",
    });
  });

  it("names a caller-supplied threshold as such", async () => {
    const { result } = await run({ ftp: 300 });
    expect(result.basis).toMatchObject({
      ftp: 300,
      ftpSource: "caller-supplied",
    });
  });
});

describe("forecast — refusals and read-only behaviour", () => {
  it("writes nothing to Intervals.icu", async () => {
    const { fetchFn } = await run({
      sessions: [{ date: "2026-08-12", description: "- 60m 200w" }],
    });
    for (const call of fetchFn.mock.calls) {
      expect(call[1]?.method ?? "GET").toBe("GET");
    }
  });

  it("refuses a backwards window rather than returning an empty one", async () => {
    const { service } = build();
    await expect(
      service.forecast({
        oldest: "2026-08-16",
        newest: "2026-08-10",
      })
    ).rejects.toThrow(/ends before it starts/);
  });

  it("accepts a window exactly at the cap", async () => {
    const newest = new Date(`${OLDEST}T00:00:00Z`);
    newest.setUTCDate(newest.getUTCDate() + MAX_FORECAST_DAYS - 1);
    const { result } = await run({
      newest: newest.toISOString().slice(0, 10),
    });
    expect(result.days).toHaveLength(MAX_FORECAST_DAYS);
  });

  it("refuses a window past the cap rather than truncating it", async () => {
    const { service, fetchFn } = build();
    const newest = new Date(`${OLDEST}T00:00:00Z`);
    newest.setUTCDate(newest.getUTCDate() + MAX_FORECAST_DAYS);
    await expect(
      service.forecast({
        oldest: OLDEST,
        newest: newest.toISOString().slice(0, 10),
      })
    ).rejects.toThrow(
      new RegExp(
        `spans ${MAX_FORECAST_DAYS + 1} days, over the ${MAX_FORECAST_DAYS}-day maximum.*model compounds`
      )
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("refuses rather than guessing when there is no seed to start from", async () => {
    const { service } = build({ wellness: [] });
    await expect(
      service.forecast({ oldest: OLDEST, newest: NEWEST })
    ).rejects.toThrow(/wellness record/i);
  });

  it("refuses rather than guessing when no threshold is available", async () => {
    const { service } = build({
      sportSettings: [{ types: ["Ride"], ftp: null }],
    });
    await expect(
      service.forecast({ oldest: OLDEST, newest: NEWEST })
    ).rejects.toThrow(/No FTP/i);
  });
});

describe("forecast — day labels", () => {
  /** The label of one proposed day in an otherwise empty week. */
  const labelOf = async (session: Omit<ProposedSession, "date">) => {
    const { result } = await run({
      sessions: [{ date: "2026-08-12", ...session }],
    });
    return result.days.find((d) => d.date === "2026-08-12")!.label;
  };

  // FTP 286: the middle band runs 217–303 W.
  it.each([
    ["10 min at the middle band's floor", "- 10m 217w", "hard"],
    ["a second short of 10 min", "- 9m59s 217w", "easy"],
    ["an hour a watt under the floor", "- 60m 216w", "easy"],
    ["5 min above the middle band", "- 5m 304w", "hard"],
    ["a 3-min submaximal test", "- 3m 304w\n- 57m 180w", "easy"],
    ["8 s sprints", "8x\n- Sprint 8s 700w\n- Easy 4m52s 170w", "easy"],
    ["2.5 h of endurance", "- 2h30m 190w", "moderate"],
    ["just under 2.5 h of endurance", "- 2h29m 190w", "easy"],
    ["ten minutes with no power target", "- 50m 180w\n- 10m", "unclassified"],
  ])("labels %s", async (_what, description, label) => {
    expect(await labelOf({ description })).toBe(label);
  });

  it("leaves a bare load unclassified rather than guessing", async () => {
    expect(await labelOf({ load: 180 })).toBe("unclassified");
  });

  it("reads a load of 0 as the day being cleared", async () => {
    expect(await labelOf({ load: 0 })).toBe("off");
  });

  it("counts any gym session as a hard day", async () => {
    expect(await labelOf({ type: "WeightTraining", name: "Power" })).toBe(
      "hard"
    );
  });

  it("counts a race as hard with no steps to read", async () => {
    const { result } = await run(
      {},
      {
        events: [
          ride("2026-08-12", { category: "RACE_A", description: undefined }),
        ],
      }
    );
    expect(result.days[2].label).toBe("hard");
  });
});

describe("forecast — day-order flags", () => {
  const HARD = { description: "- 40m 240w" };
  const EASY = { description: "- 60m 180w" };
  const LONG = { description: "- 3h 180w" };
  const VO2 = { description: "- 12m 340w" };
  const FORCE = { type: "WeightTraining" as const, name: "Strength A — Force" };
  const POWER = { type: "WeightTraining" as const, name: "Strength B — Power" };
  const OFF = { load: 0 };
  type Day = Omit<ProposedSession, "date">;

  const DATES = [10, 11, 12, 13, 14, 15, 16].map((d) => `2026-08-${d}`);

  /** Day-order flags of a Monday-to-Sunday week, as [rule, first, last]. */
  const flagsOf = async (
    week: Day[],
    options: Partial<ForecastOptions> = {},
    stub: StubOptions = {}
  ) => {
    const { result } = await run(
      {
        sessions: week.map((day, i) => ({ date: DATES[i]!, ...day })),
        ...options,
      },
      stub
    );
    return result.flags
      .filter((f) => f.rule !== "high-risk-form")
      .map((f) => [f.rule, f.dates[0], f.dates.at(-1)]);
  };

  it("flags the original case: hard, easy, off", async () => {
    expect(await flagsOf([EASY, HARD, EASY, OFF, HARD, EASY, HARD])).toEqual([
      ["light-days-in-a-row", "2026-08-12", "2026-08-13"],
      ["easy-day-before-day-off", "2026-08-12", "2026-08-13"],
    ]);
  });

  it("flags nothing once the hard day sits before the day off", async () => {
    expect(await flagsOf([HARD, EASY, HARD, OFF, HARD, EASY, HARD])).toEqual(
      []
    );
  });

  it("allows two hard days in a row and flags the third", async () => {
    expect(await flagsOf([HARD, HARD, EASY, HARD, HARD, HARD, EASY])).toEqual([
      ["hard-days-in-a-row", "2026-08-13", "2026-08-15"],
    ]);
  });

  it("lets a long Z2 ride break a run of hard days without being light", async () => {
    expect(await flagsOf([HARD, HARD, LONG, HARD, HARD, LONG, OFF])).toEqual(
      []
    );
  });

  it("flags high intensity the day after a force session only", async () => {
    expect(await flagsOf([FORCE, VO2, EASY, POWER, VO2, EASY, HARD])).toEqual([
      ["high-intensity-after-heavy-strength", "2026-08-10", "2026-08-11"],
    ]);
  });

  it("allows tempo the day after a force session", async () => {
    expect(await flagsOf([FORCE, HARD, EASY, HARD, EASY, HARD, EASY])).toEqual(
      []
    );
  });

  it("flags gym on consecutive days, not two days apart", async () => {
    expect(
      await flagsOf([FORCE, EASY, POWER, LONG, FORCE, POWER, EASY])
    ).toEqual([["gym-sessions-under-48h", "2026-08-14", "2026-08-15"]]);
  });

  it("rests the order rules in a recovery week, but not the strength rule", async () => {
    expect(
      await flagsOf([FORCE, VO2, HARD, EASY, OFF, OFF, EASY], {
        recoveryWeeks: ["2026-08-13"],
      })
    ).toEqual([
      ["high-intensity-after-heavy-strength", "2026-08-10", "2026-08-11"],
    ]);
  });

  it("sees a run that starts before the window", async () => {
    const tempo = { description: "- 40m 240w" };
    expect(
      await flagsOf(
        [HARD, EASY, HARD, EASY, HARD, EASY, HARD],
        {},
        { events: [ride("2026-08-08", tempo), ride("2026-08-09", tempo)] }
      )
    ).toEqual([["hard-days-in-a-row", "2026-08-08", "2026-08-10"]]);
  });

  it("does not take an unplanned day past the window for a day off", async () => {
    expect(await flagsOf([EASY, HARD, EASY, HARD, EASY, HARD, EASY])).toEqual(
      []
    );
  });

  it("says when a gym session's name declares neither heavy nor light", async () => {
    const { result } = await run({
      sessions: [{ date: "2026-08-12", type: "WeightTraining", name: "Gym" }],
    });
    expect(result.notes.join(" ")).toMatch(/Gym on 2026-08-12/);
  });
});

describe("forecast — load flags", () => {
  // Fitness 50 every day behind the window, so ramp is the change from 50.
  const wellness = Array.from({ length: 9 }, (_, i) => ({
    id: `2026-08-0${i + 1}`,
    ctl: 50,
    atl: 50,
    ctlLoad: 50,
  }));
  const spike = { sessions: [{ date: "2026-08-12", load: 400 }] };

  it("reports the rolling-ramp peak its calendar week hides", async () => {
    const { result } = await run(spike, { wellness });
    expect(result.peakRollingRamp!.date).toBe("2026-08-12");
    expect(result.peakRollingRamp!.ramp).toBeGreaterThan(5);
    expect(result.weeks[0].ramp).toBeLessThan(2);
  });

  it("flags only the days over the caller's limit", async () => {
    const { result } = await run({ ...spike, maxRollingRamp: 5 }, { wellness });
    expect(
      result.flags.find((f) => f.rule === "rolling-ramp-over-limit")?.dates
    ).toEqual(["2026-08-12"]);
  });

  it("flags no ramp without a limit", async () => {
    const { result } = await run(spike, { wellness });
    expect(result.flags.map((f) => f.rule)).not.toContain(
      "rolling-ramp-over-limit"
    );
  });

  it("names the high-risk days", async () => {
    const { result } = await run(spike, { wellness });
    expect(
      result.flags.find((f) => f.rule === "high-risk-form")?.dates
    ).toEqual(["2026-08-12"]);
  });
});
