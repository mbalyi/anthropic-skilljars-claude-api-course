// MCP section — Defining resources.
//
// Same tool pair as 0022_mcp_defining_tools_server.ts (read + edit), but
// instead of a fixture of made-up legal-document snippets, the "doc
// store" is this project's own docs/ folder -- the real chapter
// write-ups (fundamentals.md, tools.md, rag.md, ...). Loaded into memory
// once at startup and never written back to disk, so edit_document is
// still safe to call: it mutates the server's in-memory copy only, the
// real files on disk are untouched.
//
// On top of that, two resources: a static one listing every doc's
// filename, and a templated one (docs://documents/{docId}) fetching one
// doc's contents. Tools are actions Claude chooses to invoke; resources
// are data a client can pull in directly -- the distinction the next
// lesson (wiring @-mentions into the chat) depends on.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Resolved relative to the project root, same assumption every exercise
// in this repo makes (they're all run via `npm run ...`).
const DOCS_DIR = path.resolve(process.cwd(), "docs");

const docs: Record<string, string> = Object.fromEntries(
  readdirSync(DOCS_DIR)
    .filter((file) => file.endsWith(".md"))
    .map((file) => [file, readFileSync(path.join(DOCS_DIR, file), "utf-8")]),
);

const server = new McpServer({
  name: "anthropic-course-mcp",
  version: "0.3.0",
});

server.registerTool(
  "read_doc_contents",
  {
    description:
      "Read the contents of a chapter doc from this project's docs/ folder and return it as a string.",
    inputSchema: {
      docId: z
        .string()
        .describe('Filename of the doc to read, e.g. "tools.md"'),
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
      "Edit a doc by replacing a string in its content with a new string. Edits are in-memory only for this server process -- the real file on disk is never modified.",
    inputSchema: {
      docId: z.string().describe("Filename of the doc that will be edited"),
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
      content: [{ type: "text", text: `Updated ${docId} (in-memory only)` }],
    };
  },
);

server.registerResource(
  "list_docs",
  "docs://documents",
  { mimeType: "application/json" },
  (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(Object.keys(docs)),
      },
    ],
  }),
);

server.registerResource(
  "fetch_doc",
  new ResourceTemplate("docs://documents/{docId}", { list: undefined }),
  { mimeType: "text/markdown" },
  (uri, { docId }) => {
    const id = String(docId);
    if (!(id in docs)) {
      throw new Error(`Doc with id ${id} not found`);
    }
    return {
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: docs[id] }],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main();
