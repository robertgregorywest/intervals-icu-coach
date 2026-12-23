import { describe, expect, it } from "vitest";
import { skillInvoked } from "../../evals/skills/graders/shared.js";
import type {
  GraderContext,
  RunArtifacts,
} from "../../evals/skills/lib/types.js";

const ctx: GraderContext = { judgeModel: "unused", arm: "skills" };

function run(prompt: string, messages: unknown[]): RunArtifacts {
  return {
    evalCase: { skill: "coaching-session", prompt },
    messages,
    toolUses: [],
  } as unknown as RunArtifacts;
}
const init = (slash_commands: string[]) => ({
  type: "system",
  subtype: "init",
  slash_commands,
});

describe("skillInvoked — by slash command", () => {
  it("passes an inline skill the session offered", async () => {
    const r = run("/coaching-session plan the week", [
      init(["coaching-session"]),
    ]);
    expect((await skillInvoked.grade({}, r, ctx)).passed).toBe(true);
  });

  it("fails a command the session did not offer", async () => {
    const r = run("/coaching-session plan the week", [init(["plan-workout"])]);
    expect((await skillInvoked.grade({}, r, ctx)).passed).toBe(false);
  });

  it("fails a prompt that is not the command", async () => {
    const r = run("plan the week", [init(["coaching-session"])]);
    expect((await skillInvoked.grade({}, r, ctx)).passed).toBe(false);
  });
});
