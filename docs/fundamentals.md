# Fundamentals: Requests, Conversations, Streaming

Exercises: [`0001_request.ts`](../src/0001_request.ts) ·
[`0002_multi_turn.ts`](../src/0002_multi_turn.ts) ·
[`0003_chat.ts`](../src/0003_chat.ts) ·
[`0004_system_prompts.ts`](../src/0004_system_prompts.ts) ·
[`0005_system_prompt_exercise.ts`](../src/0005_system_prompt_exercise.ts) ·
[`0006_streaming.ts`](../src/0006_streaming.ts)
Run: `npm run request` · `multi-turn` · `chat` · `system-prompts` ·
`system-prompt-exercise` · `streaming`

## The core idea

Everything in the Claude API goes through one endpoint: `POST /v1/messages`.
A request is a `model`, a `max_tokens` cap, an array of `messages`, and
optional extras (`system`, `tools`, `thinking`, ...). The API is
**stateless** — there is no server-side session. Every call resends the full
conversation so far; "memory" is just an array your own code maintains and
appends to.

## What's implemented

**0001 — a single request.** The smallest possible call: one user message
in, one response out. Establishes the client (`new Anthropic({ apiKey })`)
and the shape of a `Message` response (`content` is an array of typed
blocks — `text`, `tool_use`, `thinking`, ... — never a bare string).

**0002 — multi-turn conversations.** Introduces the pattern every later
exercise builds on:

```ts
function addUserMessage(messages: Anthropic.MessageParam[], text: string) { ... }
function addAssistantMessage(messages: Anthropic.MessageParam[], content: ...) { ... }
async function chat(messages: Anthropic.MessageParam[]): Promise<string> { ... }
```

Each turn appends a user message, calls `chat()`, and appends the assistant's
reply back onto the same array before the next turn — because the API has no
memory of its own, *you* are the memory.

**0003 — an interactive chat REPL.** The same `addUserMessage` /
`addAssistantMessage` / `chat` pattern, wired to stdin so a human can drive
the conversation instead of hardcoded prompts.

**0004 & 0005 — system prompts.** A `system` parameter shapes *how* Claude
responds (persona, constraints, output style) as opposed to `messages`,
which is *what* the conversation is about. 0004 demonstrates the basic
mechanic; 0005 is a variation exercising it with a different persona/task.
Key implementation detail: `system` is optional, so it's only included in
the request params object when one is actually supplied — an `undefined`
system prompt and an *omitted* `system` key are effectively the same to the
API, but the code makes the omission explicit rather than sending an empty
string.

**0006 — streaming.** Two ways to consume a streamed response:

- `basicStream` — subscribes to the raw SSE event stream and switches on
  event type. Only `content_block_delta` events with a `text_delta` carry
  actual output; `message_start`, `content_block_start`, `message_stop`, etc.
  are bookkeeping you can ignore for plain text output.
- `simplifiedStream` — uses the SDK's `client.messages.stream(...)` helper
  with `.finalMessage()`, which handles all the event-loop plumbing and
  hands back a complete `Message` once the stream ends — the pattern to
  prefer whenever you don't need to react to individual deltas in real time.

## Why it matters

Every later exercise in this repo — tool use, RAG, extended thinking, prompt
caching — is built on top of this same request/response/append loop. There
is no hidden framework underneath; agentic behavior in later chapters is
just this loop with more content-block types to branch on.

## Current-API notes

Nothing here has changed shape across recent model generations — the basic
`messages.create()` call is the most stable part of the API surface. The
divergences from older course material show up in later, more advanced
chapters (structured output, extended thinking, tool streaming) — see their
respective docs.

← [Back to README](../README.md)
