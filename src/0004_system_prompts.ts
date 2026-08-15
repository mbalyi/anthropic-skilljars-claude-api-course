import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// A system prompt guides HOW Claude responds, not just what it responds
// about. It's optional, so only include it in the request params when one
// is actually provided.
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

const MATH_TUTOR_SYSTEM_PROMPT = `You are a patient math tutor.

Your goal is to help the student understand the concept on their own,
not to just hand them the answer:
- Give a hint or ask a guiding question instead of the full solution.
- Encourage the student to attempt the next step themselves.
- Only give the complete answer if the student explicitly asks for it.`;

async function main() {
  const question = "What is the derivative of x^3 + 2x?";

  console.log("=== No system prompt ===");
  console.log(`User: ${question}\n`);
  const defaultAnswer = await chat([{ role: "user", content: question }]);
  console.log(`Claude: ${defaultAnswer}\n`);

  console.log("=== Math tutor system prompt ===");
  console.log(`User: ${question}\n`);
  const tutorAnswer = await chat(
    [{ role: "user", content: question }],
    MATH_TUTOR_SYSTEM_PROMPT,
  );
  console.log(`Claude: ${tutorAnswer}`);
}

main();
