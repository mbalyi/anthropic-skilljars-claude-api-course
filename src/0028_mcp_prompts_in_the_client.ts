// MCP section — Prompts in the client.
//
// Exercise 27 fetched the "format" prompt with a single hardcoded call.
// This wires it into the interactive REPL as a first-class "/command"
// syntax -- type "/format tools.md" and the client resolves it through
// MCPClient.getPrompt(), seeds the conversation with the server's canned
// instruction, and runs the same agentic tool-use loop from exercise
// 22/27 so Claude can actually carry it out. The same REPL keeps
// exercise 26's "@doc" resource-mention handling too, so commands,
// resource mentions, and tool use are all available together in one
// chat -- the way the course's own core/cli_chat.py combines them,
// rather than three separate, disconnected demos.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { PromptMessage } from "@modelcontextprotocol/sdk/types.js";
import { MCPClient } from "./0024_mcp_implementing_a_client.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const SERVER_SCRIPT = "src/0027_mcp_defining_prompts_server.ts";

// --- resource mentions ("@doc.md"), same as exercise 26 -----------------

async function listDocIds(client: MCPClient): Promise<string[]> {
  const ids = await client.readResource("docs://documents");
  return (ids as string[] | undefined) ?? [];
}

async function getDocContent(client: MCPClient, docId: string): Promise<string> {
  const content = await client.readResource(`docs://documents/${docId}`);
  return (content as string | undefined) ?? "";
}

async function extractResourceContext(
  client: MCPClient,
  query: string,
): Promise<string> {
  const mentions = [...query.matchAll(/@([\w.-]+)/g)].map((m) => m[1]);
  if (mentions.length === 0) return "";

  const docIds = await listDocIds(client);
  const parts: string[] = [];
  for (const docId of docIds) {
    if (mentions.includes(docId)) {
      const content = await getDocContent(client, docId);
      parts.push(`<document id="${docId}">\n${content}\n</document>`);
    }
  }
  return parts.join("\n");
}

function buildPrompt(query: string, context: string): string {
  if (!context) return query;

  return `The user has a question:
<query>
${query}
</query>

The following context may be useful in answering their question:
<context>
${context}
</context>

Answer the user's question directly and concisely, using the provided context where relevant. Don't mention that context was given -- just use it.`;
}

// --- prompt commands ("/format doc.md"), new in this exercise -----------

interface ParsedCommand {
  name: string;
  arg?: string;
}

// "/format tools.md" -> { name: "format", arg: "tools.md" }. Anything not
// starting with "/" isn't a command at all -- falls through to the
// resource-mention path above instead.
function parseCommand(input: string): ParsedCommand | undefined {
  if (!input.startsWith("/")) return undefined;
  const [name, arg] = input.slice(1).trim().split(/\s+/);
  return { name, arg };
}

function promptMessageToParam(message: PromptMessage): Anthropic.MessageParam {
  const text = message.content.type === "text" ? message.content.text : "";
  return { role: message.role, content: text };
}

// --- shared agentic tool-use loop, same shape as exercise 22/27 ---------

async function runTools(
  client: MCPClient,
  response: Anthropic.Message,
): Promise<Anthropic.ToolResultBlockParam[]> {
  const toolUseBlocks = response.content.filter(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );

  const results: Anthropic.ToolResultBlockParam[] = [];
  for (const block of toolUseBlocks) {
    const toolResult = await client.callTool(
      block.name,
      block.input as Record<string, unknown>,
    );
    const text = (toolResult.content as Array<{ type: string; text?: string }>)
      .filter((item) => item.type === "text")
      .map((item) => item.text ?? "")
      .join("\n");

    console.log(
      `  ${toolResult.isError ? "ERROR" : "ran"} ${block.name}(${JSON.stringify(block.input)}) -> ${text}`,
    );

    results.push({
      type: "tool_result",
      tool_use_id: block.id,
      content: text,
      is_error: toolResult.isError === true,
    });
  }
  return results;
}

async function runConversation(
  client: MCPClient,
  tools: Anthropic.Tool[],
  messages: Anthropic.MessageParam[],
  maxIterations = 10,
): Promise<void> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: 1000,
      tools,
      messages,
    });
    messages.push({ role: "assistant", content: response.content });

    for (const block of response.content) {
      if (block.type === "text") console.log(`\nClaude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") return;

    const toolResults = await runTools(client, response);
    messages.push({ role: "user", content: toolResults });
  }

  console.log(
    `  stopped after hitting maxIterations (${maxIterations}) without a final answer`,
  );
}

async function main() {
  const client = new MCPClient("node_modules/.bin/tsx", [SERVER_SCRIPT]);
  await client.connect();

  const tools = await client.listTools();
  const prompts = await client.listPrompts();
  const docIds = await listDocIds(client);

  console.log(`Connected to MCP server.`);
  console.log(`  Tools: ${tools.map((t) => t.name).join(", ")}`);
  console.log(`  Prompt commands: ${prompts.map((p) => `/${p.name}`).join(", ")}`);
  console.log(`  Docs available via @-mention: ${docIds.join(", ")}\n`);
  console.log(
    'Try "/format tools.md" to run the server\'s format prompt, or ask a\n' +
      'plain question mentioning "@filename" to pull its content into context.\n' +
      "Type 'quit' or 'exit' to stop.\n",
  );

  const messages: Anthropic.MessageParam[] = [];
  const rl = readline.createInterface({ input, output });

  while (true) {
    let userInput: string;
    try {
      userInput = await rl.question("You: ");
    } catch {
      break;
    }
    if (["quit", "exit"].includes(userInput.trim().toLowerCase())) {
      break;
    }
    if (!userInput.trim()) {
      continue;
    }

    const command = parseCommand(userInput);
    if (command) {
      const known = prompts.find((p) => p.name === command.name);
      if (!known) {
        console.log(
          `  Unknown prompt "/${command.name}". Available: ${prompts.map((p) => `/${p.name}`).join(", ")}\n`,
        );
        continue;
      }
      if (!command.arg) {
        console.log(`  "/${command.name}" needs a doc id, e.g. "/${command.name} tools.md"\n`);
        continue;
      }

      const promptMessages = await client.getPrompt(command.name, {
        docId: command.arg,
      });
      for (const message of promptMessages) {
        messages.push(promptMessageToParam(message));
      }
      console.log(
        `  (ran /${command.name} ${command.arg} -> seeded ${promptMessages.length} message(s) from the server's prompt)`,
      );
    } else {
      const context = await extractResourceContext(client, userInput);
      if (context) {
        console.log("  (resolved @-mention(s) into context)");
      }
      messages.push({ role: "user", content: buildPrompt(userInput, context) });
    }

    process.stdout.write("  ...thinking\n");
    await runConversation(client, tools, messages);
    console.log();
  }

  rl.close();
  await client.close();
}

main();
