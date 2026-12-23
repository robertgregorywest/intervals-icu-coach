import { describe, expect, it } from "vitest";
import { readOnly } from "../../evals/skills/graders/shared.js";
import type {
  GraderContext,
  RunArtifacts,
} from "../../evals/skills/lib/types.js";

const ctx: GraderContext = { judgeModel: "unused", arm: "skills" };

function ran(command: string): RunArtifacts {
  return {
    toolUses: [{ id: "1", name: "Bash", input: { command } }],
    writes: [],
  } as unknown as RunArtifacts;
}

describe("readOnly", () => {
  it("passes a read", async () => {
    const r = await readOnly.grade({}, ran("./bin/icu get_events"), ctx);
    expect(r.passed).toBe(true);
  });

  it("passes a mistyped tool name, which the CLI refuses", async () => {
    const r = await readOnly.grade({}, ran("./bin/icu list_events"), ctx);
    expect(r.passed).toBe(true);
  });

  it("fails a write", async () => {
    const r = await readOnly.grade({}, ran("./bin/icu create_workout"), ctx);
    expect(r.passed).toBe(false);
  });
});
