# Agents and Workflows

Status: all six lesson patterns implemented (`0029`–`0033`).

## The core idea

Both a **workflow** and an **agent** are strategies for handling a task
too big for one Claude call — the difference is who decides the steps.

- A **workflow** is a series of Claude calls wired together in a fixed
  shape *you* design in code: step 1 always feeds into step 2, which
  always feeds into step 3. Claude does the reasoning inside each step,
  but the control flow between steps is yours.
- An **agent** hands Claude a goal and a set of tools and lets it work
  out the path itself — how many calls, in what order, using which
  tools, is Claude's decision each time, not a shape fixed in your code.

Every tool-use exercise already in this repo (starting with
[`0010_tool_functions.ts`](../src/0010_tool_functions.ts)) is already an
agent in this sense: `runConversation`'s loop doesn't know in advance
whether a query needs zero, one, or five tool calls — Claude decides that
turn by turn. A workflow is the opposite instinct: reach for one only
when you can already picture the exact sequence of steps a task needs,
or when your app's own UX only ever lets a user trigger one of a few
known tasks anyway.

| | Workflow | Agent |
|---|---|---|
| **Control flow** | Fixed — you wrote the sequence of steps in code | Open — Claude decides the sequence at runtime |
| **Reach for it when** | You can picture the exact steps a task needs, or the UI already constrains users to a known set of tasks | You don't know in advance what task or parameters Claude will be given |
| **Already in this repo** | Not yet — this chapter | [Tools](tools.md) (`0010`–`0013`), [MCP](mcp.md) (`0022`, `0027`–`0028`) |

## A repeating pattern: evaluator–optimizer

One workflow shape worth knowing by name because it comes up constantly:
produce something, grade it against a standard, and loop until the grade
passes.

```mermaid
flowchart TD
    Input --> Producer
    Producer -->|submission| Grader
    Grader -->|feedback, rejected| Producer
    Grader -->|accepted| Output
```

- **Producer** takes the input and creates an attempt at the output.
- **Grader** checks that attempt against some criteria — which can
  itself be a Claude call, not just a hand-written check.
- **Feedback loop** — a rejected attempt sends specifics back to the
  producer (not just pass/fail) so the next attempt actually improves.
- **Iteration** continues until the grader accepts, or a max-attempts
  cap is hit (the same guard `runConversation`'s `maxIterations` already
  uses elsewhere in this repo, for the same reason — an ungoverned loop
  is the risk any iterative pattern like this carries).

The course's own worked example applies this to image-to-CAD generation
(model a part from a photo, render it, grade the render against the
original photo, fix and retry). A version of the same shape that fits
*this* repo's own domain: feed [exercise 27](../src/0027_mcp_defining_prompts.ts)'s
`edit_document` output back through a second Claude call whose only job
is judging whether the reformatted doc actually preserved every
technical claim from the original — reject with specifics ("the
Node-18-vs-20 caveat got dropped") rather than a bare pass/fail, and
retry the edit until it passes. Same Producer → Grader → feedback →
Output shape, applied to a task this repo already has real code for.

## What's implemented — Parallelization workflows

Exercise: [`0029_parallelization_workflow.ts`](../src/0029_parallelization_workflow.ts)
Run: `npm run parallelization-workflow`

The precondition for parallelizing a task is that its sub-tasks are
genuinely independent — none needs to see any other's answer before it
can run. The course's own example is a material-suitability check (same
part image, evaluated against metal/polymer/ceramic/composite criteria
independently); this exercise applies the identical shape to something
this repo already has real content for: grading a chapter doc against
four independent quality criteria, then aggregating the verdicts into
one publish/revise recommendation.

```mermaid
flowchart TD
    Doc["docs/code-execution.md"] --> C1["Verified output?"]
    Doc --> C2["Explains WHY, not just WHAT?"]
    Doc --> C3["Flags version gotchas?"]
    Doc --> C4["Actionable for a new contributor?"]
    C1 & C2 & C3 & C4 --> Agg["Aggregator: publish or revise?"]
```

