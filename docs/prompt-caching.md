# Prompt Caching in Action

Exercise: [`0019_prompt_caching.ts`](../src/0019_prompt_caching.ts)
Run: `npm run prompt-caching`

## The core idea

A large, static block of context (a system prompt, a document, a tool list)
can be written to a server-side cache once and re-read cheaply on later
requests, instead of being reprocessed — and re-billed at full input
price — on every single call. Caching is opt-in per content block via
`cache_control`, and only pays off on blocks past a minimum token size
(model-dependent; caching a two-sentence system prompt does nothing).

## What's implemented

`cachedSystemBlock(ttl?)` wraps a large static system prompt (the full text
of [`assets/report.md`](../assets/report.md), ~3,950 tokens) with
`cache_control: { type: "ephemeral", ttl }`. Four demos exercise the
feature against real API usage stats, not just the request shape:

- **Write then read** — call 1 asks a question against the cached block for
  the first time (a cache *miss* — writes the cache); call 2 asks a
  *different* question against the same cached block (a cache *hit* — reads
  it instead of reprocessing). `logUsage()` prints the real numbers from
  `response.usage`: `cache_creation_input_tokens`, `cache_read_input_tokens`,
  `input_tokens`, plus wall-clock latency.
- **Uncached baseline** — the identical content sent with *no*
  `cache_control`, as a control: every call reprocesses the full report
  from scratch, confirming caching isn't automatic just because content
  repeats.
- **1-hour TTL** — `cache_control: { type: "ephemeral", ttl: "1h" }`
  instead of the 5-minute default, for callers whose calls against the same
  static context are spaced further apart than 5 minutes.

## A real finding from running this

Verified numbers from an actual run:

| Call | `input_tokens` | `cache_creation_input_tokens` | `cache_read_input_tokens` |
|---|---|---|---|
| 1 (miss) | 18 | 3937 | 0 |
| 2 (hit) | 17 | 0 | 3937 |
| uncached baseline | 3954 | 0 | 0 |
| `ttl: "1h"` call | 17 | 0 | 3937 |

The last row is the interesting one: the `ttl: "1h"` call still hit the
*existing* 5-minute cache entry rather than writing a fresh 1-hour one.
**`ttl` only affects a fresh cache *write*** — a request whose content
matches an already-cached block just reads it, regardless of what `ttl` you
pass on that particular call. If you want a 1-hour-lived entry, the *first*
write for that content has to specify `ttl: "1h"`; passing it on a later,
already-cached call does nothing to the entry's remaining lifetime.

## Why it matters

For any workload that repeatedly sends the same large context with a
varying question on top (a RAG system prompt, a big tool catalog, a
document Q&A loop), caching is often the single biggest cost and latency
lever available — cache reads run at roughly a tenth the cost of full input
processing. Verifying it with real `usage` numbers (rather than trusting
that `cache_control` "just works") is the only way to know whether it's
actually paying off in a given pipeline.

← [Back to README](../README.md)
