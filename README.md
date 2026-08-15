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
| 21 | `mcp-project-setup` | [0021_mcp_project_setup.ts](src/0021_mcp_project_setup.ts) | MCP project setup — client/server handshake over stdio | [MCP](docs/mcp.md) |
| 22 | `mcp-defining-tools` | [0022_mcp_defining_tools.ts](src/0022_mcp_defining_tools.ts) | Defining tools with MCP — server-side tools called through a Claude agentic loop | [MCP](docs/mcp.md) |
| 23 | `mcp-inspector` | [0022_mcp_defining_tools_server.ts](src/0022_mcp_defining_tools_server.ts) | The server inspector — verifying a server with the official MCP Inspector, independent of any client code | [MCP](docs/mcp.md) |
| 24 | `mcp-implementing-a-client` | [0024_mcp_implementing_a_client.ts](src/0024_mcp_implementing_a_client.ts) | Implementing a client — a reusable `MCPClient` wrapper (tools, prompts, resources) | [MCP](docs/mcp.md) |
| 25 | `mcp-defining-resources` | [0025_mcp_defining_resources.ts](src/0025_mcp_defining_resources.ts) | Defining resources — a static and a templated MCP resource serving this repo's own `docs/` folder | [MCP](docs/mcp.md) |
| 26 | `mcp-accessing-resources` | [0026_mcp_accessing_resources.ts](src/0026_mcp_accessing_resources.ts) | Accessing resources — an interactive chat REPL that resolves `@filename` mentions into prompt context | [MCP](docs/mcp.md) |
| 27 | `mcp-defining-prompts` | [0027_mcp_defining_prompts.ts](src/0027_mcp_defining_prompts.ts) | Defining prompts — a server-authored `format` prompt driving the exercise 22 tool-use loop | [MCP](docs/mcp.md) |
| 28 | `mcp-prompts-in-the-client` | [0028_mcp_prompts_in_the_client.ts](src/0028_mcp_prompts_in_the_client.ts) | Prompts in the client — an interactive chat combining `/command` prompts, `@mention` resources, and tool use | [MCP](docs/mcp.md) |
| 29 | `parallelization-workflow` | [0029_parallelization_workflow.ts](src/0029_parallelization_workflow.ts) | Parallelization workflows — grading a chapter doc against 4 independent criteria concurrently, then aggregating | [Agents and Workflows](docs/agents-and-workflows.md) |
| 30 | `chaining-workflow` | [0030_chaining_workflow.ts](src/0030_chaining_workflow.ts) | Chaining workflows — generate a pitch, code-check it, chain a targeted revision if it violates a constraint | [Agents and Workflows](docs/agents-and-workflows.md) |
| 31 | `routing-workflow` | [0031_routing_workflow.ts](src/0031_routing_workflow.ts) | Routing workflows — classify a question into 1 of 11 chapters, then answer using only that chapter | [Agents and Workflows](docs/agents-and-workflows.md) |
| 32 | `agents-and-tools` | [0032_agents_and_tools.ts](src/0032_agents_and_tools.ts) | Agents and tools — abstract list/read/search tools combined to solve an underspecified goal | [Agents and Workflows](docs/agents-and-workflows.md) |
| 33 | `environment-inspection` | [0033_environment_inspection.ts](src/0033_environment_inspection.ts) | Environment inspection — an agent that verifies its own fix with a real `tsc` run instead of assuming | [Agents and Workflows](docs/agents-and-workflows.md) |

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
| [MCP](docs/mcp.md) | Model Context Protocol — client/server setup over stdio, tools, resources, prompts |
| [Agents and Workflows](docs/agents-and-workflows.md) | Evaluator-optimizer, parallelization, chaining, routing, agents+tools, environment inspection, workflows vs. agents |

*(The Skilljar course this repo is based on doesn't include an MCP module —
these exercises follow the separate DeepLearning.AI/Anthropic course
["MCP: Build Rich-Context AI Apps with Anthropic"](https://www.deeplearning.ai/short-courses/mcp-build-rich-context-ai-apps-with-anthropic/),
reimplemented in TypeScript against the
[`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk)
the same way the rest of this repo follows the Anthropic API course.)*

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
