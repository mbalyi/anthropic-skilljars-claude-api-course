import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// --- Basic streaming: handle the raw SSE events yourself ---
// content_block_delta events carry the actual text chunks; everything else
// (message_start, content_block_start, message_stop, ...) is bookkeeping.
async function basicStream(prompt: string) {
  const stream = await client.messages.create({
    model,
    max_tokens: 500,
    messages: [{ role: "user", content: prompt }],
    stream: true,
  });

  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      process.stdout.write(event.delta.text);
    }
  }
  console.log();
}

// --- Simplified streaming: use the stream() helper ---
// The "text" event fires once per chunk, already extracted from the raw
// events above. finalMessage() resolves once streaming completes with the
// full assembled Message (e.g. for saving to a database).
async function simplifiedStream(prompt: string): Promise<Anthropic.Message> {
  const stream = client.messages.stream({
    model,
    max_tokens: 500,
    messages: [{ role: "user", content: prompt }],
  });

  stream.on("text", (textDelta) => {
    process.stdout.write(textDelta);
  });

  const finalMessage = await stream.finalMessage();
  console.log();
  return finalMessage;
}

async function main() {
  const prompt = "Write a four-line poem about the ocean.";

  console.log("=== Basic streaming (raw events) ===\n");
  await basicStream(prompt);

  console.log("\n=== Simplified streaming (stream() helper) ===\n");
  const finalMessage = await simplifiedStream(prompt);

  console.log("\n=== Final assembled message ===");
  console.log(`stop_reason: ${finalMessage.stop_reason}`);
  console.log(`output_tokens: ${finalMessage.usage.output_tokens}`);
}

main();
