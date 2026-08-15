import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

async function main() {
  const response = await client.messages.create({
    model,
    max_tokens: 1000,
    messages: [
      {
        role: "user",
        content: "What is quantum computing? Answer in one sentence",
      },
    ],
  });

  for (const block of response.content) {
    if (block.type === "text") {
      console.log(block.text);
    }
  }
}

main();