`Promise.all` fires all four `messages.create` calls at once — none
depends on another's result, so there's nothing to gain from awaiting
them one at a time. The exercise doesn't just assume that's faster, it
proves it: each call records its own start/finish timestamp, and the run
against `code-execution.md` measured

```
Wall-clock time for all 4 calls: 3667ms
Sum of each call's own duration: 13020ms
-> wall-clock is less than the sum, so the calls genuinely overlapped.
```

— roughly a 3.5x speedup over what four sequential `await`s would have
taken, which is the actual payoff of this pattern over just looping
`await` four times: real wall-clock time saved, not just fewer lines of
code. The final aggregator call then read all four independent verdicts
and produced a coherent **"Ready to Publish"** recommendation with a
rationale that referenced specifics from each sub-review (the exact
correlation figures as evidence of real output, the filesystem-vs-memory
reasoning as evidence of *why*, the `code-execution-2025-08-25`→GA
divergence as the flagged gotcha) — synthesis, not just concatenation of
the four answers.

(The example above and its diagram are original, applying the general
pattern to this repo's own content rather than reproducing the course's
material-selection example.)

## What's implemented — Chaining workflows

Exercise: [`0030_chaining_workflow.ts`](../src/0030_chaining_workflow.ts)
Run: `npm run chaining-workflow`

Where exercise 29's sub-tasks were independent, chaining is the opposite
case on purpose: step 2 needs step 1's actual output as its input, so
there's nothing to parallelize — one call has to finish before the next
one can even be built. The course's own example is the "long prompt
problem": pile several constraints into one request (no AI-authorship
mentions, no emojis, no clichéd writing) and Claude reliably violates at
least one, so a second, narrowly-scoped revision call fixes just that
rather than re-running the whole thing.

This exercise applies the same two-step shape to a different, code-
verifiable task: generate an elevator-pitch paragraph for a chapter doc
against four objective constraints (no hype words like "unlock" or
"seamless", no emoji, must cite a specific exercise number, ≤60 words),
then check the draft **with a regex/word-count, not by re-reading it**,
and only chain the revision call if a real violation is confirmed:

```mermaid
flowchart TD
    Doc["docs/tools.md"] --> Draft["Step 1: generate pitch"]
    Draft --> Check["Code check: hype words, emoji,\nexercise citation, word count"]
    Check -->|violation found| Revise["Step 2: chained fix\n(only the confirmed issue)"]
    Check -->|clean| Done1["Done"]
    Revise --> Recheck["Code check again"]
    Recheck --> Done2["Done"]
```

A real run against `tools.md` found a genuine violation — the draft came
in at 67 words, over the 60-word cap — and the chain fired:

```
Violations found, confirmed by code, not by re-reading it: is 67 words, over the 60-word limit

Step 2: chaining a targeted revision call to fix ONLY those issues...

Some issues remain after the revision pass: is 64 words, over the 60-word limit
```

Worth reporting honestly rather than re-running until it looked clean:
the chained fix **improved** the draft (67 → 64 words) but didn't fully
converge on the first pass. That's a real limit of the two-step pattern
as the lesson describes it — one targeted follow-up call is not
guaranteed to fully satisfy the constraint, only to move toward it. A
production version would either loop the revision step with its own
`maxIterations` cap (turning it into an evaluator-optimizer, the pattern
described earlier in this doc) or accept that some constraints need a
tighter step-1 prompt rather than relying on step 2 to always finish the
job. Chaining and evaluator-optimizer aren't the same pattern by
accident — this run is a concrete example of exactly where the boundary
between them sits.

