// MCP section — Defining prompts.
//
// listPrompts() has returned [] since exercise 24, against every server
// that came before this one -- none of them registered a prompt. This
// exercise finally has one to fetch: "format", from
// 0027_mcp_defining_prompts_server.ts. A prompt isn't something Claude
// decides to invoke the way a tool is -- the *client* asks the server for
// it by name up front, gets back a ready-made list of messages, and those
// messages seed the conversation. What Claude does with the resulting
// instruction (here: call edit_document) still goes through the normal
// agentic tool-use loop from exercise 22 -- prompts, tools, and resources
// all compose, they aren't separate systems.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import type { PromptMessage } from "@modelcontextprotocol/sdk/types.js";
import { MCPClient } from "./0024_mcp_implementing_a_client.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const SERVER_SCRIPT = "src/0027_mcp_defining_prompts_server.ts";
// The smallest chapter doc, kept small deliberately to keep this demo's
// tokens (and the diff you have to read) short.
const TARGET_DOC = "structured-output.md";

function promptMessageToParam(message: PromptMessage): Anthropic.MessageParam {
  const text = message.content.type === "text" ? message.content.text : "";
  return { role: message.role, content: text };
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

// Same shape as exercise 22's runTools/runConversation, just routed
// through the MCPClient wrapper instead of the raw SDK Client.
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
    addAssistantMessage(messages, response.content);

    for (const block of response.content) {
      if (block.type === "text") console.log(`Claude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") return;

    const toolResults = await runTools(client, response);
    addUserMessage(messages, toolResults);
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
  console.log(`listPrompts() -> ${prompts.map((p) => p.name).join(", ")}`);

  const before = (await client.readResource(
    `docs://documents/${TARGET_DOC}`,
  )) as string;
  console.log(`\n${TARGET_DOC} before:\n${before.split("\n").slice(0, 4).join("\n")}\n...\n`);

  // The server wrote this instruction once, carefully -- getPrompt()
  // fetches it by name rather than the caller having to compose an
  // equally good version of "please reformat this doc" from scratch.
  const promptMessages = await client.getPrompt("format", {
    docId: TARGET_DOC,
  });
  const messages = promptMessages.map(promptMessageToParam);

  await runConversation(client, tools, messages);

  const after = (await client.readResource(
    `docs://documents/${TARGET_DOC}`,
  )) as string;
  console.log(`\n${TARGET_DOC} after:\n${after.split("\n").slice(0, 8).join("\n")}\n...`);
  console.log(`\nContent actually changed: ${before !== after}`);

  await client.close();
}

main();
