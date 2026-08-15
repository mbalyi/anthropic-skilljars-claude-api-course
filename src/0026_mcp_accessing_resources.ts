// MCP section — Accessing resources.
//
// Exercise 22 gave Claude a read_doc_contents *tool* -- Claude decides to
// call it, a round trip happens, the result comes back as a tool_result.
// This exercise is the other way resources get used: the application
// itself notices an "@tools.md" mention in the user's message, resolves
// it through MCPClient.readResource() (built in exercise 24, pointed at
// real content since exercise 25), and splices the content straight into
// the prompt before it ever reaches Claude. No tools are passed to the
// chat() call below at all -- there's nothing for Claude to decide or
// call, the context is just already there.
//
// An interactive REPL, same shape as exercise 3's chat loop, rather than
// a fixed set of demo questions -- so you can actually try your own
// @-mentions against this project's real docs/ folder. As a side effect
// of being a long-running loop, the MCP server this script spawns stays
// up for as long as the REPL does; open `npm run mcp-inspector-resources`
// in another terminal at any point to poke at that same server script
// (a separate instance, since stdio only ever has one client -- but the
// same docs/ content).
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { MCPClient } from "./0024_mcp_implementing_a_client.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const SERVER_SCRIPT = "src/0025_mcp_defining_resources_server.ts";

async function listDocIds(client: MCPClient): Promise<string[]> {
  const ids = await client.readResource("docs://documents");
  return (ids as string[] | undefined) ?? [];
}

async function getDocContent(client: MCPClient, docId: string): Promise<string> {
  const content = await client.readResource(`docs://documents/${docId}`);
  return (content as string | undefined) ?? "";
}

// Pulls every "@filename" mention out of a query and resolves each one
// that matches a real doc id to its content, wrapped so multiple
// mentions in one query don't bleed into each other. A mention that
// doesn't match any known doc id is silently dropped -- not an error,
// just nothing to attach -- the same behavior as the course original.
//
// Matches "word characters, dots, and hyphens" after the @ specifically
// so trailing punctuation doesn't get swept in -- splitting on
// whitespace instead captured "tools.md," (with the comma) out of
// "@tools.md, which...", which never matches the real doc id "tools.md"
// and silently fails the mention.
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

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  text: string,
) {
  messages.push({ role: "assistant", content: text });
}

async function chat(messages: Anthropic.MessageParam[]): Promise<string> {
  const response = await anthropic.messages.create({
    model,
    max_tokens: 1000,
    // Deliberately no `tools` here -- proves the answer comes from
    // context spliced into the prompt, not from a tool_use round trip.
    messages,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const client = new MCPClient("node_modules/.bin/tsx", [SERVER_SCRIPT]);
  await client.connect();

  const docIds = await listDocIds(client);
  console.log(`Connected to MCP server. Docs available via @-mention: ${docIds.join(", ")}\n`);
  console.log(
    'Chat with Claude. Mention a doc with "@filename" (e.g. "What\'s in @mcp.md?")\n' +
      "to pull its content into context -- no tool call needed. Type 'quit' or 'exit' to stop.\n",
  );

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

    const context = await extractResourceContext(client, userInput);
    if (context) {
      console.log("  (resolved @-mention(s) into context, no tool call)");
    }
    // Immediate feedback before the API call -- without this, hitting
    // Enter produces total silence for several seconds (however long the
    // response takes to generate), which reads as "hung" rather than
    // "working" from a plain terminal with no spinner.
    process.stdout.write("  ...thinking\n");

    addUserMessage(messages, buildPrompt(userInput, context));
    const answer = await chat(messages);
    addAssistantMessage(messages, answer);
    console.log(`\nClaude: ${answer}\n`);
  }

  rl.close();
  await client.close();
}

main();
