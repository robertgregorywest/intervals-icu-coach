/**
 * The coaching philosophy's **middle band**: 76–106% of FTP. Shared because the
 * band lens judges a session's time in it and the training-load week summary
 * and trend total a period's, and the two must count a ride the same way.
 */

/** The band's edges, as a percentage of FTP. */
export const MIDDLE_BAND_LOW_PCT_FTP = 76;
export const MIDDLE_BAND_HIGH_PCT_FTP = 106;

export interface MiddleBandBounds {
  lowW: number;
  highW: number;
}

/** The middle band's absolute bounds for an athlete's FTP. */
export function middleBandBounds(ftp: number): MiddleBandBounds {
  return {
    lowW: Math.round((ftp * MIDDLE_BAND_LOW_PCT_FTP) / 100),
    highW: Math.round((ftp * MIDDLE_BAND_HIGH_PCT_FTP) / 100),
  };
}

/** Whether a wattage sits in the band, edges included. */
export function inMiddleBand(watts: number, bounds: MiddleBandBounds): boolean {
  return watts >= bounds.lowW && watts <= bounds.highW;
}

/**
 * The block-length floor the middle-band dose is judged at: only a **Middle-band
 * block** of at least this long counts toward `blockSeconds`. The philosophy's
 * build-week tiers and the middle-band experiment are both stated at 5 min, and
 * the same week reads two- to three-fold differently at another floor.
 */
export const MIDDLE_BAND_BLOCK_FLOOR_SECONDS = 300;

/**
 * The longest run out of the band (or with no power) a block carries across.
 *
 * Measured on the athlete's outdoor rides, 9 Nov – 20 Dec 2026: every
 * prescribed tempo rep has coasts, junctions and short surges in it, and a
 * 30 s rolling mean dips out of the band at each one — it read the 30 Nov
 * 3×20 as 5–9 min pieces and the weeks at about half their prescribed block
 * time. Bridging raw samples instead recovers each rep at its prescribed
 * length (2×15, 3×15, 2×25, a surge-tempo 2×20 whole). 60 s over-merges:
 * blocks swallow the Z2 drift beside them.
 */
export const MIDDLE_BAND_BRIDGE_SECONDS = 30;

/**
 * Seconds of a 1 Hz power stream in the band; the in-band seconds of those
 * that sit inside a Middle-band block; and seconds with power at all.
 *
 * Each finite sample counts as one second. The stream runs over *recording*
 * time, with pauses simply absent, so a pause is never credited to the band.
 * A block credits only its own in-band seconds, never the excursions it
 * bridges, so `blockSeconds` never exceeds `bandSeconds`.
 */
export function middleBandSeconds(
  watts: readonly (number | null | undefined)[],
  bounds: MiddleBandBounds
): { bandSeconds: number; blockSeconds: number; powerSeconds: number } {
  let bandSeconds = 0;
  let powerSeconds = 0;
  for (const sample of watts) {
    if (!isPower(sample)) continue;
    powerSeconds += 1;
    if (inMiddleBand(sample, bounds)) bandSeconds += 1;
  }
  const blockSeconds = middleBandBlocks(watts, bounds).reduce(
    (total, b) => total + b.bandSeconds,
    0
  );
  return { bandSeconds, blockSeconds, powerSeconds };
}

interface Block {
  /** Index of the first and last in-band sample. */
  first: number;
  last: number;
  bandSeconds: number;
  /** Sum and count of the finite samples from first to last. */
  wattSum: number;
  wattCount: number;
}

/**
 * The Middle-band blocks of a stream: a stretch that starts and ends in the
 * band, crosses no out-of-band run longer than the bridge, lasts at least the
 * floor, and averages inside the band.
 *
 * The average test is what keeps Z2 drift out: endurance ridden at the band's
 * lower edge dips in and out every few seconds, so bridging alone would join
 * it into long blocks that sit, on average, below the band.
 */
function middleBandBlocks(
  watts: readonly (number | null | undefined)[],
  bounds: MiddleBandBounds
): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  // Samples since the open block's last in-band one.
  let gapSum = 0;
  let gapCount = 0;

  const close = () => {
    if (open && qualifies(open, bounds)) blocks.push(open);
    open = null;
  };

  watts.forEach((sample, i) => {
    const inBand = isPower(sample) && inMiddleBand(sample, bounds);
    if (!inBand) {
      if (!open) return;
      if (i - open.last > MIDDLE_BAND_BRIDGE_SECONDS) return close();
      if (isPower(sample)) {
        gapSum += sample;
        gapCount += 1;
      }
      return;
    }
    if (!open) {
      open = { first: i, last: i, bandSeconds: 0, wattSum: 0, wattCount: 0 };
    } else {
      open.wattSum += gapSum;
      open.wattCount += gapCount;
    }
    gapSum = 0;
    gapCount = 0;
    open.last = i;
    open.bandSeconds += 1;
    open.wattSum += sample as number;
    open.wattCount += 1;
  });
  close();
  return blocks;
}

function qualifies(block: Block, bounds: MiddleBandBounds): boolean {
  const span = block.last - block.first + 1;
  return (
    span >= MIDDLE_BAND_BLOCK_FLOOR_SECONDS &&
    inMiddleBand(block.wattSum / block.wattCount, bounds)
  );
}

function isPower(sample: number | null | undefined): sample is number {
  return typeof sample === "number" && Number.isFinite(sample);
}
