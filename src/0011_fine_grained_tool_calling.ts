import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Same add_duration_to_datetime schema from the tool-functions exercises,
// reused here (not re-implementing the underlying function -- this
// exercise is about the streaming behavior of tool input, not the tool
// itself, so more parameters just means more JSON to observe streaming).
const addDurationToDatetimeSchema: Anthropic.Tool = {
  name: "add_duration_to_datetime",
  description:
    'Add a duration to a date/time and return the resulting date/time. Use this for any date arithmetic instead of calculating it yourself. To subtract, pass a negative amount.',
  input_schema: {
    type: "object",
    properties: {
      datetime: {
        type: "string",
        description:
          'The starting date/time, as an ISO-8601 string, e.g. "2026-08-14T09:00:00".',
      },
      amount: {
        type: "number",
        description:
          "The amount of the duration to add. Use a negative number to subtract.",
      },
      unit: {
        type: "string",
        enum: ["minutes", "hours", "days", "weeks"],
        description: "The unit the amount is expressed in.",
      },
      date_format: {
        type: "string",
        description:
          'Format pattern for the returned string, using the tokens yyyy, MM, dd, HH, mm, ss. Optional -- defaults to "yyyy-MM-dd HH:mm:ss" if omitted.',
      },
    },
    required: ["datetime", "amount", "unit"],
  },
};

// By default, the API buffers a tool's input JSON until a complete
// top-level key-value pair is generated and validates it against the
// tool's schema before releasing it -- so instead of a steady trickle of
// tokens, content_block_delta events carrying an input_json_delta arrive
// as occasional bursts rather than smoothly. Setting
// eager_input_streaming: true on a tool disables that buffering and
// validation for its input: chunks (delta.partial_json) stream out the
// moment they're generated, at the cost of the client needing to handle a
// possibly-incomplete or invalid JSON fragment itself. No beta header and
// no separate streaming endpoint -- it's a plain field on the tool
// definition, used with the regular client.messages.stream(...).
async function demoToolStreaming(
  label: string,
  userPrompt: string,
  tools: Anthropic.Tool[],
) {
  console.log(`--- ${label} ---`);
  console.log(`User: ${userPrompt}`);

  const start = Date.now();
  const stream = client.messages.stream({
    model,
    max_tokens: 1000,
    tools,
    messages: [{ role: "user", content: userPrompt }],
  });

  let chunkCount = 0;
  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "input_json_delta"
    ) {
      chunkCount++;
      console.log(
        `  [+${Date.now() - start}ms] chunk ${chunkCount}: ${JSON.stringify(event.delta.partial_json)}`,
      );
    }
  }

  const finalMessage = await stream.finalMessage();
  const toolUse = finalMessage.content.find(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );
  console.log(
    `  ${chunkCount} chunk(s) over ${Date.now() - start}ms -> final input: ${JSON.stringify(toolUse?.input)}`,
  );
  console.log("---\n");
}

async function main() {
  const userPrompt =
    "Add 45 minutes to 2026-08-14T10:00:00 and give the result formatted as 'yyyy-MM-dd HH:mm:ss'.";

  await demoToolStreaming("default (buffered) streaming", userPrompt, [
    addDurationToDatetimeSchema,
  ]);

  const eagerSchema: Anthropic.Tool = {
    ...addDurationToDatetimeSchema,
    eager_input_streaming: true,
  };
  await demoToolStreaming(
    "fine-grained (eager_input_streaming) streaming",
    userPrompt,
    [eagerSchema],
  );
}

main();
