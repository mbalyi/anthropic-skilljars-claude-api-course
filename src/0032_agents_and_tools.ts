// Agents and Workflows — Agents and tools.
//
// The lesson's real point isn't "give Claude tools" -- exercise 10
// already did that. It's that *abstract*, general-purpose tools let
// Claude combine them in ways nobody explicitly coded for, the same way
// Claude Code gets by on a handful of generic primitives rather than a
// bespoke tool per task. This exercise gives Claude three deliberately
// generic, read-only tools scoped to this repo's own src/ and docs/
// folders -- list, read, search -- and an underspecified goal nobody
// wrote explicit logic for: find every exercise that runs concurrent
// Claude calls with Promise.all, and explain what each one
// parallelizes. Nothing in this file knows the answer in advance --
// Claude has to search, read, and synthesize it using tools built for
// no specific task at all.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const REPO_ROOT = process.cwd();
const ALLOWED_DIRS = ["src", "docs"];

// An abstract "read any file" tool needs its own boundary -- nothing
// about the tool's schema stops Claude from asking for "../.env"
// instead of a file under src/ or docs/, so every tool below
// re-validates the resolved path stays inside one of the allowed dirs.
function assertAllowedPath(relPath: string): string {
  const resolved = path.resolve(REPO_ROOT, relPath);
  const withinAllowedDir = ALLOWED_DIRS.some((dir) => {
    const dirPath = path.resolve(REPO_ROOT, dir);
    return resolved === dirPath || resolved.startsWith(dirPath + path.sep);
  });
  if (!withinAllowedDir) {
    throw new Error(
      `Path "${relPath}" is outside the allowed directories (${ALLOWED_DIRS.join(", ")})`,
    );
  }
  return resolved;
}

function listFiles(dir: string): string[] {
  const absDir = assertAllowedPath(dir);
  const results: string[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      const entryPath = path.join(current, entry);
      const stat = statSync(entryPath);
      if (stat.isDirectory()) {
        walk(entryPath);
      } else {
        results.push(path.relative(REPO_ROOT, entryPath));
      }
    }
  };
  walk(absDir);
  return results;
}

function readFileTool(relPath: string): string {
  return readFileSync(assertAllowedPath(relPath), "utf-8");
}

interface SearchMatch {
  file: string;
  line: number;
  text: string;
}

function searchFiles(query: string): SearchMatch[] {
  const matches: SearchMatch[] = [];
  const lowerQuery = query.toLowerCase();
  for (const dir of ALLOWED_DIRS) {
    for (const relPath of listFiles(dir)) {
      const content = readFileSync(path.resolve(REPO_ROOT, relPath), "utf-8");
      content.split("\n").forEach((lineText, index) => {
        if (lineText.toLowerCase().includes(lowerQuery)) {
          matches.push({ file: relPath, line: index + 1, text: lineText.trim() });
        }
      });
    }
  }
  return matches;
}

// Three generic tools, none of which know anything about "finding
// parallelization" specifically -- that combination is entirely
// Claude's to figure out.
const TOOLS: Anthropic.Tool[] = [
  {
    name: "list_files",
    description:
      'List every file under a directory of this repo. Only "src" or "docs" are allowed.',
    input_schema: {
      type: "object",
      properties: { dir: { type: "string", description: '"src" or "docs"' } },
      required: ["dir"],
    },
  },
  {
    name: "read_file",
    description:
      'Read a file\'s full contents. Path must be repo-relative, under "src" or "docs", e.g. "src/0029_parallelization_workflow.ts".',
    input_schema: {
      type: "object",
      properties: { path: { type: "string", description: "Repo-relative file path" } },
      required: ["path"],
    },
  },
  {
    name: "search_files",
    description:
      'Search for a literal, case-insensitive string across every file under "src" and "docs". Returns each match\'s file, line number, and line text.',
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Literal text to search for" } },
      required: ["query"],
    },
  },
];

function runTool(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case "list_files":
      return JSON.stringify(listFiles(input.dir as string));
    case "read_file":
      return readFileTool(input.path as string);
    case "search_files":
      return JSON.stringify(searchFiles(input.query as string));
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function runTools(response: Anthropic.Message): Anthropic.ToolResultBlockParam[] {
  const toolUseBlocks = response.content.filter(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );

  return toolUseBlocks.map((block) => {
    try {
      const result = runTool(block.name, block.input as Record<string, unknown>);
      const preview =
        result.length > 200 ? `${result.slice(0, 200)}... (${result.length} chars)` : result;
      console.log(`  ran ${block.name}(${JSON.stringify(block.input)}) -> ${preview}`);
      return { type: "tool_result", tool_use_id: block.id, content: result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ran ${block.name}(${JSON.stringify(block.input)}) -> ERROR: ${message}`);
      return {
        type: "tool_result",
        tool_use_id: block.id,
        content: message,
        is_error: true,
      };
    }
  });
}

async function runConversation(
  messages: Anthropic.MessageParam[],
  maxIterations = 15,
): Promise<void> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1500,
      tools: TOOLS,
      messages,
    });
    messages.push({ role: "assistant", content: response.content });

    for (const block of response.content) {
      if (block.type === "text") console.log(`\nClaude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") return;

    const toolResults = runTools(response);
    messages.push({ role: "user", content: toolResults });
  }

  console.log(`  stopped after hitting maxIterations (${maxIterations}) without a final answer`);
}

async function main() {
  const goal = `Find every exercise file in this repo (under src/) that makes multiple Claude API calls concurrently using Promise.all, and for each one, briefly explain what it's parallelizing (one sentence each). I haven't told you which files these are, how many there might be, or what to search for beyond that -- figure it out yourself using the tools you have.`;

  console.log(`Goal: ${goal}\n`);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: goal }];
  await runConversation(messages);
}

main();
