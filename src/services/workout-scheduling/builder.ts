import type { IntervalsEvent, SportType } from "../../types.js";
import type { WorkoutPlan, WorkoutStep, RepeatBlock } from "./plan.js";
import { isRepeatBlock } from "./plan.js";
import type { IWorkoutParser } from "../workout-parser/index.js";
import type { IPrescription } from "../prescription/index.js";

/**
 * Refuses a label the platform would not read back as a label. Intervals.icu
 * ends a step's label at its first number-with-a-unit or zone token, so
 * `MAP — best 60s` silently becomes a longer step with a truncated label.
 */
function assertPlainLabel(label: string, parser: IWorkoutParser): void {
  const token = parser.labelTerminator(label);
  if (token === undefined) return;
  throw new Error(
    `Step label "${label}" contains "${token}", which Intervals.icu reads as ` +
      `the step's duration or target, corrupting the step. Keep step labels to ` +
      `plain words and put numeric detail in the workout's notes.`
  );
}

/**
 * Refuses a **Work step** written with no target. Intervals.icu plots an
 * untargeted step as an empty bar and costs it no load, so the step that is the
 * session's point — a test, an all-out effort — vanishes from the session plan
 * and from the forecast, and the execution review has nothing to judge it by.
 * Support steps are left alone: an untargeted spin is the author's call.
 */
export function assertTargetedWorkSteps(
  steps: Array<WorkoutStep | RepeatBlock>,
  prescription: IPrescription
): void {
  const untargeted = steps
    .flatMap((step) => (isRepeatBlock(step) ? step.steps : [step]))
    .filter(
      (step) => !step.target?.trim() && prescription.role(step.label) === "work"
    );
  if (untargeted.length === 0) return;

  const labels = [...new Set(untargeted.map((step) => `"${step.label}"`))];
  throw new Error(
    `Work step ${labels.join(", ")} has no target. Intervals.icu shows an ` +
      `untargeted step as an empty bar with no load, so the effort disappears ` +
      `from the session plan. Give every work step a target. For a test or ` +
      `all-out effort, open the label with Max, Test or Peak and give it a watt ` +
      `band whose floor is the least a genuine effort delivers (e.g. "540w-810w" ` +
      `for a 5 s sprint): riding over it is never reported as exceeded.`
  );
}

function formatStep(step: WorkoutStep, parser: IWorkoutParser): string {
  const parts: string[] = [];

  if (step.label) {
    assertPlainLabel(step.label, parser);
    parts.push(step.label);
  }

  parts.push(step.duration);

  if (step.ramp && step.target) {
    parts.push(`ramp ${step.target}`);
  } else if (step.target) {
    parts.push(step.target);
  }

  if (step.cadence) {
    parts.push(step.cadence);
  }

  return `- ${parts.join(" ")}`;
}

function formatRepeatBlock(block: RepeatBlock, parser: IWorkoutParser): string {
  const header = block.label
    ? `${block.label} ${block.iterations}x`
    : `${block.iterations}x`;

  const steps = block.steps.map((s) => formatStep(s, parser)).join("\n");

  return `${header}\n${steps}`;
}

/** Workout-text for a set of steps, with any session prose above them. */
export function toDescription(
  parser: IWorkoutParser,
  steps: Array<WorkoutStep | RepeatBlock>,
  notes?: string
): string {
  const sections: string[] = [];
  const prose = notes?.trim();
  if (prose) sections.push(prose);

  for (const step of steps) {
    if (isRepeatBlock(step)) {
      sections.push(formatRepeatBlock(step, parser));
    } else {
      sections.push(formatStep(step, parser));
    }
  }

  return sections.join("\n\n");
}

export function buildEvent(
  plan: WorkoutPlan,
  parser: IWorkoutParser
): IntervalsEvent {
  return workoutEvent({
    name: plan.name,
    date: plan.date,
    type: plan.sportType,
    description: toDescription(parser, plan.steps, plan.notes),
    externalId: plan.externalId,
    color: plan.color,
  });
}

/**
 * Gym prose with every line its own paragraph. The calendar's event dialog
 * renders a description as Markdown, where a single newline is a space, so a
 * session written one exercise per line reads as one run-on block. A bullet
 * list would also break the lines, but Intervals.icu parses `- ` as a workout
 * step and reads "2×30m" in it as a duration.
 */
export function strengthDescription(prose: string): string {
  return prose
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n\n");
}

/** How every calendar write addresses a day: local midnight. */
export function startOfDay(date: string): string {
  return `${date}T00:00:00`;
}

export interface CalendarWorkout {
  name: string;
  date: string;
  type: SportType;
  description: string;
  externalId?: string;
  color?: string;
}

/**
 * The one shape of WORKOUT event this server writes. Without an external id
 * it gets `mcp-<date>-<slug>`, so writing the same workout twice upserts it.
 */
export function workoutEvent(w: CalendarWorkout): IntervalsEvent {
  return {
    category: "WORKOUT",
    start_date_local: startOfDay(w.date),
    type: w.type,
    name: w.name,
    description: w.description,
    external_id: w.externalId || `mcp-${w.date}-${slugify(w.name)}`,
    ...(w.color ? { color: w.color } : {}),
  };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
