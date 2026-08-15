import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Tool functions are plain, ordinary functions -- nothing here talks to
// Claude. Claude only decides *when* to call them; these are what actually
// runs. The two things that matter for a function to work well as a tool:
// (1) descriptive names for both the function and its arguments, since
// that's often the only context Claude has for choosing between them, and
// (2) validating inputs and throwing a clear, specific error rather than
// failing silently or producing garbage -- the error message is what
// Claude sees back, so a good one lets it retry with corrected arguments
// instead of getting stuck.

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

// Minimal date formatter supporting just the tokens the tools below need.
// No dependency needed for this small a job.
function formatDate(date: Date, dateFormat: string): string {
  const tokens: Record<string, string> = {
    yyyy: String(date.getFullYear()),
    MM: pad(date.getMonth() + 1),
    dd: pad(date.getDate()),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
  };
  return dateFormat.replace(/yyyy|MM|dd|HH|mm|ss/g, (token) => tokens[token]);
}

// Tool 1: Claude knows roughly when "now" is from training data, but not
// the actual current date/time -- this closes that gap.
function getCurrentDatetime(dateFormat = "yyyy-MM-dd HH:mm:ss"): string {
  if (!dateFormat.trim()) {
    throw new Error("dateFormat cannot be empty");
  }
  return formatDate(new Date(), dateFormat);
}

type DurationUnit = "minutes" | "hours" | "days" | "weeks";

const MS_PER_UNIT: Record<DurationUnit, number> = {
  minutes: 60_000,
  hours: 60 * 60_000,
  days: 24 * 60 * 60_000,
  weeks: 7 * 24 * 60 * 60_000,
};

// Tool 2: Claude can miscalculate date arithmetic by hand (e.g. "379 days
// from January 13th, 1973"), so hand the actual computation to code
// instead of trusting the model to do it in its head.
function addDurationToDatetime(
  datetime: string,
  amount: number,
  unit: DurationUnit,
  dateFormat = "yyyy-MM-dd HH:mm:ss",
): string {
  const parsed = new Date(datetime);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(
      `datetime "${datetime}" could not be parsed. Use an ISO-8601 string, e.g. "2026-08-14T09:00:00".`,
    );
  }
  if (!Number.isFinite(amount)) {
    throw new Error(`amount must be a finite number, got "${amount}"`);
  }
  if (!(unit in MS_PER_UNIT)) {
    throw new Error(
      `unit must be one of: ${Object.keys(MS_PER_UNIT).join(", ")}. Got "${unit}".`,
    );
  }

  const result = new Date(parsed.getTime() + amount * MS_PER_UNIT[unit]);
  return formatDate(result, dateFormat);
}

interface Reminder {
  id: string;
  message: string;
  remindAt: string;
}

// In-memory store so set_reminder actually persists something -- needed
// for list_reminders below to have anything to return. A real backend
// would be a database, calendar API, or notification service; the point
// of this exercise is the tool contract, not the storage.
const reminders: Reminder[] = [];

// Tool 3: the actual capability Claude doesn't have on its own -- setting
// something that fires later.
function setReminder(message: string, remindAt: string): Reminder {
  if (!message.trim()) {
    throw new Error("message cannot be empty");
  }

  const parsed = new Date(remindAt);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(
      `remindAt "${remindAt}" could not be parsed. Use an ISO-8601 string, e.g. "2026-08-14T09:00:00".`,
    );
  }

  const reminder: Reminder = {
    id: randomUUID(),
    message,
    remindAt: parsed.toISOString(),
  };

  reminders.push(reminder);
  console.log(`Reminder set: "${reminder.message}" at ${reminder.remindAt}`);
  return reminder;
}

// Tool 4: added after the fact to demonstrate the framework's scalability
// -- following the same three-step pattern as the other tools (function,
// then schema, then a case in the routing switch below), adding this took
// nothing but the function itself and a few lines of wiring, no changes
// to runConversation's loop or runTools' dispatch logic at all.
function listReminders(): Reminder[] {
  return reminders;
}

