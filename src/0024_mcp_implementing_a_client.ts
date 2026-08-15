// MCP section — Implementing a client.
//
// 0021 and 0022 talked to the SDK's Client directly, inline, in whatever
// file needed it. That's fine for one server, but the course's own
// architecture (core/chat.py juggling a dict[str, MCPClient] across
// several servers at once) needs a reusable wrapper with a stable,
// app-level API -- connect, list/call tools, list/get prompts, read a
// resource, disconnect -- so the rest of the app never touches the raw
// SDK types or has to re-derive the same capability guards in three
// places. MCPClient below is that wrapper, a direct port of the course's
// core/mcp_client.py.
//
// It's deliberately exercised against the *same* server as 0022
// (0022_mcp_defining_tools_server.ts, which has no prompts or resources
// registered) specifically to prove the wrapper degrades gracefully --
// listPrompts()/readResource() return empty/undefined instead of
// throwing "Method not found" -- rather than only working against a
// server that happens to implement everything.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Prompt, PromptMessage } from "@modelcontextprotocol/sdk/types.js";

export class MCPClient {
  private client: Client;
  private transport?: StdioClientTransport;

  constructor(
    private command: string,
    private args: string[],
    private env?: Record<string, string>,
  ) {
    this.client = new Client({ name: "anthropic-course-cli", version: "0.1.0" });
  }

  async connect(): Promise<void> {
    this.transport = new StdioClientTransport({
      command: this.command,
      args: this.args,
      env: this.env,
    });
    await this.client.connect(this.transport);
  }

  // Every method below checks the negotiated server capability first --
  // a server that never registered a tool/prompt/resource never
  // advertises that capability, and calling the corresponding list/read
  // method anyway throws "Method not found" rather than returning empty
  // (the bug documented in docs/mcp.md from exercise 21). Centralizing
  // the guard here means callers just get an empty result back, the way
  // they'd expect from "list what's there".

  async listTools(): Promise<Anthropic.Tool[]> {
    if (!this.client.getServerCapabilities()?.tools) return [];
    const { tools } = await this.client.listTools();
    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      input_schema: tool.inputSchema as Anthropic.Tool["input_schema"],
    }));
  }

  async callTool(name: string, input: Record<string, unknown>) {
    return this.client.callTool({ name, arguments: input });
  }

  async listPrompts(): Promise<Prompt[]> {
    if (!this.client.getServerCapabilities()?.prompts) return [];
    const { prompts } = await this.client.listPrompts();
    return prompts;
  }

  async getPrompt(
    name: string,
    args: Record<string, string>,
  ): Promise<PromptMessage[]> {
    const { messages } = await this.client.getPrompt({
      name,
      arguments: args,
    });
    return messages;
  }

  // Mirrors the Python original's behavior: only text resources are
  // handled, and a JSON mime type gets parsed rather than returned as a
  // raw string, since callers generally want the structured value (e.g.
  // a list of doc ids) rather than having to JSON.parse it themselves.
  async readResource(uri: string): Promise<unknown> {
    if (!this.client.getServerCapabilities()?.resources) return undefined;

    const { contents } = await this.client.readResource({ uri });
    const [resource] = contents;
    if (!resource || !("text" in resource)) return undefined;

    if (resource.mimeType === "application/json") {
      return JSON.parse(resource.text);
    }
    return resource.text;
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

const SERVER_SCRIPT = "src/0022_mcp_defining_tools_server.ts";

async function main() {
  const mcpClient = new MCPClient("node_modules/.bin/tsx", [SERVER_SCRIPT]);
  await mcpClient.connect();

  const tools = await mcpClient.listTools();
  console.log(`listTools() -> ${tools.map((t) => t.name).join(", ")}`);

  const toolResult = await mcpClient.callTool("read_doc_contents", {
    docId: "deposition.md",
  });
  const [textBlock] = toolResult.content as Array<{ text?: string }>;
  console.log(`callTool("read_doc_contents") -> ${textBlock?.text}`);

  // This server never registers a prompt or a resource -- these should
  // come back empty/undefined, not throw, proving the capability guards
  // above actually work rather than just happening to avoid the one case
  // exercise 21 hit.
  const prompts = await mcpClient.listPrompts();
  console.log(`listPrompts() -> [${prompts.length} prompts] (server has none yet)`);

  const resource = await mcpClient.readResource("docs://documents");
  console.log(
    `readResource("docs://documents") -> ${resource === undefined ? "undefined (server has no resources yet)" : JSON.stringify(resource)}`,
  );

  await mcpClient.close();
}

// Exercise 25 imports MCPClient from this file -- guard main() so that
// import doesn't also re-run this file's own demo as a side effect.
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
