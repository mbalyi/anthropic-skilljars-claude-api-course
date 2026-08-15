# Structured Output & Assistant Prefill

Exercise: [`0007_structured_data.ts`](../src/0007_structured_data.ts)
Run: `npm run structured-data`

## The core idea

Sometimes you don't want prose back — you want a JSON object, a specific
label, or output with no preamble at all. The classic technique for this is
**assistant message prefill**: end the `messages` array with a partial
`assistant` turn (e.g. `{"role": "assistant", "content": "{"}`), and Claude
continues from exactly that point instead of starting fresh. Combined with a
`stop_sequences` entry (e.g. `"}"` or `"\`\`\`"`), this reliably forces
structured, parseable output without any post-hoc regex extraction.

## What's implemented

`0007_structured_data.ts` builds a `chat()` helper that accepts an optional
prefill string, appends it as the trailing assistant turn, and stops
generation at a matching stop sequence — then demonstrates extracting
structured fields (e.g. a JSON object) from a plain-language request purely
through prefill + stop sequence, with no separate parsing/retry step needed
for well-formed output.

## Current-API notes — read this before reusing the pattern

**Assistant prefill was removed starting with the 4.6-generation models.**
`claude-sonnet-4-6` and later Opus/Sonnet-tier models return a 400
(`"This model does not support assistant message prefill. The conversation
must end with a user message."`) if the last message in `messages` has
`role: "assistant"`.

This file is deliberately **pinned to `claude-sonnet-4-5`** specifically
because the exercise depends on prefill working. This is the one file in
the whole repo where the model is *not* the latest generation, and that's
intentional — it's what makes the technique demonstrable at all.

**The forward-compatible replacement** for prefill-based structured output
on current models is `output_config.format` (structured outputs / JSON
schema enforcement), or a system-prompt instruction like *"respond with only
the JSON object, no other text"* for looser cases. See
[`shared/model-migration.md`](../src) references in the other exercises for
the full prefill → `output_config.format` migration table — the short
version is: **new code should prefer `output_config.format`**; this
exercise exists to show the older technique for anyone still maintaining
code against a pre-4.6 model or a course that teaches it.

## Why it matters

Reliable structured output is the backbone of anything that pipes Claude's
response into more code — tool-call arguments, database rows, downstream
API calls. Understanding *both* the legacy prefill mechanism and its
current replacement matters if you're maintaining code that spans model
generations, which is exactly the situation this course (written for an
older API) put this whole repo in.

← [Back to README](../README.md)
