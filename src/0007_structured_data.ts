import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
// Assistant message prefill (the technique this exercise relies on) was
// removed starting with the 4.6-generation models -- pinned to 4.5 here so
// the prefill + stop sequence still works.
const model = "claude-sonnet-4-5";

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  text: string,
) {
  messages.push({ role: "assistant", content: text });
}

async function chat(
  messages: Anthropic.MessageParam[],
  options: { system?: string; stopSequences?: string[] } = {},
): Promise<string> {
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 1000,
    messages,
  };

  if (options.system) {
    params.system = options.system;
  }
  if (options.stopSequences) {
    params.stop_sequences = options.stopSequences;
  }

  const response = await client.messages.create(params);

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const task =
    "Generate a JSON array of 3 fictional users, each with an id, name, and email.";

  // --- Without prefill: Claude wraps the JSON in commentary + markdown ---
  console.log("=== No prefill / stop sequence ===\n");
  const plainMessages: Anthropic.MessageParam[] = [];
  addUserMessage(plainMessages, task);
  const verbose = await chat(plainMessages);
  console.log(verbose);

  // --- Prefill the assistant's opening delimiter and stop at the closing
  // one. Claude sees "```json" as already written and continues straight
  // into the array, then halts the instant it would emit the closing
  // fence -- leaving nothing but raw, parseable JSON. ---
  console.log("\n=== Prefilled assistant message + stop sequence ===\n");
  const structuredMessages: Anthropic.MessageParam[] = [];
  addUserMessage(structuredMessages, task);
  addAssistantMessage(structuredMessages, "```json");

  const rawJson = await chat(structuredMessages, { stopSequences: ["```"] });
  const cleanJson = rawJson.trim();
  console.log(cleanJson);

  const users = JSON.parse(cleanJson);
  console.log(
    `\nParsed successfully: ${Array.isArray(users)} (${users.length} users)`,
  );
}

main();
