// Agents and Workflows — Environment inspection.
//
// A tool's return value tells an agent what *it* did, not what state the
// world is actually in afterward -- write_file succeeding just means the
// bytes landed on disk, not that the result is correct. This repo's own
// workflow already leans on that distinction constantly: every exercise
// in this session got `npx tsc --noEmit` run against it after editing,
// specifically because "the edit applied" and "the edit is correct" are
// different facts. This exercise turns that same habit into an agent's
// job: fix a file with real type errors, using a run_typecheck tool as
// the *only* way to know whether an edit actually worked.
//
// The seeded file has two independent errors on purpose -- a single
// edit-then-declare-victory pass would only catch whichever one Claude
// happens to notice first by reading the source. Only an agent that
// actually re-inspects the environment after each edit (rather than
// trusting its own edit was sufficient) converges on a real pass.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const SCRATCH_DIR = path.resolve(process.cwd(), "outputs", "environment-inspection");
const SCRATCH_FILE = path.join(SCRATCH_DIR, "broken.ts");

// Error 1: a string passed where add() expects a number.
// Error 2: a User object missing its required `age` field.
// Independent of each other -- fixing one doesn't touch the other.
const BROKEN_SOURCE = `function add(a: number, b: number): number {
  return a + b;
}

const total: number = add(2, "3");

interface User {
  name: string;
  age: number;
}

const user: User = { name: "Ada" };

console.log(total, user);
`;

function readScratchFile(): string {
  return readFileSync(SCRATCH_FILE, "utf-8");
}

function writeScratchFile(content: string): void {
  writeFileSync(SCRATCH_FILE, content, "utf-8");
}

async function runTypecheck(): Promise<{ passed: boolean; output: string }> {
  try {
    // --ignoreConfig: without it, tsc refuses to run at all (TS5112)
    // when a file is passed on the CLI alongside a project tsconfig.json
    // -- it doesn't attempt the check and fall back, it just errors out.
    // The scratch file has no imports, so default compiler options are
    // enough to catch real type errors in it.
    await execFileAsync("node_modules/.bin/tsc", [
      "--noEmit",
      "--strict",
      "--ignoreConfig",
      SCRATCH_FILE,
    ]);
    return { passed: true, output: "" };
  } catch (error) {
    const output =
      error && typeof error === "object" && "stdout" in error
        ? String((error as { stdout: unknown }).stdout)
        : String(error);
    return { passed: false, output };
  }
}

const TOOLS: Anthropic.Tool[] = [
  {
    name: "read_file",
    description: "Read the current contents of the file being fixed.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "write_file",
    description: "Overwrite the file being fixed with new content.",
    input_schema: {
      type: "object",
      properties: { content: { type: "string", description: "The full new file contents" } },
      required: ["content"],
    },
  },
  {
    name: "run_typecheck",
    description:
      "Run the TypeScript compiler against the file and report whether it currently passes type-checking, plus any error output. This is the only way to know whether an edit actually worked -- writing a file successfully does not mean the edit was correct.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
];

let typecheckCallCount = 0;

async function runTool(name: string, input: Record<string, unknown>): Promise<string> {
  switch (name) {
    case "read_file":
      return readScratchFile();
    case "write_file":
      writeScratchFile(input.content as string);
      return "File written.";
    case "run_typecheck": {
      typecheckCallCount += 1;
      const result = await runTypecheck();
      return result.passed ? "PASS: no type errors." : `FAIL:\n${result.output}`;
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function runTools(response: Anthropic.Message): Promise<Anthropic.ToolResultBlockParam[]> {
  const toolUseBlocks = response.content.filter(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );

  const results: Anthropic.ToolResultBlockParam[] = [];
  for (const block of toolUseBlocks) {
    try {
      const result = await runTool(block.name, block.input as Record<string, unknown>);
      const preview = result.length > 150 ? `${result.slice(0, 150)}...` : result;
      console.log(`  ran ${block.name}() -> ${preview}`);
      results.push({ type: "tool_result", tool_use_id: block.id, content: result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ran ${block.name}() -> ERROR: ${message}`);
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: message,
        is_error: true,
      });
    }
  }
  return results;
}

async function runConversation(
  messages: Anthropic.MessageParam[],
  maxIterations = 10,
): Promise<void> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1000,
      tools: TOOLS,
      messages,
    });
    messages.push({ role: "assistant", content: response.content });

    for (const block of response.content) {
      if (block.type === "text") console.log(`\nClaude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") return;

    const toolResults = await runTools(response);
    messages.push({ role: "user", content: toolResults });
  }

  console.log(`  stopped after hitting maxIterations (${maxIterations})`);
}

async function main() {
  mkdirSync(SCRATCH_DIR, { recursive: true });
  writeScratchFile(BROKEN_SOURCE);

  const goal = `The file at outputs/environment-inspection/broken.ts currently fails TypeScript strict type-checking. Read it, fix the type error(s), and use the typecheck tool to confirm it actually passes before you're done -- don't declare it fixed just because you wrote new content. I'm not telling you how many errors there are.`;

  console.log(`Goal: ${goal}\n`);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: goal }];
  await runConversation(messages);

  console.log(`\nrun_typecheck was called ${typecheckCallCount} time(s) during this run.`);

  const finalCheck = await runTypecheck();
  console.log(
    finalCheck.passed
      ? "Final independent verification: the file genuinely passes type-checking now."
      : `Final independent verification FAILED -- the file still doesn't pass:\n${finalCheck.output}`,
  );
}

main();
