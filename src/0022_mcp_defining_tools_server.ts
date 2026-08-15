// MCP section — Defining tools with MCP.
//
// Builds on the bare server from 0021_mcp_project_setup_server.ts by
// registering two tools against an in-memory "document store" -- the same
// fixture data and tool pair (read + edit) as the course's Python
// mcp_server.py, so the client side can be exercised against real,
// stateful behavior (an edit made by one tool call is visible to a
// subsequent read).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const docs: Record<string, string> = {
  "deposition.md":
    "This deposition covers the testimony of Angela Smith, P.E.",
  "report.pdf": "The report details the state of a 20m condenser tower.",
  "financials.docx":
    "These financials outline the project's budget and expenditures.",
  "outlook.pdf":
    "This document presents the projected future performance of the system.",
  "plan.md": "The plan outlines the steps for the project's implementation.",
  "spec.txt":
    "These specifications define the technical requirements for the equipment.",
};

const server = new McpServer({
  name: "anthropic-course-mcp",
  version: "0.2.0",
});

server.registerTool(
  "read_doc_contents",
  {
    description: "Read the contents of a document and return it as a string.",
    inputSchema: {
      docId: z.string().describe("Id of the document to read"),
    },
  },
  ({ docId }) => {
    if (!(docId in docs)) {
      throw new Error(`Doc with id ${docId} not found`);
    }
    return { content: [{ type: "text", text: docs[docId] }] };
  },
);

server.registerTool(
  "edit_document",
  {
    description:
      "Edit a document by replacing a string in the document's content with a new string.",
    inputSchema: {
      docId: z.string().describe("Id of the document that will be edited"),
      oldStr: z
        .string()
        .describe(
          "The text to replace. Must match exactly, including whitespace",
        ),
      newStr: z
        .string()
        .describe("The new text to insert in place of the old text"),
    },
  },
  ({ docId, oldStr, newStr }) => {
    if (!(docId in docs)) {
      throw new Error(`Doc with id ${docId} not found`);
    }
    docs[docId] = docs[docId].replaceAll(oldStr, newStr);
    return {
      content: [{ type: "text", text: `Updated ${docId}` }],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main();
