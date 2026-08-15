// MCP section — Defining tools with MCP.
//
// Same agentic tool-use loop shape as exercise 10
// (0010_tool_functions.ts), except the tools aren't local functions --
// their schemas come from the MCP server's listTools(), and running one
// means a round trip through the MCP client (callTool) to the separate
// server process (0022_mcp_defining_tools_server.ts) instead of a local
// switch statement. Claude never knows the difference: from its side,
// these are just tools with a name, description, and input schema.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const SERVER_SCRIPT = "src/0022_mcp_defining_tools_server.ts";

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

// Same capability check as exercise 21: a server that hasn't registered
// any tools never advertises the "tools" capability, so listTools() would
// throw rather than return []. This server always registers two, but the
// guard keeps this reusable against a server that doesn't.
async function fetchTools(client: Client): Promise<Anthropic.Tool[]> {
  const hasTools = client.getServerCapabilities()?.tools !== undefined;
  if (!hasTools) return [];

  const { tools } = await client.listTools();
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema as Anthropic.Tool["input_schema"],
  }));
}

// Runs every tool_use block in a response through the MCP client and
// returns one tool_result block per call. A tool that throws (e.g. an
// unknown docId) comes back through callTool as CallToolResult.isError --
// MCP's error signaling -- which maps directly onto Anthropic's own
// tool_result.is_error rather than needing a try/catch here.
async function runTools(
  client: Client,
  response: Anthropic.Message,
): Promise<Anthropic.ToolResultBlockParam[]> {
  const toolUseBlocks = response.content.filter(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );

  const results: Anthropic.ToolResultBlockParam[] = [];
  for (const block of toolUseBlocks) {
    const toolResult = await client.callTool({
      name: block.name,
      arguments: block.input as Record<string, unknown>,
    });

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
  client: Client,
  tools: Anthropic.Tool[],
  messages: Anthropic.MessageParam[],
  maxIterations = 10,
): Promise<Anthropic.MessageParam[]> {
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

    if (response.stop_reason !== "tool_use") {
      return messages;
    }

    const toolResults = await runTools(client, response);
    addUserMessage(messages, toolResults);
  }

  console.log(
    `  stopped after hitting maxIterations (${maxIterations}) without a final answer`,
  );
  return messages;
}

async function demoConversation(
  client: Client,
  tools: Anthropic.Tool[],
  userPrompt: string,
) {
  console.log(`User: ${userPrompt}`);
  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, userPrompt);
  await runConversation(client, tools, messages);
  console.log("---\n");
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node_modules/.bin/tsx",
    args: [SERVER_SCRIPT],
  });

  const client = new Client({
    name: "anthropic-course-cli",
    version: "0.2.0",
  });
  await client.connect(transport);

  const tools = await fetchTools(client);
  console.log(`Connected to MCP server. Tools: ${tools.map((t) => t.name).join(", ")}\n`);

  // A single read -- confirms the server's fixture content is reachable
  // through the full Claude -> tool_use -> MCP callTool round trip.
  await demoConversation(client, tools, "What's in the document deposition.md?");

  // An edit followed by a read of the same doc in one conversation --
  // confirms edit_document's mutation is actually visible afterwards
  // (the in-memory docs record on the server side, not just the tool's
  // own return value).
  await demoConversation(
    client,
    tools,
    "In spec.txt, replace 'technical requirements' with 'engineering specifications', then show me the updated contents.",
  );

  // A doc id that doesn't exist -- confirms the thrown error on the
  // server surfaces as an is_error tool_result Claude can see and explain,
  // rather than crashing the client.
  await demoConversation(client, tools, "What's in nonexistent.md?");

  await client.close();
}

main();
