import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Web search is a server-side tool: Claude issues the query and
// Anthropic's own infrastructure executes it and returns results directly
// in the response. No client-side execution loop, no runTool dispatcher,
// no tool_result to send back -- "implementation" here just means
// declaring the schema and rendering what comes back.
//
// web_search_20260209 is the current variant (built-in dynamic filtering,
// supported on the Sonnet/Opus 4.6+ tier this project uses). Some course
// material may still reference the older, basic web_search_20250305.
function webSearchTool(
  options: { maxUses?: number; allowedDomains?: string[] } = {},
): Anthropic.WebSearchTool20260209 {
  return {
    type: "web_search_20260209",
    name: "web_search",
    max_uses: options.maxUses ?? 5,
    allowed_domains: options.allowedDomains,
  };
}

// Renders a response per the lesson's pattern: text as prose, each search
// Claude actually ran, each batch of results as a reference list, and any
// citations attached to text as inline source attribution (title, url,
// the exact quoted text that backs the statement).
function renderResponse(response: Anthropic.Message) {
  for (const block of response.content) {
    if (block.type === "text") {
      console.log(block.text);
      for (const citation of block.citations ?? []) {
        if (citation.type === "web_search_result_location") {
          console.log(
            `  [source] "${citation.cited_text.trim()}" -- ${
              citation.title ?? citation.url
            } (${citation.url})`,
          );
        }
      }
    } else if (block.type === "server_tool_use" && block.name === "web_search") {
      console.log(`[searched] ${JSON.stringify(block.input)}`);
    } else if (block.type === "web_search_tool_result") {
      if (Array.isArray(block.content)) {
        console.log(`[results] ${block.content.length} page(s) found:`);
        for (const result of block.content) {
          console.log(`  - ${result.title} -- ${result.url}`);
        }
      } else {
        console.log(`[search error] ${block.content.error_code}`);
      }
    }
  }
}

async function demoWebSearch(
  label: string,
  userPrompt: string,
  tool: Anthropic.WebSearchTool20260209,
) {
  console.log(`--- ${label} ---`);
  console.log(`User: ${userPrompt}\n`);

  const response = await client.messages.create({
    model,
    max_tokens: 1500,
    tools: [tool],
    messages: [{ role: "user", content: userPrompt }],
  });

  renderResponse(response);
  // A heavily multi-search turn can hit the server's internal search-loop
  // limit and come back with stop_reason: "pause_turn" instead of
  // "end_turn" -- resuming would just mean re-sending the same
  // user+assistant messages to let the server continue, no new user
  // input needed. Not exercised here since max_uses is kept low, but
  // logged so it's visible if it ever happens.
  console.log(`\nstop_reason: ${response.stop_reason}`);
  console.log("---\n");
}

async function main() {
  await demoWebSearch(
    "Unrestricted search",
    "What version of TypeScript was most recently released, and what's one notable new feature in it?",
    webSearchTool({ maxUses: 3 }),
  );

  // The lesson's own example: restrict a health-adjacent question to a
  // single trusted domain instead of the open web, for quality control.
  // Citations are attached at the model's discretion -- a paraphrased
  // answer often gets none, so asking for a direct quote (rather than
  // just a paraphrased fact) is what reliably triggers them.
  await demoWebSearch(
    "Domain-restricted search (nih.gov only)",
    "Quote the exact sentence from an NIH source stating how many minutes of moderate aerobic exercise are recommended per week for adults, and cite where it's from.",
    webSearchTool({ maxUses: 3, allowedDomains: ["nih.gov"] }),
  );
}

main();
