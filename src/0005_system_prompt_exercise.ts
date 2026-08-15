import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

async function chat(
  messages: Anthropic.MessageParam[],
  system?: string,
): Promise<string> {
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 1000,
    messages,
  };

  if (system) {
    params.system = system;
  }

  const response = await client.messages.create(params);

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const messages: Anthropic.MessageParam[] = [];

  addUserMessage(
    messages,
    "Write a Python function that checks a string for duplicate characters.",
  );

  console.log("=== No system prompt ===\n");
  const verboseAnswer = await chat(messages);
  console.log(verboseAnswer);

  console.log("\n=== 'Concise Python engineer' system prompt ===\n");
  const conciseAnswer = await chat(
    messages,
    "You are a Python engineer who writes very concise code",
  );
  console.log(conciseAnswer);
}

main();
