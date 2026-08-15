// MCP section — Project setup.
//
// Before building any real MCP tools/resources/prompts, get the plumbing
// working: spawn a server subprocess, connect a client to it over stdio,
// and thread whatever tools it reports into a normal chat loop. The
// companion server (0021_mcp_project_setup_server.ts) registers zero tools
// at this stage, so this should behave exactly like the plain chat REPL
// from exercise 3 — the point is proving the client/server handshake works
// before there's anything interesting to call.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Relative to the project root, since exercises are run via `npm run ...`.
const SERVER_SCRIPT = "src/0021_mcp_project_setup_server.ts";

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  text: string,
) {
  messages.push({ role: "assistant", content: text });
}

async function chat(
  messages: Anthropic.MessageParam[],
  tools: Anthropic.Tool[],
): Promise<string> {
  const response = await anthropic.messages.create({
    model,
    max_tokens: 1000,
    messages,
    tools: tools.length > 0 ? tools : undefined,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node_modules/.bin/tsx",
    args: [SERVER_SCRIPT],
  });

  const client = new Client({
    name: "anthropic-course-cli",
    version: "0.1.0",
  });
  await client.connect(transport);

  // A server only advertises the "tools" capability once it has at least
  // one tool registered — calling listTools() beforehand throws "Method
  // not found" rather than returning an empty list, so check first.
  const hasTools = client.getServerCapabilities()?.tools !== undefined;
  const mcpTools = hasTools ? (await client.listTools()).tools : [];
  const tools: Anthropic.Tool[] = mcpTools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema as Anthropic.Tool["input_schema"],
  }));

  console.log(
    `Connected to MCP server (stdio). ${tools.length} tool(s) registered so far.\n`,
  );
  console.log("Chat with Claude. Type 'quit' or 'exit' to stop.\n");

  const messages: Anthropic.MessageParam[] = [];
  const rl = readline.createInterface({ input, output });

  while (true) {
    let userInput: string;
    try {
      userInput = await rl.question("You: ");
    } catch {
      // stdin closed (e.g. Ctrl+D or piped input ran out)
      break;
    }
    if (["quit", "exit"].includes(userInput.trim().toLowerCase())) {
      break;
    }
    if (!userInput.trim()) {
      continue;
    }

    addUserMessage(messages, userInput);
    const answer = await chat(messages, tools);
    addAssistantMessage(messages, answer);
    console.log(`\nClaude: ${answer}\n`);
  }

  rl.close();
  await client.close();
}

main();
