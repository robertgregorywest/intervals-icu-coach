import { z } from "zod";
import { FORM_ZONES } from "../shared/form-zone.js";
import { defineTool, READ_ONLY } from "./define.js";
import {
  dateString,
  idOut,
  MIDDLE_BAND_FIGURES_TEXT,
  middleBandRuleShape,
} from "./common.js";

const getTrainingWeekSummarySchema = z.object({
  weekStart: dateString
    .optional()
    .describe(
      "Start of the week (Monday) in YYYY-MM-DD. Defaults to the current week's Monday."
    ),
});

const fitnessDeltaShape = z
  .object({
    startDate: z.string(),
    endDate: z.string(),
    ctl: z.object({
      start: z.number(),
      end: z.number(),
      delta: z.number(),
    }),
    atl: z.object({
      start: z.number(),
      end: z.number(),
      delta: z.number(),
    }),
    tsb: z.object({
      start: z.number(),
      end: z.number(),
    }),
    formZone: z.object({
      start: z.enum(FORM_ZONES),
      end: z.enum(FORM_ZONES),
    }),
  })
  .nullable();

const getTrainingWeekSummaryOutputSchema = z.object({
  week: z.object({ start: z.string(), end: z.string() }),
  totals: z.object({
    activityCount: z.number(),
    tss: z.number(),
    durationSeconds: z.number(),
    durationHours: z.number(),
  }),
  middleBand: z
    .object({
      ...middleBandRuleShape,
      ftpRange: z.object({ min: z.number(), max: z.number() }),
      note: z.string().optional(),
      excludedNoFtp: z.number(),
      seconds: z.number(),
      hours: z.number(),
      blockSeconds: z.number(),
      blockHours: z.number(),
      fractionOfPowerTime: z.number().nullable(),
    })
    .nullable(),
  bySport: z.record(
    z.string(),
    z.object({
      count: z.number(),
      tss: z.number(),
      hours: z.number(),
    })
  ),
  fitness: fitnessDeltaShape,
  completedActivities: z.array(
    z.object({
      id: idOut.nullable().optional(),
      date: z.string().nullable().optional(),
      type: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
      source: z.string().nullable().optional(),
      tss: z.number(),
      durationMin: z.number(),
      distanceKm: z.number().nullable(),
      avgWatts: z.number().nullable(),
      avgHr: z.number().nullable(),
      middleBandSeconds: z.number().nullable(),
      middleBandBlockSeconds: z.number().nullable(),
      ftp: z.number().nullable(),
      lowW: z.number().nullable(),
      highW: z.number().nullable(),
    })
  ),
  events: z.array(
    z.object({
      id: idOut.nullable().optional(),
      date: z.string().nullable().optional(),
      category: z.string().nullable().optional(),
      type: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
    })
  ),
});

export const getTrainingWeekSummaryTool = defineTool({
  name: "get_training_week_summary",
  description:
    "Get a training week snapshot in one call: completed activities, CTL/ATL/TSB trends and upcoming planned events. " +
    "Provide weekStart (Monday) in YYYY-MM-DD; defaults to current week. " +
    "Use this for weekly review or planning the next week. " +
    "Saves the multi-call dance of get_activities + get_wellness + get_events. " +
    "middleBand is the week's delivered time at 76-106% FTP (tempo through " +
    "threshold), from recorded power streams, each ride measured against its own FTP " +
    "(the ride's icu_ftp, else the athlete's current). ftpRange is the min/max " +
    "FTP used; a note appears when the week spans an FTP change; excludedNoFtp " +
    "counts power rides with no FTP from any source. " +
    MIDDLE_BAND_FIGURES_TEXT +
    "middleBand is null when no ride contributed. Each completed activity " +
    "carries its own middleBandSeconds, middleBandBlockSeconds, ftp, lowW and " +
    "highW (all null without power or FTP). " +
    "Returns: { week, totals, middleBand, bySport, fitness: { ctl, atl, tsb, formZone }, " +
    "completedActivities: [...], events: [...] }.",
  schema: getTrainingWeekSummarySchema,
  annotations: READ_ONLY,
  outputSchema: getTrainingWeekSummaryOutputSchema,
  handler: (services, args) =>
    services.trainingLoad.summarizeWeek(args.weekStart),
});
