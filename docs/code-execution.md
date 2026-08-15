# Code Execution & the Files API

Exercise: [`0020_code_execution_files_api.ts`](../src/0020_code_execution_files_api.ts)
Run: `npm run code-execution-files`
Resource: [`assets/streaming.csv`](../assets/streaming.csv) (500-row
streaming-service churn dataset)
Output: [`outputs/code-execution/`](../outputs) (chart Claude generates, git-ignored)

## The core idea

The code execution tool gives Claude a sandboxed container to actually run
code in — Python, pandas, matplotlib, and friends pre-installed — instead
of just reasoning about what code *would* do. Paired with the Files API
(upload a file once, reference it by ID across requests instead of
re-encoding it in every message), this is what lets Claude do real data
analysis: load a dataset, compute statistics, produce a chart, and hand
back the actual output file.

## What's implemented

- **`uploadDataset()`** — `client.beta.files.upload(...)` for
  `streaming.csv`, under the Files API beta.
- **`container_upload` content block** — attaches the uploaded file to a
  code-execution message so Claude can read it from disk inside the
  sandbox.
- **`runWithCodeExecution(messages, containerId?)`** — the server runs its
  *own* internal tool-call loop (up to 10 iterations) before handing
  control back. If it hits that cap mid-task it returns
  `stop_reason: "pause_turn"` instead of `"end_turn"`; resuming just means
  resending the conversation as-is — **no extra user message appended** —
  since the trailing `server_tool_use` block is itself the signal that
  tells the server to continue.
- **`downloadOutputFiles(response)`** — walks every
  `bash_code_execution_tool_result` block in the response, and for any file
  the sandbox wrote, calls `retrieveMetadata()` + `download()` to pull the
  real bytes back and save them locally (to
  [`outputs/code-execution/`](../outputs)) — not just log that a file was
  created.
- **Container reuse across a *separate* request** — `demoContainerReuse`
  passes the first response's `container.id` into a second, independent
  `client.messages.create` call, to test whether state survives across
  requests.
- **`demoFilesApiCrud`** — exercises the rest of the Files API surface:
  `list()` (see everything currently uploaded/generated in the account) and
  `delete()` (clean up the source upload once the analysis is done).

## What actually happened when this ran (a real churn analysis)

Claude ran a genuine analysis on the 500-row dataset — computed pairwise
correlations against the `Churned` column, caught that four of the "top 5"
correlated columns were really one collinear engagement factor (0.73–0.85
inter-correlation) rather than four independent drivers, fit a multivariate
logistic model to confirm, and identified `CustomerServiceInteractionsLastYear`
as the real strongest driver (churn rate 25% → 59% from 0–2 to 4+ contacts
in a year). It then **caught and fixed its own chart** twice — noticing the
title's headline numbers didn't match what the code had actually computed,
and correcting them before calling the analysis done, rather than shipping
a plausible-looking but wrong caption.

## A real, documented gap between the docs and observed behavior

Anthropic's current documentation describes `code_execution_20260120` as
providing **REPL persistence** — implying variables should survive between
separate tool calls, and across container reuse between requests. This
repo's container-reuse demo tested that claim directly: in the *second*,
separate API call (same `container.id`, fresh request), Claude reported
that the `df` DataFrame built in the first request's code was **not**
available — "each of my tool calls runs as a separate, short-lived process;
nothing persists in RAM between them." What *did* survive was the
**filesystem**: leftover `.py` scripts and a `.csv` written to `/tmp` in the
first request were still there in the second, and Claude recovered by
re-reading the source CSV rather than relying on an in-memory variable.

The practical takeaway, verified rather than assumed: **container reuse
persists files on disk, not in-memory Python state, across separate
requests** — which actually matches the *original* course notebook's own
warning ("every time you execute code, you're starting with a completely
clean slate... you need to redeclare/reimport all variables") more closely
than the newer docs' "REPL persistence" framing does. If a multi-step
analysis needs data across requests, persist it to disk (`pickle`,
`parquet`, a CSV in `/tmp`) rather than assuming an in-memory variable will
still be there.

## Current-API notes

- Code execution (`code_execution_20260120`) is **GA** — no beta header
  needed on the `messages.create()` call itself, unlike older course
  material that references a `code-execution-2025-08-25` beta flag.
- The Files API is still beta — every `client.beta.files.*` call, and any
  `messages.create()` that references an uploaded file via
  `container_upload`, needs the `files-api-2025-04-14` header.
- This repo runs on Node 18, which has no global `File` (added in Node 20);
  the SDK's upload helper requires one regardless of runtime version, so the
  file polyfills `globalThis.File` from `node:buffer` at the top before any
  upload call runs.

## Why it matters

This is the exercise where "Claude reasons about data" becomes "Claude
verifiably computed something and can show its work" — the generated chart
and the corrected numbers in the final answer are checkable against the
sandbox's own `stdout`, not just asserted.

← [Back to README](../README.md)
