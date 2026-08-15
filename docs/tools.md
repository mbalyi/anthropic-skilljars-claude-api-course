# Tool Use: Functions, Streaming, and Anthropic's Built-in Tools

Exercises: [`0010_tool_functions.ts`](../src/0010_tool_functions.ts) ·
[`0011_fine_grained_tool_calling.ts`](../src/0011_fine_grained_tool_calling.ts) ·
[`0012_text_edit_tool.ts`](../src/0012_text_edit_tool.ts) ·
[`0013_web_search_tool.ts`](../src/0013_web_search_tool.ts)
Run: `npm run tool-functions` · `fine-grained-tool-calling` · `text-edit-tool` · `web-search-tool`

## The core idea

A tool is a JSON schema Claude can choose to "call" — the model doesn't
execute anything itself; it returns a `tool_use` content block naming the
tool and its arguments, your code runs the real function, and you send the
result back as a `tool_result` for Claude to continue from. Repeat until the
model has what it needs and returns a plain text answer
(`stop_reason: "end_turn"`).

There are two flavors: **client-side (user-defined) tools**, where your code
does the work, and **server-side tools**, which run entirely on Anthropic's
infrastructure with no execution loop on your end at all.

## 0010 — Defining and using multiple tools (client-side)

A small reminder-app toolset: `getCurrentDatetime`, `addDurationToDatetime`,
`setReminder`, `listReminders` — plain, ordinary functions that don't talk
to Claude at all; Claude only decides *when* to call them. The two things
that make a function work well as a tool: **descriptive names** for both
the function and its parameters (Claude reasons about *when* to call a tool
largely from its schema), and a clean **dispatcher**:

```ts
function runTool(name: string, input: Record<string, unknown>): string { ... }
function runTools(response: Anthropic.Message): Anthropic.MessageParam { ... }
async function runConversation(messages, maxIterations = 10) { ... }
```

`runConversation` is the general agentic loop: call the model, check for
`tool_use` blocks, run them, append results, repeat — capped at
`maxIterations` so a model stuck in a call loop can't run forever. This
`runTool`/`runTools`/`runConversation` shape is reused (and adapted) by
every later tool-based exercise in this repo.

## 0011 — Fine-grained (eager) tool-input streaming

By default, a streamed tool call's `input` JSON arrives as one chunk once
the model finishes deciding the arguments. Setting `eager_input_streaming:
true` on the tool definition streams the `input_json_delta` events as the
model writes them, token by token — useful for showing live progress on a
tool call with a large or slow-to-generate input. This file streams the
same `addDurationToDatetime` tool from 0010 both ways and logs elapsed-ms
timestamps per chunk to make the difference visible.

**Current-API note:** this is *not* a beta feature and needs no beta
header — `eager_input_streaming: true` is a plain field on the tool
definition, replacing an older `fine_grained` flag some course material may
still reference.

## 0012 — The text editor tool (client-side, built-in)

One of Claude's built-in tools: only the JSON *schema* is built in (a stub
of just `name` + `type` expands to the full schema server-side) — the
actual file operations are entirely your responsibility to implement.
Claude sends `tool_use` requests with a `command` (`view`, `create`,
`str_replace`, `insert`) and a `path`; `runTextEditorTool` dispatches to the
matching local function.

**Security is the point of this exercise**, not an afterthought:
`resolvePath()` resolves the model-supplied path and verifies it stays
within a sandbox root before any file operation runs — because `path` is
untrusted model output, and a naive implementation is a path-traversal
vulnerability waiting to happen. The exercise explicitly tests a
`../`-escape attempt and confirms it's rejected, both through Claude's own
refusal and a direct unit-style call to `resolvePath()`.

One organic discovery baked into the code: Claude has a strong, unprompted
habit of prefixing tool-editor paths with `/workspace/` (almost certainly
trained behavior from coding-agent contexts like Claude Code). Rather than
fighting that with extra prompting, the sandbox just has a `workspace/`
subdirectory to match what the model already expects.

**Current-API note:** the tool type is `text_editor_20250728` paired with
`name: "str_replace_based_edit_tool"` — the older
`text_editor_20250124`/`str_replace_editor` pair is retired, and the two
fields must be updated together (mixing versions 400s). The older
`undo_edit` command is also gone.

## 0013 — The web search tool (server-side)

No `runTool` dispatcher here at all — web search runs entirely on
Anthropic's infrastructure. Claude issues the query, Anthropic executes it,
and results come back as a `web_search_tool_result` content block in the
*same* response, with no round-trip needed. `renderResponse` handles three
block types: `text` (with an optional `.citations` array), `server_tool_use`
(Anthropic's own record of the search call), and `web_search_tool_result`
(whose `.content` is either an array of results on success or a single
error object on failure — branch on that shape before indexing into it).

Two configurations are demonstrated: unrestricted search, and
`allowed_domains: ["nih.gov"]` to scope results to a trusted source.

**Current-API note:** the tool type is `web_search_20260209` (dynamic
filtering built in), replacing the older basic `web_search_20250305`
variant. Citations are model-discretionary even when explicitly
requested — this repo's own test runs confirmed citations aren't guaranteed
to appear, which was verified with a standalone debug script rather than
assumed to be a rendering bug.

## Why it matters

Tool use is what turns Claude from "a thing that writes text" into "a thing
that can act" — read/write files, hit APIs, search the web, execute code.
Every one of the later, more specialized tool exercises (code execution,
PDF/image understanding via document blocks) is a variation on the same
`tool_use` → execute → `tool_result` cycle established here.

← [Back to README](../README.md)
