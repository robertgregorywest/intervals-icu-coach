import { describe, it, expect } from "vitest";
import { strengthKind } from "../../src/shared/strength-words.js";

describe("strengthKind", () => {
  it.each([
    ["Strength A — Force (General Prep B wk2)", "heavy"],
    ["Strength B — Single-leg + Power", "light"],
    ["Force + power", "heavy"],
    ["Strength — re-entry", undefined],
    ["Reinforced trunk", undefined],
    [undefined, undefined],
  ])("reads %s as %s", (name, kind) => {
    expect(strengthKind(name)).toBe(kind);
  });
});
