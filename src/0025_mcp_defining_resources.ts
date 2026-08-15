// MCP section — Defining resources.
//
// Exercise 24 built MCPClient.readResource() but only ever proved it
// returns undefined against a server with no resources registered. This
// exercises it for real, against 0025_mcp_defining_resources_server.ts's
// two resources -- which serve this project's own docs/ chapter files,
// not a fictional fixture -- and reuses the wrapper from exercise 24
// rather than hand-rolling the SDK calls again, which is exactly the
// point of having built it.
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MCPClient } from "./0024_mcp_implementing_a_client.js";

const SERVER_SCRIPT = "src/0025_mcp_defining_resources_server.ts";
const EDIT_TARGET = "tools.md";
const EDIT_OLD = "# Tool Use: Functions, Streaming, and Anthropic's Built-in Tools";
const EDIT_NEW = "# Tool Use (edited in-memory by exercise 25)";

function preview(text: string, lines = 3): string {
  return text.split("\n").slice(0, lines).join("\n");
}

async function main() {
  const mcpClient = new MCPClient("node_modules/.bin/tsx", [SERVER_SCRIPT]);
  await mcpClient.connect();

  // Static resource, application/json mime type -- MCPClient parses it
  // for us rather than handing back a raw JSON string.
  const docIds = (await mcpClient.readResource("docs://documents")) as
    | string[]
    | undefined;
  console.log(`readResource("docs://documents") -> ${JSON.stringify(docIds)}`);

  // Templated resource -- {docId} in the URI gets filled in per read,
  // unlike a tool call there's no separate "input" argument for it.
  const before = (await mcpClient.readResource(
    `docs://documents/${EDIT_TARGET}`,
  )) as string;
  console.log(`\nreadResource("docs://documents/${EDIT_TARGET}") ->\n${preview(before)}\n...`);

  // Round-trip through the edit_document tool, then re-read the same
  // resource to confirm the server's in-memory copy actually changed.
  await mcpClient.callTool("edit_document", {
    docId: EDIT_TARGET,
    oldStr: EDIT_OLD,
    newStr: EDIT_NEW,
  });
  const after = (await mcpClient.readResource(
    `docs://documents/${EDIT_TARGET}`,
  )) as string;
  console.log(`\nAfter edit_document, same resource read again ->\n${preview(after)}`);

  // Prove the edit really is in-memory only -- the real file on disk,
  // read directly (bypassing the server entirely), still has the
  // original heading.
  const realFile = readFileSync(
    path.resolve(process.cwd(), "docs", EDIT_TARGET),
    "utf-8",
  );
  console.log(
    `\nReal docs/${EDIT_TARGET} on disk still starts with the original heading: ${realFile.startsWith(EDIT_OLD)}`,
  );

  // Resources don't have a tool_result-style isError flag -- a thrown
  // error on the server surfaces as the readResource() call itself
  // rejecting, so this needs a try/catch rather than checking a field on
  // the return value the way exercise 22's tool calls did.
  try {
    await mcpClient.readResource("docs://documents/nonexistent.md");
    console.log("\nreadResource(nonexistent.md) -> unexpectedly succeeded");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`\nreadResource(nonexistent.md) -> threw: ${message}`);
  }

  await mcpClient.close();
}

main();
