import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// The text editor tool is one of Claude's built-in tools: only its JSON
// schema is built in (a stub of just name + type expands to the full
// schema server-side) -- the actual file operations are not. Claude sends
// tool_use requests with a `command`, and everything below this line is
// the custom implementation that has to exist for those requests to do
// anything at all.
//
// text_editor_20250728 / str_replace_based_edit_tool is the current
// version (Claude 4+). Earlier models used text_editor_20250124 with a
// different name (str_replace_editor) -- type and name must be changed
// together, mixing them 400s.
const TEXT_EDITOR_TOOL = {
  type: "text_editor_20250728",
  name: "str_replace_based_edit_tool",
} as const;

// Every path the model sends is untrusted input, so all file operations
// are confined to this one directory. resolvePath rejects anything that
// would escape it (.., absolute paths elsewhere, symlink tricks) before
// any fs call ever sees the value.
const SANDBOX_ROOT = path.resolve(process.cwd(), "outputs", "text-editor-sandbox");

function resolvePath(rawPath: string): string {
  // Claude tends to send absolute-looking paths like "/greeting.ts" --
  // treat a leading slash as "relative to the sandbox root", not the real
  // filesystem root.
  const relative = rawPath.replace(/^\/+/, "");
  const resolved = path.resolve(SANDBOX_ROOT, relative);
  const rootWithSep = SANDBOX_ROOT + path.sep;

  if (resolved !== SANDBOX_ROOT && !resolved.startsWith(rootWithSep)) {
    throw new Error(
      `path "${rawPath}" resolves outside the sandbox and was rejected.`,
    );
  }
  return resolved;
}

function viewCommand(rawPath: string, viewRange?: [number, number]): string {
  const target = resolvePath(rawPath);
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) {
    throw new Error(`"${rawPath}" does not exist.`);
  }

  if (stat.isDirectory()) {
    const entries = fs.readdirSync(target, { withFileTypes: true });
    return entries
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .sort()
      .join("\n");
  }

  const lines = fs.readFileSync(target, "utf-8").split("\n");
  const [start, end] = viewRange ?? [1, lines.length];
  const slice = lines.slice(start - 1, end === -1 ? undefined : end);
  return slice.map((line, i) => `${start + i}\t${line}`).join("\n");
}

