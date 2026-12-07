import { parseArgs } from "node:util";
import { z } from "zod";
import type { IServices } from "../index.js";
import { runTool, type ToolDef } from "../registry.js";
import { formatToolError } from "../errors.js";

export interface CliIO {
  stdout(s: string): void;
  stderr(s: string): void;
  exit(code: number): void;
  isTTY: boolean;
}

function serialize(value: unknown, isTTY: boolean): string {
  return isTTY ? JSON.stringify(value, null, 2) : JSON.stringify(value);
}

// A guessed name usually gets the noun right and the verb wrong
// (`list_events` for `get_events`), so match on the words after the verb,
// singularised. Sharing only a verb suggests nothing.
const MAX_SUGGESTIONS = 3;

function nouns(name: string): Set<string> {
  return new Set(
    name
      .split("_")
      .slice(1)
      .map((w) => w.replace(/s$/, ""))
  );
}

function nearestTools(command: string, tools: readonly ToolDef[]): string[] {
  const wanted = nouns(command);
  return tools
    .map((t) => ({
      name: t.name,
      shared: [...nouns(t.name)].filter((w) => wanted.has(w)).length,
    }))
    .filter((t) => t.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, MAX_SUGGESTIONS)
    .map((t) => t.name);
}

// Bare `describe` is the index: one line per Tool, enough to pick one, at
// about a tenth of the full catalogue's size. The schema is a second call,
// `describe <name>`, made only for the Tools actually used.
export const MAX_INDEX_LINE = 160;

const INDEX_KEY =
  "# r read-only · w write, idempotent · ! destructive, needs --yes. " +
  "`icu describe <name>` for a tool's schema and Returns.";

function mark(t: ToolDef): string {
  if (t.annotations.readOnlyHint) return "r";
  return t.annotations.destructiveHint ? "!" : "w";
}

/** The description's first sentence: what the Tool is for, without the contract. */
function summary(description: string): string {
  return description.split(/(?<=\.)\s/, 1)[0]!;
}

function indexLines(tools: readonly ToolDef[]): string {
  return [
    INDEX_KEY,
    ...tools.map((t) => `${t.name} ${mark(t)} ${summary(t.description)}`),
  ].join("\n");
}

/** `tools` is the registry's `TOOLS` in production; tests pass a stub registry. */
export async function runCli(
  argv: string[],
  tools: readonly ToolDef[],
  getServices: () => IServices,
  io: CliIO
): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "string" },
      file: { type: "string" },
      yes: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
    },
    strict: false,
  });

  if (values.help || positionals[0] === "help") {
    io.stdout(
      "Usage: icu <command> [--json <json>] [--file <path>] [--yes]\n" +
        "       icu describe [<name...> | --all]\n\n" +
        "Run `icu describe` for the tool index: one line per tool.\n" +
        "Run `icu describe <name>` for one tool's schema and what it returns.\n" +
        "Run `icu describe --all` for every schema as JSON (large).\n" +
        "Run `icu --help` to show this message."
    );
    io.exit(0);
    return;
  }

  const [command, ...rest] = positionals;

  if (!command) {
    io.stderr(
      "No command given. Run `icu describe` for the tool index or `icu --help` for usage."
    );
    io.exit(1);
    return;
  }

  // describe [name... | --all]
  if (command === "describe") {
    const names = rest.length > 0 ? rest : null;

    if (!names && !values.all) {
      io.stdout(indexLines(tools));
      return;
    }

    if (names) {
      const missing = names.filter((n) => !tools.find((t) => t.name === n));
      if (missing.length > 0) {
        io.stderr(
          `Unknown tool(s): ${missing.join(", ")}. Run \`icu describe\` for the tool index.`
        );
        io.exit(1);
        return;
      }
    }

    const described = (
      names ? tools.filter((t) => names.includes(t.name)) : tools
    ).map((t) => ({
      name: t.name,
      description: t.description,
      annotations: t.annotations,
      inputSchema: z.toJSONSchema(t.schema, { io: "input" }),
    }));

    io.stdout(serialize({ tools: described }, io.isTTY));
    return;
  }

  // tool invocation
  const toolDef = tools.find((t) => t.name === command);
  if (!toolDef) {
    const near = nearestTools(command, tools);
    const hint = near.length > 0 ? ` Did you mean: ${near.join(", ")}?` : "";
    io.stderr(
      `Unknown command: "${command}".${hint} Run \`icu describe\` for the tool index.`
    );
    io.exit(1);
    return;
  }

  // resolve JSON input
  let rawInput: unknown = {};
  if (values.json) {
    try {
      rawInput = JSON.parse(values.json as string);
    } catch {
      io.stderr(`Invalid JSON in --json: ${values.json}`);
      io.exit(1);
      return;
    }
  } else if (values.file) {
    const { readFileSync } = await import("node:fs");
    try {
      rawInput = JSON.parse(readFileSync(values.file as string, "utf-8"));
    } catch (e) {
      io.stderr(
        `Failed to read --file "${values.file}": ${(e as Error).message}`
      );
      io.exit(1);
      return;
    }
  }

  // validate input
  const parsed = toolDef.schema.safeParse(rawInput);
  if (!parsed.success) {
    io.stderr(`Validation error: ${parsed.error.message}`);
    io.exit(1);
    return;
  }

  // mutation guard
  if (toolDef.annotations.destructiveHint && !values.yes) {
    io.stderr(
      `"${command}" is a destructive operation. Re-run with --yes to confirm.`
    );
    io.exit(1);
    return;
  }

  // invoke handler
  try {
    const result = await runTool(toolDef, getServices(), parsed.data);
    io.stdout(serialize(result, io.isTTY));
  } catch (error) {
    io.stderr(formatToolError(error as Error));
    io.exit(1);
  }
}
