import {
  HEAVY_STRENGTH_WORDS,
  LIGHT_STRENGTH_WORDS,
} from "../shared/strength-words.js";
import { z } from "zod";
import { normalizeActivityId } from "../shared/activity-id.js";
import { isCalendarDate } from "../shared/dates.js";
import { ZONE_NAMES } from "../shared/map-zones.js";
import {
  MIDDLE_BAND_BLOCK_FLOOR_SECONDS,
  MIDDLE_BAND_BRIDGE_SECONDS,
} from "../shared/middle-band.js";

export const CHARACTER_LIMIT = 25_000;
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 200;

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "must be YYYY-MM-DD", abort: true })
  .refine(isCalendarDate, "must be a real calendar date");

/**
 * An activity ID as callers give it — the "i"-prefixed string or a bare number.
 * Handlers receive the normalised string. Add `.describe()` per tool.
 */
export const activityIdField = z
  .union([z.string(), z.number()])
  .transform(normalizeActivityId);

/** An activity ID in a response: not normalised, either form may appear. */
export const idOut = z.union([z.number(), z.string()]);

/**
 * What a middle-band figure's `seconds` and `blockSeconds` each count, for the
 * two Tools that report both; built from the constants that define the block.
 */
export const MIDDLE_BAND_FIGURES_TEXT =
  "seconds/hours count every second of power in the band, so Z2 ridden near " +
  "its top and short climbs count too. blockSeconds/blockHours count only the " +
  "in-band seconds inside a middle-band block: a stretch of at least " +
  `${MIDDLE_BAND_BLOCK_FLOOR_SECONDS / 60} min that averages in the band, ` +
  `carrying across dips, coasts and surges out of it of up to ` +
  `${MIDDLE_BAND_BRIDGE_SECONDS} s; the excursions themselves are not ` +
  "counted. blockHours is the middle-band dose at its block-length floor. ";

/** The band and the block rule, as both middle-band Tools state it. */
export const middleBandRuleShape = {
  lowPctFtp: z.number(),
  highPctFtp: z.number(),
  blockFloorSeconds: z.number(),
  bridgeSeconds: z.number(),
};

export const zoneName = z.enum(ZONE_NAMES);

export const externalIdField = z
  .string()
  .optional()
  .describe("Optional external ID for upsert matching");

export const colorField = z
  .string()
  .optional()
  .describe("Optional event color");

export const limitField = z
  .number()
  .int()
  .min(1)
  .max(MAX_LIST_LIMIT)
  .default(DEFAULT_LIST_LIMIT)
  .describe(
    `Maximum results to return (default ${DEFAULT_LIST_LIMIT}, max ${MAX_LIST_LIMIT})`
  );

export function applyLimit<T>(
  items: T[],
  limit: number
): { items: T[]; total: number; truncated: boolean } {
  const total = items.length;
  if (total <= limit) {
    return { items, total, truncated: false };
  }
  return { items: items.slice(0, limit), total, truncated: true };
}

export type Truncation = {
  truncated: true;
  character_limit: number;
  original_chars: number;
  message: string;
};

export function withCharacterLimit<T>(
  payload: T,
  hint: string
): T | Truncation {
  const json = JSON.stringify(payload);
  if (json.length <= CHARACTER_LIMIT) {
    return payload;
  }
  return {
    truncated: true,
    character_limit: CHARACTER_LIMIT,
    original_chars: json.length,
    message: hint,
  };
}

/**
 * Common Zod schemas reused in tool outputSchemas.
 */
export const truncationSchema = z.object({
  truncated: z.literal(true),
  character_limit: z.number(),
  original_chars: z.number(),
  message: z.string(),
});

/**
 * Build a list-envelope outputSchema with a typed items array under the given key.
 */
export function listEnvelopeShape<T extends z.ZodTypeAny>(
  itemsKey: string,
  itemSchema: T
): Record<string, z.ZodTypeAny> {
  return {
    total: z.number(),
    count: z.number(),
    truncated: z.boolean(),
    message: z.string().optional(),
    [itemsKey]: z.array(itemSchema),
  };
}

/** How a gym session's name declares it heavy or light, for every schema that takes one. */
export const STRENGTH_NAME_TEXT =
  `a name containing ${HEAVY_STRENGTH_WORDS.join(" or ")} declares it heavy, ` +
  `one containing ${LIGHT_STRENGTH_WORDS.join(", ")} light; ` +
  "forecast_training_load reads high-intensity work the day after against it.";
