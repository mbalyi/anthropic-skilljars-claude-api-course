import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Extended thinking lets Claude reason in a separate, visible phase
// before producing its final answer -- useful for problems prompt
// engineering alone can't reliably solve, at the cost of extra latency
// and billed thinking tokens. The fixed budget_tokens mechanism older
// course material may show is deprecated on this model generation; the
// current replacement is adaptive thinking (Claude decides how much to
// think) rather than a manually-set token ceiling.
const THINKING_CONFIG: Anthropic.ThinkingConfigParam = {
  type: "adaptive",
  display: "summarized", // ask for readable thinking text back, not just a signature
};

function addUserMessage(
  messages: Anthropic.MessageParam[],
  content: Anthropic.MessageParam["content"],
) {
  messages.push({ role: "user", content });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  content: Anthropic.MessageParam["content"],
) {
  messages.push({ role: "assistant", content });
}

// A thinking block carries both the reasoning text and a signature the
// API uses to verify the block wasn't tampered with when it's passed
// back on a later turn. A redacted_thinking block appears when part of
// the model's reasoning was safety-flagged -- its `data` is opaque and
// encrypted, not something this code (or a human) can read, but it still
// has to be preserved and replayed for the model's own continuity.
function renderResponse(response: Anthropic.Message) {
  for (const block of response.content) {
    if (block.type === "thinking") {
      console.log(`[thinking]\n${block.thinking.trim()}\n`);
    } else if (block.type === "redacted_thinking") {
      console.log(
        `[redacted_thinking] ${block.data.length} chars of encrypted data -- ` +
          "flagged by safety systems, not human-readable. Still passed back " +
          "unchanged on the next turn below.\n",
      );
    } else if (block.type === "text") {
      console.log(`[text]\n${block.text.trim()}\n`);
    }
  }
}

async function demoExtendedThinking() {
  console.log("=== Extended thinking on a genuinely hard reasoning task ===\n");

  const prompt = `A farmer has a 17-liter jug and a 5-liter jug, neither with
any markings. Using only these two jugs and an unlimited water supply,
find the exact minimal sequence of pours needed to measure out precisely
4 liters. List only the steps.`;

  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, prompt);

  const response = await client.messages.create({
    model,
    max_tokens: 16000,
    thinking: THINKING_CONFIG,
    messages,
  });

  console.log(`User: ${prompt}\n`);
  renderResponse(response);
  console.log(`stop_reason: ${response.stop_reason}\n---\n`);

  return { messages, response };
}

async function demoMultiTurnThinkingPreservation(
  messages: Anthropic.MessageParam[],
  firstResponse: Anthropic.Message,
) {
  console.log("=== Multi-turn: thinking blocks must be preserved unchanged ===\n");

  // The API is stateless -- continuing the conversation means resending
  // the FULL previous response, thinking block (signature intact) and
  // all, not just the final text. Dropping or editing it here would
  // break the signature check on this next request.
  addAssistantMessage(messages, firstResponse.content);

  const followUp =
    "Now double-check your answer by simulating the steps and confirming the final amount is exactly 4 liters.";
  addUserMessage(messages, followUp);

  const response = await client.messages.create({
    model,
    max_tokens: 16000,
    thinking: THINKING_CONFIG,
    messages,
  });

  console.log(`User: ${followUp}\n`);
  renderResponse(response);
  console.log(`stop_reason: ${response.stop_reason}\n---\n`);
}

// Anthropic's documented literal test string for deterministically
// exercising the redacted_thinking code path, without needing a real
// safety-system flag to actually fire. It's only special-cased when
// present verbatim in the input; otherwise it's inert.
const REDACTED_THINKING_TEST_STRING =
  "ANTHROPIC_MAGIC_STRING_TRIGGER_REDACTED_THINKING_46C9A13E193C177646C7398A98432ECCCE4C1253D5E2D82641AC0E52CC2876CB";

async function demoRedactedThinking() {
  console.log("=== Redacted thinking (forced via Anthropic's test string) ===\n");

  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, `${REDACTED_THINKING_TEST_STRING}\n\nWhat is 12 * 7?`);

  const response = await client.messages.create({
    model,
    max_tokens: 4000,
    thinking: THINKING_CONFIG,
    messages,
  });

  renderResponse(response);
  console.log(`stop_reason: ${response.stop_reason}\n---\n`);
}

async function main() {
  const { messages, response } = await demoExtendedThinking();
  await demoMultiTurnThinkingPreservation(messages, response);
  await demoRedactedThinking();
}

main();
