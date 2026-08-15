# Extended (Adaptive) Thinking

Exercise: [`0016_extended_thinking.ts`](../src/0016_extended_thinking.ts)
Run: `npm run extended-thinking`

## The core idea

Extended thinking lets Claude reason in a separate, visible phase before
producing its final answer — useful for problems prompt engineering alone
can't reliably solve, at the cost of extra latency and billed thinking
tokens. The response contains one or more `thinking` blocks (the visible
reasoning) ahead of the final `text` block.

## What's implemented

Three demos, each isolating a different aspect of the feature:

- **`demoExtendedThinking()`** — a genuinely hard reasoning problem (a
  17-liter/5-liter water-jug puzzle: measure exactly 4 liters in the
  minimal number of pours) that benefits from visible step-by-step search
  rather than a single leap to the answer. The model's `thinking` block
  shows real breadth-first search over jug states before committing to a
  14-step minimal solution.
- **`demoMultiTurnThinkingPreservation(messages, firstResponse)`** — extends
  the conversation and asks Claude to double-check its own prior answer by
  re-simulating it. The key mechanic: the API is stateless, so continuing
  the conversation means resending the *entire* previous response —
  `thinking` block, signature, and all — not just the extracted final text.
  Dropping or editing that block breaks the signature check on the next
  request.
- **`demoRedactedThinking()`** — uses Anthropic's documented magic test
  string (`ANTHROPIC_MAGIC_STRING_TRIGGER_REDACTED_THINKING_...`) to
  deterministically exercise the `redacted_thinking` code path without
  needing a real safety-system flag to fire. A `redacted_thinking` block's
  `data` is opaque and encrypted — not something this code (or a human) can
  read — but it still has to be preserved and replayed on the next turn for
  the model's own continuity, exactly like a normal thinking block.

`renderResponse()` handles all three block types Claude can return in a
thinking-enabled response: `thinking` (readable text), `redacted_thinking`
(opaque `data`, logged by byte length only), and `text` (the final answer).

## A real bug this exercise surfaced

The first run of this file hit `stop_reason: "max_tokens"` on both hard-
reasoning demos — the model's legitimate BFS search over jug states
consumed the entire 4000-token budget before ever emitting a final text
answer. This wasn't a bug in the request shape, just underestimated
headroom: `max_tokens` caps *thinking + response combined*, and a genuinely
hard problem can spend most of that budget thinking. Fixed by raising
`max_tokens` to 16000 for the hard-reasoning demos (4000 for the trivial
redacted-thinking arithmetic demo, which doesn't need the room). The
lesson generalizes: when a thinking-enabled request truncates, the first
question is "does my token budget account for thinking, not just the
answer," not "is something wrong with my prompt."

## Current-API notes

Uses `thinking: { type: "adaptive", display: "summarized" }` — the current
API. **This replaces the deprecated fixed-budget mechanism**
(`thinking: { type: "enabled", budget_tokens: N }`) that older course
material may show: with adaptive thinking, Claude decides how much to think
per request rather than being handed a hard token ceiling up front.
`display: "summarized"` asks for human-readable thinking text back instead
of just an opaque signature — the default on some current models is to omit
thinking text entirely, which would make this exercise's whole point (showing
the visible reasoning) invisible if left unset.

← [Back to README](../README.md)