// Tool schemas describe each function above to Claude in JSON Schema --
// Claude reads these (never the function source) to decide whether a tool
// applies and what input to send, so the description carries all the
// context a docstring or variable name would normally give a human
// reader: what the tool does, *when* to reach for it, and what it
// returns. A vague description or an undocumented parameter is usually
// why a model picks the wrong tool or leaves an argument out.
const getCurrentDatetimeSchema: Anthropic.Tool = {
  name: "get_current_datetime",
  description:
    'Get the current date and time. Use this whenever you need to know what "now" is -- for example, before calculating a reminder time relative to today, or when asked what the current date or time is. Returns the current date/time formatted as a string.',
  input_schema: {
    type: "object",
    properties: {
      date_format: {
        type: "string",
        description:
          'Format pattern for the returned string, using the tokens yyyy, MM, dd, HH, mm, ss (e.g. "yyyy-MM-dd HH:mm:ss"). Optional -- defaults to "yyyy-MM-dd HH:mm:ss" if omitted.',
      },
    },
    required: [],
  },
};

const addDurationToDatetimeSchema: Anthropic.Tool = {
  name: "add_duration_to_datetime",
  description:
    'Add a duration to a date/time and return the resulting date/time. Use this for any date arithmetic -- e.g. resolving "a week from Thursday" or "379 days from January 13th, 1973" -- instead of calculating it yourself, since manual date math is error-prone. To subtract, pass a negative amount.',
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

const setReminderSchema: Anthropic.Tool = {
  name: "set_reminder",
  description:
    'Create a reminder that notifies the user with a message at a specific date/time. Use this once you know the exact date/time to remind at -- resolve relative dates (e.g. "next Thursday") with add_duration_to_datetime first if needed. Returns the created reminder\'s id, message, and scheduled time.',
  input_schema: {
    type: "object",
    properties: {
      message: {
        type: "string",
        description: "The text of the reminder to show the user.",
      },
      remind_at: {
        type: "string",
        description:
          'The date/time to fire the reminder at, as an ISO-8601 string, e.g. "2026-08-21T09:00:00".',
      },
    },
    required: ["message", "remind_at"],
  },
};

const listRemindersSchema: Anthropic.Tool = {
  name: "list_reminders",
  description:
    "List every reminder currently scheduled, each with its id, message, and scheduled time. Use this when the user asks what reminders they have, or to confirm one was set correctly. Takes no arguments.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
  },
};

// Once tools are involved, an assistant message is no longer just a
// string -- it's a list of content blocks that can mix a user-facing text
// block with one or more tool_use blocks in the same turn. These helpers
// accept that same union (string OR content blocks) so the same functions
// work for plain chat and tool-using turns alike.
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

const TOOLS: Anthropic.Tool[] = [
  getCurrentDatetimeSchema,
  addDurationToDatetimeSchema,
  setReminderSchema,
  listRemindersSchema,
];

