// A bare MCP server — no tools, resources, or prompts registered yet.
// Getting this talking to a client over stdio is the whole "Project setup"
// milestone; real capabilities get added to it in later exercises.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({
  name: "anthropic-course-mcp",
  version: "0.1.0",
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main();
