import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// PDF support is a step up from image support: Claude reads a PDF as BOTH
// its extracted text AND a rendered image of each page, in the same
// request. That's what makes it able to answer questions about a chart,
// diagram, or table layout that plain text extraction would flatten or
// lose entirely -- not just "what does the text say" but "what does the
// page look like."
const PDF_PATH = path.join(process.cwd(), "assets", "pdfs", "earth.pdf");

function encodePdf(): string {
  return fs.readFileSync(PDF_PATH).toString("base64");
}

// `citations: { enabled: true }` asks Claude to attach a source location
// (page number range) to claims it draws from this document, the same
// citation mechanism the web search tool uses for URLs -- here scoped to
// pages instead.
function documentBlock(base64: string): Anthropic.DocumentBlockParam {
  return {
    type: "document",
    source: {
      type: "base64",
      media_type: "application/pdf",
      data: base64,
    },
    title: "earth.pdf",
    citations: { enabled: true },
  };
}

// Citations locations are shaped differently depending on the source
// document type: a PDF cites a page range, a plain-text document cites a
// character range, and a "content" document (pre-chunked blocks) cites a
// range of block indices. Same `citations: { enabled: true }` switch,
// three different location shapes to render.
function renderResponse(response: Anthropic.Message) {
  for (const block of response.content) {
    if (block.type !== "text") continue;
    console.log(block.text.trim());
    const citations = block.citations ?? [];
    for (const citation of citations) {
      const snippet = citation.cited_text.trim().slice(0, 80);
      if (citation.type === "page_location") {
        const pages =
          citation.start_page_number === citation.end_page_number - 1
            ? `p.${citation.start_page_number}`
            : `pp.${citation.start_page_number}-${citation.end_page_number - 1}`;
        console.log(`  [cited ${pages}: "${snippet}..."]`);
      } else if (citation.type === "char_location") {
        console.log(
          `  [cited chars ${citation.start_char_index}-${citation.end_char_index}: "${snippet}..."]`,
        );
      } else if (citation.type === "content_block_location") {
        console.log(
          `  [cited block ${citation.start_block_index}-${citation.end_block_index - 1}: "${snippet}..."]`,
        );
      }
    }
  }
}

// Demo 1: text-level Q&A with citations, so answers are traceable back to
// a specific page instead of being taken on faith.
async function demoPdfQA() {
  console.log("=== PDF text Q&A with citations ===\n");

  const base64 = encodePdf();
  const response = await client.messages.create({
    model,
    max_tokens: 800,
    messages: [
      {
        role: "user",
        content: [
          documentBlock(base64),
          {
            type: "text",
            text: "In two or three sentences, what is this document about? Cite the pages you drew that from.",
          },
        ],
      },
    ],
  });

  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

// Demo 2: visual understanding -- ask about layout/figures, which only
// works because Claude also sees each page rendered as an image, not just
// its extracted text.
async function demoPdfVisualUnderstanding() {
  console.log("=== PDF visual understanding (page layout, figures) ===\n");

  const base64 = encodePdf();
  const response = await client.messages.create({
    model,
    max_tokens: 800,
    messages: [
      {
        role: "user",
        content: [
          documentBlock(base64),
          {
            type: "text",
            text:
              "Does this document contain any diagrams, photos, or figures " +
              "(as opposed to plain paragraph text)? If so, describe what's " +
              "shown and which page it's on.",
          },
        ],
      },
    ],
  });

  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

// --- Citations on other document source types ---

const REPORT_PATH = path.join(process.cwd(), "assets", "report.md");

// Plain text source -> citations report character offsets into that text.
// Simplest form: no chunking decisions to make, Claude finds the exact
// span itself.
function textDocumentBlock(text: string, title: string): Anthropic.DocumentBlockParam {
  return {
    type: "document",
    source: {
      type: "text",
      media_type: "text/plain",
      data: text,
    },
    title,
    citations: { enabled: true },
  };
}

// "content" source -> the caller supplies the chunk boundaries up front as
// a list of content blocks, and citations reference block *indices*
// instead of character offsets. Useful when chunking is already meaningful
// (e.g. one block per section, per src/0014_text_chunking_strategies.ts) --
// citations then point at whole retrieval units instead of arbitrary spans.
function customContentDocumentBlock(
  chunks: string[],
  title: string,
): Anthropic.DocumentBlockParam {
  return {
    type: "document",
    source: {
      type: "content",
      content: chunks.map((text) => ({ type: "text", text })),
    },
    title,
    citations: { enabled: true },
  };
}

function chunkBySection(markdown: string): string[] {
  return markdown
    .split(/\n(?=## )/)
    .map((section) => section.trim())
    .filter(Boolean);
}

// Demo 3: plain text document, char_location citations.
async function demoTextCitations() {
  console.log("=== Plain text document: char_location citations ===\n");

  const report = fs.readFileSync(REPORT_PATH, "utf-8");
  const response = await client.messages.create({
    model,
    max_tokens: 800,
    messages: [
      {
        role: "user",
        content: [
          textDocumentBlock(report, "report.md"),
          {
            type: "text",
            text: "What incident ID is referenced in the cybersecurity section, and what happened?",
          },
        ],
      },
    ],
  });

  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

// Demo 4: pre-chunked "content" document, content_block_location citations
// -- each cite points at one of our own section chunks by index, not a raw
// character range.
async function demoCustomContentCitations() {
  console.log("=== Custom content document: content_block_location citations ===\n");

  const report = fs.readFileSync(REPORT_PATH, "utf-8");
  const sections = chunkBySection(report);
  const response = await client.messages.create({
    model,
    max_tokens: 800,
    messages: [
      {
        role: "user",
        content: [
          customContentDocumentBlock(sections, "report.md (chunked by section)"),
          {
            type: "text",
            text: "Summarize the financial analysis section in one sentence.",
          },
        ],
      },
    ],
  });

  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

async function main() {
  await demoPdfQA();
  await demoPdfVisualUnderstanding();
  await demoTextCitations();
  await demoCustomContentCitations();
}

main();
