import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Prompt caching lets a large, static block of context (a system prompt,
// a document, a tool list) be written to a server-side cache once and
// then re-read cheaply on later requests, instead of being reprocessed
// (and re-billed at full input price) every single call. It's opt-in per
// content block via `cache_control`, and only pays off on blocks past a
// minimum size (1024 tokens on Sonnet/Opus, 2048 on Haiku) -- caching a
// two-sentence system prompt does nothing.
const REPORT = fs.readFileSync(path.join(process.cwd(), "assets", "report.md"), "utf-8");

// `{ type: "ephemeral" }` is the only cache type today; `ttl` picks how
// long a cache entry survives since it was last read -- "5m" (default) or
// "1h". Omitting ttl is the same as "5m".
function cachedSystemBlock(ttl?: "5m" | "1h"): Anthropic.TextBlockParam {
  return {
    type: "text",
    text: `You are a research analyst assistant. Use the following report to answer questions.\n\n${REPORT}`,
    cache_control: ttl ? { type: "ephemeral", ttl } : { type: "ephemeral" },
  };
}

function logUsage(label: string, usage: Anthropic.Usage, elapsedMs: number) {
  console.log(
    `[${label}] input=${usage.input_tokens} output=${usage.output_tokens} ` +
      `cache_write=${usage.cache_creation_input_tokens ?? 0} ` +
      `cache_read=${usage.cache_read_input_tokens ?? 0} ` +
      `(${elapsedMs}ms)`,
  );
  if (usage.cache_creation) {
    console.log(
      `  cache_creation breakdown: 5m=${usage.cache_creation.ephemeral_5m_input_tokens} ` +
        `1h=${usage.cache_creation.ephemeral_1h_input_tokens}`,
    );
  }
}

async function ask(question: string, ttl?: "5m" | "1h") {
  const start = Date.now();
  const response = await client.messages.create({
    model,
    max_tokens: 300,
    system: [cachedSystemBlock(ttl)],
    messages: [{ role: "user", content: question }],
  });
  const elapsedMs = Date.now() - start;
  return { response, elapsedMs };
}

// Demo 1: first call writes the cache (cache_creation_input_tokens > 0,
// cache_read_input_tokens = 0). A second call with the identical cached
// block -- even with a different question -- reads from the cache instead
// (cache_read_input_tokens > 0, cache_creation ~0), and should be
// noticeably faster since the model skips reprocessing the report text.
async function demoCacheWriteThenRead() {
  console.log("=== Cache write, then cache read ===\n");

  const first = await ask("In one sentence, what incident does Section 10 describe?");
  console.log(`Q1: In one sentence, what incident does Section 10 describe?`);
  console.log(first.response.content.find((b) => b.type === "text")?.text.trim());
  logUsage("call 1 (cache MISS -- writes cache)", first.response.usage, first.elapsedMs);

  const second = await ask("In one sentence, what does Section 3 cover?");
  console.log(`\nQ2: In one sentence, what does Section 3 cover?`);
  console.log(second.response.content.find((b) => b.type === "text")?.text.trim());
  logUsage("call 2 (cache HIT -- reads cache)", second.response.usage, second.elapsedMs);

  console.log();
}

// Demo 2: a request with NO cache_control on the same content, as a
// baseline -- every call reprocesses the full report from scratch, so
// there's nothing to read from and nothing gets written either.
async function demoUncachedBaseline() {
  console.log("=== Baseline: same content, no cache_control ===\n");

  const start = Date.now();
  const response = await client.messages.create({
    model,
    max_tokens: 300,
    system: `You are a research analyst assistant. Use the following report to answer questions.\n\n${REPORT}`,
    messages: [{ role: "user", content: "In one sentence, what does Section 5 cover?" }],
  });
  const elapsedMs = Date.now() - start;

  console.log(response.content.find((b) => b.type === "text")?.text.trim());
  logUsage("uncached call", response.usage, elapsedMs);
  console.log();
}

// Demo 3: opting into the longer 1-hour cache lifetime, useful when calls
// against the same static context are spaced further apart than 5 minutes
// (e.g. a slow user-facing chat session) at a higher cache-write cost.
async function demoOneHourTtl() {
  console.log("=== 1-hour cache TTL ===\n");

  const { response, elapsedMs } = await ask(
    "In one sentence, what does Section 7 cover?",
    "1h",
  );
  console.log(response.content.find((b) => b.type === "text")?.text.trim());
  logUsage("call with ttl=1h", response.usage, elapsedMs);
  console.log();
}

async function main() {
  await demoCacheWriteThenRead();
  await demoUncachedBaseline();
  await demoOneHourTtl();
}

main();
