// MCP section — Defining prompts.
//
// Same tools and doc fixture as 0025_mcp_defining_resources_server.ts
// (real docs/*.md files, loaded in-memory, edits never touch disk), plus
// one prompt: "format". A prompt isn't a tool the model decides to call —
// it's a canned, pre-written instruction the *client* asks for by name,
// which the server hands back as ready-to-send messages. The point is
// quality and consistency: a server author can spend real effort getting
// one instruction right once, instead of every caller re-inventing their
// own (worse) version of the same request each time.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const DOCS_DIR = path.resolve(process.cwd(), "docs");

const docs: Record<string, string> = Object.fromEntries(
  readdirSync(DOCS_DIR)
    .filter((file) => file.endsWith(".md"))
    .map((file) => [file, readFileSync(path.join(DOCS_DIR, file), "utf-8")]),
);

const server = new McpServer({
  name: "anthropic-course-mcp",
  version: "0.4.0",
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

// The lesson's own worked example is a "format as markdown" prompt --
// this project's docs are already markdown, so the useful version of
// that same idea is a light structural tidy-up instead: add headers,
// bullets, or a table where it genuinely clarifies something, without
// touching the actual technical content. Same shape either way: a
// carefully worded instruction, written once here, that every caller
// gets for free instead of writing their own weaker version of it.
server.registerPrompt(
  "format",
  {
    description:
      "Lightly reformats a project chapter doc for clarity -- tightening structure with headers, bullet points, or a table where it genuinely helps.",
    argsSchema: {
      docId: z.string().describe("Id of the document to format"),
    },
  },
  ({ docId }) => {
    const prompt = `Your goal is to lightly reformat a project chapter doc for clarity.

The id of the document you need to reformat is:
<document_id>
${docId}
</document_id>

Tighten structure with headers, bullet points, or a table where it genuinely helps -- but don't change the meaning of the doc, remove technical content, or rewrite prose that's already clear.
Use the 'edit_document' tool to make the edit. After the document has been edited, respond with a one-sentence summary of what changed. Don't explain further.`;

    return {
      messages: [{ role: "user", content: { type: "text", text: prompt } }],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main();