(The example, diagram, and constraints above are original, applying the
general pattern to this repo's own content rather than reproducing the
course's article-revision example.)

## What's implemented — Routing workflows

Exercise: [`0031_routing_workflow.ts`](../src/0031_routing_workflow.ts)
Run: `npm run routing-workflow`

The course's own example routes video-script requests by genre. This
exercise routes a *question about this repo* to exactly one chapter
doc — not all eleven — based on what the question is actually about:

```mermaid
flowchart TD
    Q["User question"] --> Router["Step 1: router\n(classify into one of 11 categories)"]
    Router -->|"Prompt Caching"| P1["Load prompt-caching.md only"]
    Router -->|"RAG"| P2["Load rag.md only"]
    Router -->|"MCP"| P3["Load mcp.md only"]
    Router -.->|"...8 more categories"| P4["..."]
    P1 & P2 & P3 --> A["Step 2: answer using\nonly that one chapter"]
```

Step 1 is deliberately cheap (`max_tokens: 20`) — the router's only job
is picking one of eleven labels, not answering anything. Step 2 proves
the actual point of routing over just stuffing every chapter into every
request "to be safe": only the matched file gets read off disk and
passed as context. Three real questions, three different chapters,
each confirmed by measuring exactly how much of the corpus got loaded:

```
Question: How does prompt caching actually reduce API costs?
  Router chose: "Prompt Caching"
  Loaded only prompt-caching.md as context: 3057 bytes (4.1% of the full 11-chapter corpus) -- the other 10 chapters never entered this request.

Question: What's BM25 and how does it fit into the RAG pipeline here?
  Router chose: "RAG"
  Loaded only rag.md as context: 5119 bytes (6.9% of the full 11-chapter corpus) -- the other 10 chapters never entered this request.

Question: How do I register a resource on an MCP server?
  Router chose: "MCP"
  Loaded only mcp.md as context: 24826 bytes (33.5% of the full 11-chapter corpus) -- the other 10 chapters never entered this request.
```

Each answer was also genuinely grounded in only the routed chapter — the
MCP answer cited `registerResource()`'s two variants and the
resource-vs-tool error-handling distinction (both specific to `mcp.md`)
without needing the other ten chapters in context at all. The MCP
chapter being 33.5% of the whole corpus by itself (it's the biggest doc
in the repo after all these exercises) is also a real, if incidental,
demonstration of *why* routing matters more as a corpus grows — sending
every question through all eleven chapters gets more wasteful the more
chapters there are, while routing's cost stays roughly flat per query.

(The categories, questions, and code above are original, applying the
general pattern to this repo's own chapters rather than reproducing the
course's video-genre example.)

## What's implemented — Agents and tools

Exercise: [`0032_agents_and_tools.ts`](../src/0032_agents_and_tools.ts)
Run: `npm run agents-and-tools`

Every workflow above has a shape *this file* decided in advance. This
exercise is the other half: three deliberately generic, read-only tools
scoped to this repo's own `src/` and `docs/` folders — `list_files`,
`read_file`, `search_files` — none of which know anything about the
task they'll be used for, plus an underspecified goal nobody wrote
explicit logic for: *"find every exercise that runs concurrent Claude
calls with `Promise.all`, and explain what each one parallelizes."*
Nothing in the exercise file knows the answer in advance.

The real run combined the tools in an order this file never specified —
list, then search, then read two different files — and showed something
more interesting than just tool-chaining: `search_files` matched
`0009_prompt_engineering.ts` too, because `Promise.allSettled` contains
`Promise.all` as a substring. Claude noticed the difference and
**excluded** it from the final answer rather than reporting every raw
match:

> "The two promising hits with actual `Promise.all` usage... Let me read
> both now." *(then, after reading:)* "Here are the two files... that use
> `Promise.all` to make multiple Claude API calls concurrently"

That's judgment applied to a tool's raw output, not just tool
execution — a `search_files` implementation that only does substring
matching genuinely can't distinguish `Promise.all(` from
`Promise.allSettled(` on its own; only reading the actual code and
reasoning about it can. No workflow above needed anything like that,
because none of them had an open-ended enough task to produce a false
positive worth noticing in the first place.

## What's implemented — Environment inspection

Exercise: [`0033_environment_inspection.ts`](../src/0033_environment_inspection.ts)
Run: `npm run environment-inspection`

A tool's return value tells an agent what *it* did, not what state the
world is actually in afterward — `write_file` succeeding just means the
bytes landed on disk, not that the result is correct. This repo's own
session already leans on that distinction constantly: every exercise
built in this session got `npx tsc --noEmit` run against it after
editing, specifically because "the edit applied" and "the edit is
correct" are different facts. This exercise turns that same habit into
an agent's own job — fix a scratch file with two independent, real
TypeScript errors, using a `run_typecheck` tool as the *only* way to
know whether an edit actually worked, rather than declaring success
because a `write_file` call returned "File written."

```
run_typecheck() -> FAIL:
outputs/environment-inspection/broken.ts(5,30): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.
...

Claude: There are two errors: ... Let me fix both now:
  ran write_file() -> File written.
  ran run_typecheck() -> PASS: no type errors.

run_typecheck was called 2 time(s) during this run.
Final independent verification: the file genuinely passes type-checking now.
```

Worth reporting honestly: the *first* run of this exercise hit a real
bug in the harness itself, not in Claude's fix. `run_typecheck` invoked
`tsc` with an explicit file path on the CLI, which conflicts with this
project's own `tsconfig.json` (`error TS5112`) — `tsc` refuses to run at
all rather than falling back to defaults, so the tool structurally
*could not pass*, regardless of whether Claude's fix was correct. Claude
actually reasoned around it correctly in that broken run too (it
recognized `TS5112` was a tooling error, not a type error, and correctly
described the code as fixed) — but the exercise's own final,
independent verification still failed, because the bug was real. Fixed
with `--ignoreConfig` (the flag the error message itself suggested); the
corrected run above is genuinely clean, confirmed by a typecheck call
outside the agent's own loop entirely, the same "don't just trust the
agent's own report" instinct the exercise is about, applied to the
exercise's author too.

## What's implemented — Workflows vs. agents

This closing comparison uses evidence from this repo's own six
exercises rather than restating the course's own pros/cons table:

| | Workflows (`0029`–`0031`) | Agents (`0032`–`0033`) |
|---|---|---|
| **Number of Claude calls per run** | Fixed by the code — parallelization always fires exactly 4+1, chaining 1 or 2, routing always exactly 2 | Not knowable in advance — `0032` took 4 tool calls, `0033` took 2 `run_typecheck` calls, neither number is written down anywhere in the exercise |
| **Could I write an assertion for it beforehand?** | Yes — "wall-clock < sum of durations" (`0029`), "word count ≤ 60" (`0030`), "category ∈ the 11 known labels" (`0031`) | Only after watching a run — "did it notice the `Promise.allSettled` false positive" isn't a check you write before seeing what happens |
| **A real failure this session** | `0030`'s chained fix *improved* the draft but didn't fully converge (67→64 words, still over) — the two-step pattern doesn't guarantee full success in one pass | `0033`'s first run failed for a reason that had nothing to do with the agent's own reasoning at all — a harness bug even the agent's own correct judgment couldn't route around |
| **What that failure teaches** | A fixed shape is honest about its own limits — you can *see* exactly where it fell short (still 4 words over) rather than wondering what happened | An open-ended tool loop can be right about the actual task and still get blocked by something outside its control — harder to isolate whose "fault" a failure is |

The practical takeaway isn't "agents are worse" — `0032`'s
false-positive exclusion is something no fixed workflow here attempted,
because none of the workflow tasks were open-ended enough to produce a
false positive worth catching. It's that **the workflow exercises are
individually easier to reason about and verify**, precisely because
their shape is fixed before Claude ever runs — which matches the
general engineering instinct this whole repo already leans on: reach for
the fixed shape when you can picture it, and save the open-ended tool
loop for the cases where you genuinely can't.

## Why it matters

Neither pattern is free — a workflow only helps once you've actually
written the fixed sequence of steps in code, and an agent only helps
once you trust it with the judgment calls a workflow would otherwise
make for it. Knowing the name and shape of a pattern like
evaluator-optimizer *before* needing it is what turns "let me figure out
how to structure this loop" into "this is an evaluator-optimizer, I
know the shape already" — a repeatable recipe rather than a from-scratch
design decision every time a task needs iteration.

(The diagram and worked example above are original, adapted to this
repo's own content — not a reproduction of the course's slides or its
image-to-CAD example.)

← [Back to README](../README.md)