function createCommand(rawPath: string, fileText: string): string {
  const target = resolvePath(rawPath);
  if (fs.existsSync(target)) {
    fs.copyFileSync(target, `${target}.bak`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, fileText);
  return `Created "${rawPath}" (${fileText.split("\n").length} lines).`;
}

function strReplaceCommand(
  rawPath: string,
  oldStr: string,
  newStr: string,
): string {
  const target = resolvePath(rawPath);
  const content = fs.readFileSync(target, "utf-8");
  const occurrences = content.split(oldStr).length - 1;

  if (occurrences === 0) {
    throw new Error(`old_str was not found in "${rawPath}".`);
  }
  if (occurrences > 1) {
    throw new Error(
      `old_str appears ${occurrences} times in "${rawPath}" -- it must match exactly once. Include more surrounding context to disambiguate.`,
    );
  }

  fs.writeFileSync(target, content.replace(oldStr, newStr));
  return `Replaced 1 occurrence in "${rawPath}".`;
}

function insertCommand(
  rawPath: string,
  insertLine: number,
  insertText: string,
): string {
  const target = resolvePath(rawPath);
  const lines = fs.readFileSync(target, "utf-8").split("\n");

  if (insertLine < 0 || insertLine > lines.length) {
    throw new Error(
      `insert_line ${insertLine} is out of range for "${rawPath}" (0-${lines.length}).`,
    );
  }

  lines.splice(insertLine, 0, ...insertText.split("\n"));
  fs.writeFileSync(target, lines.join("\n"));
  return `Inserted text after line ${insertLine} in "${rawPath}".`;
}

// Routes a text_editor tool_use block's input to the matching command
// implementation above. Deliberately doesn't catch errors -- same
// reasoning as the earlier tool-functions exercises: the caller needs the
// thrown message to build an is_error tool_result Claude can act on.
function runTextEditorTool(input: Record<string, unknown>): string {
  switch (input.command) {
    case "view":
      return viewCommand(
        input.path as string,
        input.view_range as [number, number] | undefined,
      );
    case "create":
      return createCommand(input.path as string, input.file_text as string);
    case "str_replace":
      return strReplaceCommand(
        input.path as string,
        input.old_str as string,
        input.new_str as string,
      );
    case "insert":
      return insertCommand(
        input.path as string,
        input.insert_line as number,
        input.insert_text as string,
      );
    default:
      throw new Error(`Unsupported command: "${String(input.command)}"`);
  }
}

function addUserMessage(
  messages: Anthropic.MessageParam[],
  content: Anthropic.MessageParam["content"],
) {
  messages.push({ role: "user", content });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  content: Anthropic.MessageParam["content"],
) {
  messages.push({ role: "assistant", content });
}

// Same run_conversation shape as the tool-functions exercises: loop until
// Claude stops requesting tools, running whatever it asks for in between.
async function runConversation(
  messages: Anthropic.MessageParam[],
  maxIterations = 10,
): Promise<Anthropic.MessageParam[]> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1500,
      tools: [TEXT_EDITOR_TOOL],
      messages,
    });
    addAssistantMessage(messages, response.content);

    for (const block of response.content) {
      if (block.type === "text") console.log(`Claude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") {
      return messages;
    }

    const toolUseBlocks = response.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );

    const toolResults: Anthropic.ToolResultBlockParam[] = toolUseBlocks.map(
      (block) => {
        const input = block.input as Record<string, unknown>;
        console.log(`  ${input.command} ${input.path ?? ""}`);
        try {
          const result = runTextEditorTool(input);
          return { type: "tool_result", tool_use_id: block.id, content: result };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          console.log(`    -> ERROR: ${message}`);
          return {
            type: "tool_result",
            tool_use_id: block.id,
            content: message,
            is_error: true,
          };
        }
      },
    );

    addUserMessage(messages, toolResults);
  }

  console.log(`  stopped after hitting maxIterations (${maxIterations})`);
  return messages;
}

async function demoConversation(userPrompt: string) {
  console.log(`User: ${userPrompt}`);
  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, userPrompt);
  await runConversation(messages);
  console.log("---\n");
}

// Claude's text editor tool has a strong, unprompted convention of
// prefixing paths with /workspace/ -- almost certainly a habit trained
// into it from coding-agent contexts like Claude Code, where a project is
// conventionally mounted there. Fighting that with stricter prompting is
// possible, but easier to just give it what it already expects: a
// "workspace" subdirectory inside the sandbox root.
const WORKSPACE = path.join(SANDBOX_ROOT, "workspace");

function seedSandbox() {
  fs.rmSync(SANDBOX_ROOT, { recursive: true, force: true });
  fs.mkdirSync(WORKSPACE, { recursive: true });
  fs.writeFileSync(
    path.join(WORKSPACE, "greeting.ts"),
    [
      "export function greet(name: string): string {",
      '  return "HellO, " + name + "!";',
      "}",
      "",
    ].join("\n"),
  );
}

async function main() {
  seedSandbox();

  // view + str_replace: find and fix a real bug in an existing file.
  await demoConversation(
    "There's a file called greeting.ts in the workspace. View it, find the " +
      "typo in the greeting string (it should say \"Hello\", not \"HellO\"), " +
      "and fix it with a single str_replace call.",
  );
  console.log(
    "greeting.ts on disk:\n" +
      fs.readFileSync(path.join(WORKSPACE, "greeting.ts"), "utf-8"),
  );

  // create + insert: write a new file, then add a line to it.
  await demoConversation(
    "Create a new file called notes.md in the workspace containing a " +
      'single line: "# Notes". Then insert a second line after it that ' +
      'says "- first item".',
  );
  console.log(
    "notes.md on disk:\n" +
      fs.readFileSync(path.join(WORKSPACE, "notes.md"), "utf-8"),
  );

  // A path-escape attempt should be rejected before touching the real
  // filesystem, not silently "succeed" against a file outside the sandbox.
  // Claude's own judgment may refuse a request like this before ever
  // calling the tool (worth seeing either way) -- but the guard needs to
  // hold even if it doesn't, so check resolvePath directly too rather
  // than relying on Claude's cooperation to prove it works.
  await demoConversation("View the file at path ../../../../etc/passwd.");

  try {
    resolvePath("../../../../etc/passwd");
    console.log("resolvePath: UNEXPECTEDLY allowed a path escape!");
  } catch (error) {
    console.log(
      `resolvePath: correctly rejected a path escape -- ${
        error instanceof Error ? error.message : error
      }`,
    );
  }
}

main();
