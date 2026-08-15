// Agents and Workflows — Routing workflows.
//
// The course's own example routes video-script requests by genre
// (educational vs. comedy vs. vlog, ...). This applies the identical
// two-step shape to something this repo already has real categories
// for: a question about the repo gets routed to exactly one chapter doc
// -- not all eleven -- based on what it's actually about, then answered
// using only that chapter's content as context.
//
// Step 1 (the router): one cheap Claude call classifies the question
// into a category.
// Step 2 (the specialized pipeline): only the matching chapter doc gets
// loaded and passed as context -- the other ten never enter the request
// at all, which is the actual point of routing over just stuffing every
// chapter into every request "to be safe".
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const DOCS_DIR = path.resolve(process.cwd(), "docs");

const CATEGORIES: Record<string, string> = {
  Fundamentals: "fundamentals.md",
  "Structured Output": "structured-output.md",
  "Prompt Engineering": "prompt-engineering.md",
  Tools: "tools.md",
  RAG: "rag.md",
  "Extended Thinking": "extended-thinking.md",
  Multimodal: "multimodal.md",
  "Prompt Caching": "prompt-caching.md",
  "Code Execution": "code-execution.md",
  MCP: "mcp.md",
  "Agents and Workflows": "agents-and-workflows.md",
};

// Step 1: categorize only -- deliberately cheap (max_tokens: 20), since
// the router's only job is picking one of eleven labels, not answering
// anything.
async function routeQuestion(question: string): Promise<string> {
  const categoryList = Object.keys(CATEGORIES)
    .map((c) => `- ${c}`)
    .join("\n");

  const response = await client.messages.create({
    model,
    max_tokens: 20,
    messages: [
      {
        role: "user",
        content: `Categorize which chapter of this course repo a user's question is about.\n\n<question>\n${question}\n</question>\n\n<categories>\n${categoryList}\n</categories>\n\nRespond with ONLY the category name, exactly as listed, nothing else.`,
      },
    ],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text.trim() ?? "";
}

// Step 2: the specialized pipeline -- only reachable once a category is
// known, and only that one chapter's content goes into the request.
async function answerFromCategory(
  category: string,
  question: string,
): Promise<string> {
  const docContent = readFileSync(
    path.join(DOCS_DIR, CATEGORIES[category]),
    "utf-8",
  );

  const response = await client.messages.create({
    model,
    max_tokens: 400,
    system: `You are answering questions specifically about the "${category}" chapter of a TypeScript reimplementation of an Anthropic API course. Use only the provided chapter content -- don't speculate about other chapters you haven't been given.`,
    messages: [
      {
        role: "user",
        content: `<chapter_doc>\n${docContent}\n</chapter_doc>\n\n<question>\n${question}\n</question>`,
      },
    ],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function demoRoute(question: string) {
  console.log(`Question: ${question}`);

  const category = await routeQuestion(question);
  const isKnownCategory = category in CATEGORIES;
  console.log(
    `  Router chose: "${category}"${isKnownCategory ? "" : " (!! not a recognized category)"}`,
  );

  if (!isKnownCategory) {
    console.log("  Nothing to route to -- stopping rather than guessing.\n---\n");
    return;
  }

  const allDocFiles = Object.values(CATEGORIES);
  const totalCorpusBytes = allDocFiles.reduce(
    (sum, file) => sum + readFileSync(path.join(DOCS_DIR, file), "utf-8").length,
    0,
  );
  const loadedBytes = readFileSync(
    path.join(DOCS_DIR, CATEGORIES[category]),
    "utf-8",
  ).length;
  const sharePct = ((loadedBytes / totalCorpusBytes) * 100).toFixed(1);

  console.log(
    `  Loaded only ${CATEGORIES[category]} as context: ${loadedBytes} bytes (${sharePct}% of the full ${allDocFiles.length}-chapter corpus) -- the other ${allDocFiles.length - 1} chapters never entered this request.`,
  );

  const answer = await answerFromCategory(category, question);
  console.log(`\nAnswer:\n${answer}\n---\n`);
}

async function main() {
  await demoRoute("How does prompt caching actually reduce API costs?");
  await demoRoute("What's BM25 and how does it fit into the RAG pipeline here?");
  await demoRoute("How do I register a resource on an MCP server?");
}

main();
