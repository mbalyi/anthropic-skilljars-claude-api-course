import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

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
  const rl = readline.createInterface({ input, output });

  console.log("Chat with Claude. Type 'quit' or 'exit' to stop.\n");

  while (true) {
    let userInput: string;
    try {
      userInput = await rl.question("You: ");
    } catch {
      // stdin closed (e.g. Ctrl+D or piped input ran out)
      break;
    }
    if (["quit", "exit"].includes(userInput.trim().toLowerCase())) {
      break;
    }
    if (!userInput.trim()) {
      continue;
    }

    addUserMessage(messages, userInput);
    const answer = await chat(messages);
    addAssistantMessage(messages, answer);
    console.log(`\nClaude: ${answer}\n`);
  }

  rl.close();
}

main();
