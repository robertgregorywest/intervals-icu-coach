import { describe, it, expect } from "vitest";
import {
  inMiddleBand,
  middleBandBounds,
  middleBandSeconds,
} from "../../src/shared/middle-band.js";

/** 76–106% of FTP 290. */
const BOUNDS = { lowW: 220, highW: 307 };

/** `seconds` samples of `watts`, so a stream reads as its blocks. */
const at = (watts: number | null, seconds: number) =>
  Array<number | null>(seconds).fill(watts);

const blockSeconds = (watts: (number | null)[]) =>
  middleBandSeconds(watts, BOUNDS).blockSeconds;

describe("middleBandBounds", () => {
  it("is 76–106% of FTP, to the watt", () => {
    expect(middleBandBounds(290)).toEqual(BOUNDS);
    expect(middleBandBounds(250)).toEqual({ lowW: 190, highW: 265 });
  });
});

describe("inMiddleBand", () => {
  it("includes both edges and nothing past them", () => {
    expect(inMiddleBand(220, BOUNDS)).toBe(true);
    expect(inMiddleBand(307, BOUNDS)).toBe(true);
    expect(inMiddleBand(219, BOUNDS)).toBe(false);
    expect(inMiddleBand(308, BOUNDS)).toBe(false);
  });
});

describe("middleBandSeconds", () => {
  it("counts one second per sample in the band, out of every sample with power", () => {
    expect(middleBandSeconds([150, 220, 260, 307, 400], BOUNDS)).toEqual({
      bandSeconds: 3,
      blockSeconds: 0,
      powerSeconds: 5,
    });
  });

  it("counts a dropout as neither band nor power time", () => {
    expect(
      middleBandSeconds([260, null, undefined, Number.NaN, 150], BOUNDS)
    ).toEqual({ bandSeconds: 1, blockSeconds: 0, powerSeconds: 2 });
  });

  it("counts an empty stream as zero", () => {
    expect(middleBandSeconds([], BOUNDS)).toEqual({
      bandSeconds: 0,
      blockSeconds: 0,
      powerSeconds: 0,
    });
  });
});

describe("middleBandSeconds: block time", () => {
  it("counts a block of exactly 5 min, and nothing a second shorter", () => {
    expect(blockSeconds([...at(150, 60), ...at(250, 300)])).toBe(300);
    expect(blockSeconds([...at(150, 60), ...at(250, 299)])).toBe(0);
  });

  it("carries a block across 30 s out of the band, crediting only the in-band seconds", () => {
    expect(
      blockSeconds([...at(250, 200), ...at(150, 30), ...at(250, 100)])
    ).toBe(300);
  });

  it("splits a block at 31 s out of the band", () => {
    expect(
      blockSeconds([...at(250, 200), ...at(150, 31), ...at(250, 200)])
    ).toBe(0);
    expect(
      blockSeconds([...at(250, 300), ...at(150, 31), ...at(250, 299)])
    ).toBe(300);
  });

  it("keeps a tempo block whole through a short surge above the band", () => {
    expect(
      blockSeconds([...at(240, 150), ...at(400, 10), ...at(240, 150)])
    ).toBe(300);
  });

  it("judges the floor on the block's span, bridged seconds included", () => {
    // 290 s in band over a 320 s span.
    expect(
      blockSeconds([...at(250, 150), ...at(150, 30), ...at(250, 140)])
    ).toBe(290);
  });

  it("leaves out Z2 drift that dips into the band but averages below it", () => {
    const drift = Array.from({ length: 30 }, () => [
      ...at(225, 10),
      ...at(190, 10),
    ]).flat();
    expect(middleBandSeconds(drift, BOUNDS)).toEqual({
      bandSeconds: 300,
      blockSeconds: 0,
      powerSeconds: 600,
    });
  });

  it("leaves out a stretch that averages above the band", () => {
    const overUnders = Array.from({ length: 20 }, () => [
      ...at(305, 10),
      ...at(400, 20),
    ]).flat();
    expect(blockSeconds(overUnders)).toBe(0);
  });

  it("averages the excursions it bridges into the block", () => {
    // 225 W alone is in the band; with 30 s at 100 W it averages 213.6 W.
    expect(
      blockSeconds([...at(225, 200), ...at(100, 30), ...at(225, 100)])
    ).toBe(0);
  });

  it("bridges a dropout of up to 30 s, leaving it out of the average", () => {
    expect(
      blockSeconds([...at(225, 200), ...at(null, 30), ...at(225, 100)])
    ).toBe(300);
    expect(
      blockSeconds([...at(225, 200), ...at(null, 31), ...at(225, 200)])
    ).toBe(0);
  });

  it("adds up every block in a ride", () => {
    expect(
      blockSeconds([
        ...at(240, 900),
        ...at(150, 300),
        ...at(240, 900),
        ...at(150, 300),
        ...at(240, 120),
      ])
    ).toBe(1800);
  });
});
