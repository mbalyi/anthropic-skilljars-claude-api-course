# Prompt Engineering Techniques & Evaluation

Exercises: [`0008_prompt_evals.ts`](../src/0008_prompt_evals.ts) ·
[`0009_prompt_engineering.ts`](../src/0009_prompt_engineering.ts)
Run: `npm run prompt-evals` · `npm run prompt-engineering`

## The core idea

You can't reliably improve a prompt you can't measure. This pair of
exercises builds the full loop: generate a representative test dataset,
run a prompt against every case, grade the output, and iterate on the
prompt using the score as a compass — rather than eyeballing a handful of
outputs and guessing.

## 0008 — Generating test datasets & running evals

A complete evaluation pipeline for an "AWS coding assistant" use case:

- **`generateDataset(count)`** — asks Claude to synthesize realistic,
  varied test cases (rather than hand-writing them, which doesn't scale and
  tends to cluster around the cases you already thought of).
- **`runPrompt(testCase)`** — the prompt under test, using a format-keyed
  prefill technique to steer output shape.
- **`gradeOutput(testCase, output, ...)`** — a *model grader* (LLM-as-judge):
  Claude scores another Claude response against the test case's criteria.
  Includes a retry-on-invalid-JSON loop, because a grader occasionally
  returns malformed JSON (unescaped backslashes in a quoted regex, or a
  response missing the expected `score` key entirely) — both failure modes
  are handled explicitly rather than trusting the grader's output blindly.
- **`validateJson` / `validateRegex` / `validatePython`** — *code graders*:
  fast, deterministic syntax validators that don't need a model call at
  all. `validatePython` shells out to `python3 -c "import ast; ast.parse(...)"`
  to check Python syntax without executing untrusted code.
- **`runTestCase`** — combines the model grade and the syntax-validator
  score into one number (`(grade.score + syntaxScore) / 2`) so neither
  signal dominates alone.
- **`runEval`** — runs the whole dataset, with per-case error isolation so
  one bad case doesn't abort the run.

**Model choice matters here**: dataset generation and grading are
high-volume, low-reasoning-difficulty work, so a fast model (Haiku) is the
right fit economically — and it still supports assistant prefill, which
the grading prompts rely on for clean JSON output.

## 0009 — Iterative prompt engineering

A `PromptEvaluator` class wrapping the same generate → run → grade loop as
0008, plus an HTML report writer (`writeHtmlReport`) so score trends across
prompt iterations are visually comparable rather than buried in console
output. The file's `runPrompt` function went through four real revisions in
this repo's history — naive → **Being Specific** (concrete Type
A/B attributes) → **XML-tag structuring** → a worked one-shot example —
climbing from a baseline score to 8.33/10, which is a working demonstration
of the prompt-engineering techniques the course teaches, not just a
description of them:

- **Being Clear and Direct** — say exactly what you want, don't imply it
- **Being Specific** — enumerate concrete attributes/steps rather than
  vague adjectives ("good", "appropriate")
- **Structuring with XML tags** — `<task>`, `<constraints>`, `<output_format>`
  give the model unambiguous section boundaries in a long prompt
- **Providing examples (one-shot)** — a single worked example often moves
  the score more than another paragraph of instructions

A small `createLimiter(maxConcurrent)` helper caps concurrent API calls
during the eval run, and `escapeHtml()` keeps model output from breaking the
generated report when it contains `<`, `&`, etc.

## Why it matters

"Prompt engineering" without evaluation is just vibes. The pattern in these
two files — dataset, grader, score, iterate — is the same shape used by
serious eval frameworks (promptfoo, LangSmith evals, custom internal
harnesses); building it by hand once here is what makes the abstraction
legible later.

## Current-API notes

Both files lean on assistant prefill for clean, parseable output from the
grader and dataset generator — which is why they're pinned to Haiku (a
model where prefill still works), the same constraint documented in
[Structured Output](structured-output.md). New pipelines built against
4.6+-generation models should reach for `output_config.format` instead.

← [Back to README](../README.md)