// Dispatches a tool_use block's name + input to the real function from
// earlier in this file. Deliberately does NOT catch errors -- a thrown
// error here is exactly the validation failure demoError() showed off
// (e.g. a bad unit or unparseable datetime), and the caller needs to see
// it to build an is_error tool_result instead of a normal one.
function runTool(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case "get_current_datetime":
      return getCurrentDatetime(input.date_format as string | undefined);
    case "add_duration_to_datetime":
      return addDurationToDatetime(
        input.datetime as string,
        input.amount as number,
        input.unit as DurationUnit,
        input.date_format as string | undefined,
      );
    case "set_reminder":
      return JSON.stringify(
        setReminder(input.message as string, input.remind_at as string),
      );
    case "list_reminders":
      return JSON.stringify(listReminders());
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// Filters a response down to its tool_use blocks, runs each one locally,
// and returns one tool_result block per call (or an is_error one on
// failure). Split out from the loop below so it stays reusable regardless
// of how many tools Claude asks for in a single turn.
function runTools(
  response: Anthropic.Message,
): Anthropic.ToolResultBlockParam[] {
  const toolUseBlocks = response.content.filter(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );

  return toolUseBlocks.map((block) => {
    try {
      const result = runTool(
        block.name,
        block.input as Record<string, unknown>,
      );
      console.log(`  ran ${block.name} -> ${result}`);
      return { type: "tool_result", tool_use_id: block.id, content: result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ran ${block.name} -> ERROR: ${message}`);
      return {
        type: "tool_result",
        tool_use_id: block.id,
        content: message,
        is_error: true,
      };
    }
  });
}

// The previous lesson's demo handled exactly one tool_use -> tool_result
// round trip. That doesn't generalize: a query like "what day is 103 days
// from today" needs get_current_datetime's result *before* Claude can even
// call add_duration_to_datetime, and a "set a reminder for 2 weeks from
// today" query chains all three tools. There's no way to know in advance
// how many hops a given user query will need, so instead of a fixed number
// of round trips, this loops -- call Claude, run whatever tools it asked
// for, feed the results back -- until stop_reason stops being "tool_use",
// i.e. until Claude has everything it needs to answer directly.
// maxIterations guards against a confused model looping indefinitely --
// e.g. repeatedly calling a tool with input that keeps failing validation
// and retrying forever, or oscillating between two tool calls without
// ever reaching a stop_reason other than "tool_use". Each request/tool
// round trip counts as one iteration; hitting the cap ends the
// conversation with whatever's been gathered so far instead of hanging.
async function runConversation(
  messages: Anthropic.MessageParam[],
  maxIterations = 10,
): Promise<Anthropic.MessageParam[]> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1000,
      tools: TOOLS,
      messages,
    });
    addAssistantMessage(messages, response.content);

    for (const block of response.content) {
      if (block.type === "text") console.log(`Claude: ${block.text}`);
    }

    if (response.stop_reason !== "tool_use") {
      return messages;
    }

    const toolResults = runTools(response);
    addUserMessage(messages, toolResults);
  }

  console.log(
    `  stopped after hitting maxIterations (${maxIterations}) without a final answer`,
  );
  return messages;
}

async function demoConversation(userPrompt: string) {
  console.log(`User: ${userPrompt}`);
  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, userPrompt);
  await runConversation(messages);
  console.log("---\n");
}

// Demonstrates the two halves of the "tool function workflow" the lesson
// describes: a normal call that succeeds, and a call with bad input that
// throws a message specific enough for Claude to actually correct itself
// with on a retry (rather than a generic "invalid input").
function demoError(label: string, run: () => void) {
  try {
    run();
    console.log(`${label}: unexpectedly succeeded`);
  } catch (error) {
    console.log(
      `${label} -- threw: ${error instanceof Error ? error.message : error}`,
    );
  }
}

async function main() {
  console.log("--- getCurrentDatetime ---");
  const now = getCurrentDatetime("yyyy-MM-ddTHH:mm:ss");
  console.log(`default format: ${now}`);
  console.log(`custom format:  ${getCurrentDatetime("MM/dd/yyyy")}`);
  demoError("getCurrentDatetime('')", () => getCurrentDatetime(""));

  console.log("\n--- addDurationToDatetime ---");
  console.log(`now:            ${now}`);
  console.log(`+3 days:        ${addDurationToDatetime(now, 3, "days")}`);
  console.log(`+2 hours:       ${addDurationToDatetime(now, 2, "hours")}`);
  console.log(`+1 week:        ${addDurationToDatetime(now, 1, "weeks")}`);
  demoError("addDurationToDatetime(bad unit)", () =>
    addDurationToDatetime(now, 1, "months" as DurationUnit),
  );
  demoError("addDurationToDatetime(bad datetime)", () =>
    addDurationToDatetime("not-a-date", 1, "days"),
  );

  console.log("\n--- setReminder ---");
  const reminderTime = addDurationToDatetime(now, 7, "days");
  const reminder = setReminder("Doctor's appointment", reminderTime);
  console.log(reminder);
  demoError("setReminder(empty message)", () => setReminder("", now));
  demoError("setReminder(bad date)", () =>
    setReminder("Follow up", "not-a-date"),
  );

  console.log("\n--- Multi-turn conversations with tools ---\n");
  // Needs get_current_datetime's result before add_duration_to_datetime
  // can even be called -- two sequential hops for one user query.
  await demoConversation("What day is 103 days from today?");
  // Needs all three: current time, then the offset date, then the actual
  // reminder call -- three chained tool calls in a single conversation.
  await demoConversation(
    "Set a reminder called 'Lease renewal' for exactly 2 weeks from today.",
  );

  console.log("\n--- Using multiple tools: list_reminders added on ---\n");
  // Nothing about runConversation or runTools changed to support this --
  // list_reminders just needed its function, its schema, and one case in
  // runTool. Also proves set_reminder's earlier calls actually persisted.
  await demoConversation("What reminders do I currently have scheduled?");
}

main();
