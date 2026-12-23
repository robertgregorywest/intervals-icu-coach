/**
 * The words in a gym session's name that declare it **Heavy strength** or
 * light. A strength event carries no load and no parsed sets, so its author
 * declares which it is, as a step label declares work (ADR 0010).
 *
 * Shared because it is a contract between two sides: the tool schemas tell the
 * author the words, and the forecast reads them back off the calendar.
 */

export const HEAVY_STRENGTH_WORDS: readonly string[] = ["force", "heavy"];
export const LIGHT_STRENGTH_WORDS: readonly string[] = [
  "power",
  "speed",
  "sharpen",
  "light",
];

/** Heavy wins when a name carries both; undefined when it declares neither. */
export function strengthKind(
  name: string | undefined
): "heavy" | "light" | undefined {
  const words = new Set((name ?? "").toLowerCase().match(/[a-z]+/g) ?? []);
  if (HEAVY_STRENGTH_WORDS.some((w) => words.has(w))) return "heavy";
  if (LIGHT_STRENGTH_WORDS.some((w) => words.has(w))) return "light";
  return undefined;
}
