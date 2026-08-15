import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

function addAssistantMessage(
  messages: Anthropic.MessageParam[],
  text: string,
) {
  messages.push({ role: "assistant", content: text });
}

async function chat(messages: Anthropic.MessageParam[]): Promise<string> {
  const response = await client.messages.create({
    model,
    max_tokens: 1000,
    messages,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const messages: Anthropic.MessageParam[] = [];

  addUserMessage(messages, "Define quantum computing in one sentence.");
  let answer = await chat(messages);
  addAssistantMessage(messages, answer);
  console.log("User: Define quantum computing in one sentence.");
  console.log(`Claude: ${answer}\n`);

  // Because the full message history is sent with every request, Claude has
  // context from the previous exchange and knows what "that" refers to.
  addUserMessage(messages, "Now explain that to a 10 year old.");
  answer = await chat(messages);
  addAssistantMessage(messages, answer);
  console.log("User: Now explain that to a 10 year old.");
  console.log(`Claude: ${answer}`);
}

main();
