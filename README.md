# Claude with the Anthropic API — TypeScript

Personal exercise repo for Anthropic's Skilljar course
[*Claude with the Anthropic API*](https://anthropic.skilljar.com/claude-with-the-anthropic-api/287780).

The course ships its exercises in Python. Everything here is reimplemented in
**TypeScript** against the current [`@anthropic-ai/sdk`](https://github.com/anthropics/anthropic-sdk-typescript)
instead, one file per exercise, in course order.

## Setup

```bash
npm install
```

Create a `.env` file in the project root:

```
ANTHROPIC_API_KEY=sk-ant-...
```

Some later exercises need extra assets already checked into [`assets/`](assets)
(sample images, a PDF, a CSV, a markdown report) — nothing further to
download. The [Multi-Index RAG pipeline](src/0015_multi_index_rag_pipeline.ts)
exercise also expects a `VOYAGE_API_KEY` for live embeddings; without one it
degrades gracefully to lexical-only (BM25) search.

## Running an exercise

Each exercise is `npm run <script>`:

```bash
npm run request
npm run prompt-caching
npm run code-execution-files
# ...etc, see the table below
```

## Exercises

| # | Script | File | Topic | Chapter |
|---|--------|------|-------|---------|
| 1  | `request` | [0001_request.ts](src/0001_request.ts) | A first Messages API call | [Fundamentals](docs/fundamentals.md) |
| 2  | `multi-turn` | [0002_multi_turn.ts](src/0002_multi_turn.ts) | Multi-turn conversations | [Fundamentals](docs/fundamentals.md) |
| 3  | `chat` | [0003_chat.ts](src/0003_chat.ts) | Interactive chat REPL | [Fundamentals](docs/fundamentals.md) |
| 4  | `system-prompts` | [0004_system_prompts.ts](src/0004_system_prompts.ts) | System prompts | [Fundamentals](docs/fundamentals.md) |
| 5  | `system-prompt-exercise` | [0005_system_prompt_exercise.ts](src/0005_system_prompt_exercise.ts) | System prompt exercise | [Fundamentals](docs/fundamentals.md) |
| 6  | `streaming` | [0006_streaming.ts](src/0006_streaming.ts) | Streaming responses | [Fundamentals](docs/fundamentals.md) |
| 7  | `structured-data` | [0007_structured_data.ts](src/0007_structured_data.ts) | Structured data via prefill | [Structured Output](docs/structured-output.md) |
| 8  | `prompt-evals` | [0008_prompt_evals.ts](src/0008_prompt_evals.ts) | Generating test datasets & running evals | [Prompt Engineering](docs/prompt-engineering.md) |
| 9  | `prompt-engineering` | [0009_prompt_engineering.ts](src/0009_prompt_engineering.ts) | Iterative prompt engineering with an HTML eval report | [Prompt Engineering](docs/prompt-engineering.md) |
| 10 | `tool-functions` | [0010_tool_functions.ts](src/0010_tool_functions.ts) | Defining and using multiple tools | [Tools](docs/tools.md) |
| 11 | `fine-grained-tool-calling` | [0011_fine_grained_tool_calling.ts](src/0011_fine_grained_tool_calling.ts) | Fine-grained (eager) tool-input streaming | [Tools](docs/tools.md) |
| 12 | `text-edit-tool` | [0012_text_edit_tool.ts](src/0012_text_edit_tool.ts) | The text editor tool, sandboxed | [Tools](docs/tools.md) |
| 13 | `web-search-tool` | [0013_web_search_tool.ts](src/0013_web_search_tool.ts) | The web search tool | [Tools](docs/tools.md) |
| 14 | `text-chunking` | [0014_text_chunking_strategies.ts](src/0014_text_chunking_strategies.ts) | Text chunking strategies for RAG | [RAG](docs/rag.md) |
| 15 | `multi-index-rag` | [0015_multi_index_rag_pipeline.ts](src/0015_multi_index_rag_pipeline.ts) | A multi-index RAG pipeline (BM25 + vector + RRF) | [RAG](docs/rag.md) |
| 16 | `extended-thinking` | [0016_extended_thinking.ts](src/0016_extended_thinking.ts) | Extended (adaptive) thinking | [Extended Thinking](docs/extended-thinking.md) |
| 17 | `image-support` | [0017_image_support.ts](src/0017_image_support.ts) | Image support (vision) | [Multimodal](docs/multimodal.md) |
| 18 | `pdf-support` | [0018_pdf_support.ts](src/0018_pdf_support.ts) | PDF support + citations | [Multimodal](docs/multimodal.md) |
| 19 | `prompt-caching` | [0019_prompt_caching.ts](src/0019_prompt_caching.ts) | Prompt caching in action | [Prompt Caching](docs/prompt-caching.md) |
| 20 | `code-execution-files` | [0020_code_execution_files_api.ts](src/0020_code_execution_files_api.ts) | Code execution tool + Files API | [Code Execution](docs/code-execution.md) |

## Chapters

Comprehensive write-ups of the biggest topics, each covering the concept,
what's implemented, real findings from actually running the code, and notes
on where the current API diverges from what the course teaches:

| Chapter | Covers |
|---|---|
| [Fundamentals](docs/fundamentals.md) | Requests, multi-turn conversations, chat, system prompts, streaming |
| [Structured Output & Prefill](docs/structured-output.md) | Assistant message prefill, and its current replacement |
| [Prompt Engineering & Evaluation](docs/prompt-engineering.md) | Dataset generation, model + code graders, iterative prompt techniques |
| [Tools](docs/tools.md) | Client-side tool functions, fine-grained tool streaming, the text editor tool, the web search tool |
| [RAG](docs/rag.md) | Text chunking strategies, BM25 + vector search, Reciprocal Rank Fusion |
| [Extended Thinking](docs/extended-thinking.md) | Adaptive thinking, multi-turn thinking preservation, redacted thinking |
| [Multimodal](docs/multimodal.md) | Image support (vision), PDF support, citations across document types |
| [Prompt Caching](docs/prompt-caching.md) | Cache writes/reads, TTLs, verifying hits from real usage stats |
| [Code Execution & Files API](docs/code-execution.md) | The code execution sandbox, file upload/download, container reuse |

*(This repo doesn't cover MCP — the Skilljar course this is based on
doesn't include an MCP module. The chapters above track what's actually
implemented here.)*

## Project structure

```
src/            one numbered .ts file per exercise, runnable via npm scripts
assets/         input resources exercises read from (images, PDF, CSV, sample report)
outputs/        everything exercises generate (datasets, eval reports, sandboxes) — gitignored
```

## Notes on the Python → TypeScript port

The course material sometimes lags the current Anthropic API. Where the two
diverged, this repo follows the **current** API rather than the course's
Python snippets — for example:

- Adaptive thinking (`thinking: { type: "adaptive" }`) instead of the
  deprecated fixed `budget_tokens` budget
- `eager_input_streaming: true` instead of the older `fine_grained` flag for
  fine-grained tool-call streaming
- `text_editor_20250728` / `str_replace_based_edit_tool` instead of the
  retired `text_editor_20250124` / `str_replace_editor`
- `web_search_20260209` instead of `web_search_20250305`
- `code_execution_20260120`, which is now GA (no beta header required)

Each exercise file has inline comments explaining the *why*, not just the
*what* — written as notes to a future reader, same as the rest of the code.
