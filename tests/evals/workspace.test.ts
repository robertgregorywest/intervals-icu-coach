import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git } from "../../evals/skills/lib/git.js";
import { buildWorkspace } from "../../evals/skills/lib/workspace.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "workspace-test-"));
  made.push(dir);
  return dir;
}

describe("buildWorkspace — the personal files", () => {
  it("are a clean git repo of their own with no upstream", () => {
    const repoRoot = temp();
    git(repoRoot, "init", "--quiet");
    const caseDir = temp();
    mkdirSync(join(caseDir, "personal"));
    writeFileSync(join(caseDir, "personal", "season.md"), "# Season\n");

    const ws = buildWorkspace({
      repoRoot,
      caseDir,
      subagentModel: "inherit",
      skills: true,
    });
    made.push(ws);

    const personal = join(ws, "docs", "personal");
    expect(git(personal, "rev-parse", "--show-prefix")).toBe("");
    expect(git(personal, "ls-files")).toBe("season.md");
    expect(git(personal, "status", "--porcelain")).toBe("");
    expect(git(personal, "remote")).toBe("");
  });
});
