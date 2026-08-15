# Model Context Protocol (MCP)

Exercise: [`0021_mcp_project_setup.ts`](../src/0021_mcp_project_setup.ts) +
[`0021_mcp_project_setup_server.ts`](../src/0021_mcp_project_setup_server.ts)
Run: `npm run mcp-project-setup`

## The core idea

MCP standardizes how a client (an app talking to Claude) discovers and calls
capabilities exposed by a separate server process — tools, resources, and
prompts — over a transport like stdio, instead of every app hand-rolling its
own tool-calling glue. This section follows the DeepLearning.AI/Anthropic
course [*MCP: Build Rich-Context AI Apps with
Anthropic*](https://www.deeplearning.ai/short-courses/mcp-build-rich-context-ai-apps-with-anthropic/)
(a separate course from the Skilljar one the rest of this repo is based on),
reimplemented in TypeScript against the official
[`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk)
instead of the course's Python `mcp` package.

One client, many servers — and a server is usually a thin wrapper. The
client side (the app talking to Claude) isn't limited to one connection:
`main.py` in the course original, and this repo's own exercises, all
accept a *dict* of connected clients, one per server. And a server
itself rarely does its own work from scratch — the whole point of
exposing something as an MCP tool/resource/prompt is usually to wrap
access to something that already exists (a database, a SaaS API, a local
filesystem) behind that same uniform interface, so any MCP client can
reach it the same way regardless of what's actually behind it:

```mermaid
flowchart LR
    App["Our app"] --> Client["MCP Client"]
    Client --> S1
    Client --> S2

    subgraph S1["MCP Server A"]
        T1[Tools]
        R1[Resources]
        P1[Prompts]
    end
    subgraph S2["MCP Server B"]
        T2[Tools]
        R2[Resources]
        P2[Prompts]
    end

    S1 --> O1["Outside service\n(e.g. a real API)"]
    S2 --> O2["Outside service\n(e.g. a database)"]
```

This repo's own exercises only ever run one server at a time and that
server only ever wraps an in-memory doc store rather than a real outside
service — enough to demonstrate the protocol without needing a live
third-party API as a dependency — but the shape generalizes directly:
swap `0025_mcp_defining_resources_server.ts`'s in-memory `docs` record
for, say, a real filesystem, GitHub's API, or a database, and nothing
about the client side changes.

(This diagram is an original recreation of the general architecture for
documentation purposes, not a copy of any course material.)

### Who decides to invoke each primitive

The three things a server exposes — tools, resources, prompts — don't
just differ in what they return. They differ in **who's in the driver's
seat**, which is a better way to keep them straight than memorizing three
separate APIs:

| | Decided by | Demonstrated in |
|---|---|---|
| **Tools** | **Claude**, mid-conversation — it reads the schema, decides a call is warranted, and the result comes back to *it* as a `tool_result` | [Exercise 22](../src/0022_mcp_defining_tools.ts): Claude chooses when to call `read_doc_contents`/`edit_document` |
| **Resources** | **Our own app code** — a `readResource()` call we wrote decides when to fetch, and the result gets spliced into the prompt *before* Claude ever sees the request | [Exercises 25–26](../src/0026_mcp_accessing_resources.ts): parsing `@doc.md` out of the user's message is our code's decision, not Claude's |
| **Prompts** | **The user**, explicitly — typically via some deliberate trigger (a slash command, a button, a menu pick) rather than free text the app has to interpret | [Exercises 27–28](../src/0028_mcp_prompts_in_the_client.ts): typing `/format tools.md` is what triggers `getPrompt()`, not any heuristic in our code or a choice Claude makes |

The practical consequence: tools need a *good schema* (Claude is reading
it to decide), resources need *good matching logic* in the client (our
code is deciding), and prompts need a *good instruction* written once by
the server author (the user is just invoking it by name). Same protocol,
three different places the "decide to use this" judgment actually lives —
which is also why exercise 28 needed all three wired into one REPL to
show the full picture, rather than any single exercise being able to
demonstrate it alone.

(This table is an original summary of a general MCP distinction, not a
reproduction of any course material.)

## What's implemented — Project setup

This is lesson 1: get the plumbing working *before* any real capabilities
exist. Two files, mirroring the course's `main.py` / `mcp_server.py` split
(an MCP client and server are always separate processes):

- **`0021_mcp_project_setup_server.ts`** — a bare `McpServer`, connected to
  a `StdioServerTransport`. No tools, resources, or prompts registered yet.
- **`0021_mcp_project_setup.ts`** — spawns that server as a subprocess,
  connects an MCP `Client` to it over stdio, and wires whatever tools it
  reports into the same chat-loop shape as
  [exercise 3](../src/0003_chat.ts). With zero tools registered, this
  should behave exactly like plain chat — the point is proving the
  client/server handshake works, not that anything interesting happens yet.

## A gotcha found while porting this

A freshly constructed `McpServer` with no tools registered **does not
advertise the `tools` capability at all** — `setToolRequestHandlers()` only
runs the first time a tool is registered (`server/mcp.js`). Calling
`client.listTools()` against such a server doesn't return an empty list; it
throws `McpError: MCP error -32601: Method not found`, because the server
never set up a handler for that method in the first place.

The fix is to check `client.getServerCapabilities()?.tools` before calling
`listTools()`, and treat an absent capability as "no tools" rather than
letting the call throw:

```ts
const hasTools = client.getServerCapabilities()?.tools !== undefined;
const mcpTools = hasTools ? (await client.listTools()).tools : [];
```

This matters beyond the empty-server case too: any MCP server can legally
omit whole capability categories (no `resources`, no `prompts`), and a
generic client has to probe capabilities rather than assume every method is
always callable.

## What's implemented — Defining tools with MCP

Exercise: [`0022_mcp_defining_tools.ts`](../src/0022_mcp_defining_tools.ts) +
[`0022_mcp_defining_tools_server.ts`](../src/0022_mcp_defining_tools_server.ts)
Run: `npm run mcp-defining-tools`

The server from project setup gets two real tools, `read_doc_contents` and
`edit_document`, registered via `server.registerTool(name, config, cb)`
with Zod input schemas — operating on the same in-memory document fixture
(`deposition.md`, `spec.txt`, etc.) as the course's Python
`mcp_server.py`. Thrown errors (e.g. an unknown `docId`) are caught
automatically by the SDK and turned into a `CallToolResult` with
`isError: true` — no manual try/catch needed in the tool callback itself.

The client side is the same agentic tool-use loop as [exercise
10](../src/0010_tool_functions.ts) (call Claude, run whatever tools it
asked for, feed results back, repeat until `stop_reason` isn't
`"tool_use"`), except running a tool now means a round trip through the
MCP client's `callTool()` to the separate server process instead of a
local function dispatch. Claude can't tell the difference — from its side
these are just tools with a name, description, and input schema, the same
as any client-side tool.

Three demo conversations exercise this end-to-end: a plain read, an edit
followed by a read of the *same* document in one conversation (confirming
the mutation lands in the server's in-memory store and isn't just returned
to the caller), and a read of a nonexistent doc id (confirming the
server-thrown error surfaces as `tool_result.is_error` that Claude can see
and explain, rather than crashing the client).

## What's implemented — The server inspector

Run (web UI): `npm run mcp-inspector`

The [`@modelcontextprotocol/inspector`](https://github.com/modelcontextprotocol/inspector)
is the official dev tool for exercising an MCP server directly — no
hand-written client, no Claude in the loop at all. `npm run mcp-inspector`
spawns the exercise 22 server
([`0022_mcp_defining_tools_server.ts`](../src/0022_mcp_defining_tools_server.ts))
over stdio and opens a local web UI (`http://localhost:6274`, token
printed on start) for browsing its tools, filling in arguments by hand, and
calling them — the same server, inspected through a completely independent
code path from the `Client` this repo's own exercises use.

It also has a scriptable `--cli` mode, useful for exactly the kind of
verification this repo already leans on elsewhere (see
[code-execution.md](code-execution.md) for the same "run it and check what
actually happened" approach). Confirmed against the exercise 22 server:

```bash
# List tools -- cross-checks the schemas this repo's own client builds independently
node_modules/.bin/mcp-inspector --cli node_modules/.bin/tsx src/0022_mcp_defining_tools_server.ts \
  --method tools/list

# Call a tool directly, no Claude involved
node_modules/.bin/mcp-inspector --cli node_modules/.bin/tsx src/0022_mcp_defining_tools_server.ts \
  --method tools/call --tool-name read_doc_contents --tool-arg docId=deposition.md
```

The error path matters here too: calling `read_doc_contents` with an
unknown `docId` returns `{"content": [...], "isError": true}` **and** the
CLI process itself exits with status `5` — a nonzero exit specifically for
"the tool ran and reported an error," distinct from a connection failure or
malformed request. That's what makes `--cli` mode usable in a script or CI
step rather than just a manual smoke test: the exit code alone tells you
whether the server-side tool logic is behaving, without parsing output.

## What's implemented — Implementing a client

Exercise: [`0024_mcp_implementing_a_client.ts`](../src/0024_mcp_implementing_a_client.ts)
Run: `npm run mcp-implementing-a-client`

Exercises 21 and 22 talked to the SDK's `Client` directly, inline, in
whatever file needed it — fine for one server, but the course's own
architecture (`core/chat.py` juggling a `dict[str, MCPClient]` across
several servers at once) needs a reusable wrapper with a stable app-level
API, not raw SDK calls repeated in every file. `MCPClient` here is a
direct TypeScript port of the course's `core/mcp_client.py`: `connect()`,
`listTools()`, `callTool()`, `listPrompts()`, `getPrompt()`,
`readResource()`, `close()`.

Every list/read method checks the negotiated server capability first —
the same guard from exercise 21's "empty server" bug, now centralized in
one place instead of re-derived per caller. To actually prove that
matters (rather than just asserting it), this exercise runs the wrapper
against the *same* server as exercise 22
([`0022_mcp_defining_tools_server.ts`](../src/0022_mcp_defining_tools_server.ts)),
which has tools but no prompts or resources registered:

```
listTools() -> read_doc_contents, edit_document
callTool("read_doc_contents") -> This deposition covers the testimony of Angela Smith, P.E.
listPrompts() -> [0 prompts] (server has none yet)
readResource("docs://documents") -> undefined (server has no resources yet)
```

`listPrompts()` and `readResource()` come back empty/`undefined` instead
of throwing — the wrapper degrades gracefully against a server that
doesn't implement everything, rather than only working by accident
against a server that happens to.

## What's implemented — Defining resources

Exercise: [`0025_mcp_defining_resources.ts`](../src/0025_mcp_defining_resources.ts) +
[`0025_mcp_defining_resources_server.ts`](../src/0025_mcp_defining_resources_server.ts)
Run: `npm run mcp-defining-resources`

Exercise 24's `MCPClient.readResource()` only ever proved it returns
`undefined` against a server with no resources — this exercise finally
gives it something real to read. Rather than a fixture of made-up
legal-document snippets (the course's own `deposition.md` /
`report.pdf` placeholders), the server's "doc store" is **this project's
own [`docs/`](.) folder** — the actual chapter write-ups
(`fundamentals.md`, `tools.md`, `rag.md`, ...) — loaded into memory once
at startup via `readdirSync`/`readFileSync`. `edit_document` only mutates
that in-memory copy; the real files on disk are never touched, so the
tool is safe to call even though it's now operating on real repo content.

Two resources sit on top of the same tool pair from exercise 22:

- **`docs://documents`** — a static resource (`registerResource(name, uri,
  config, cb)`), `application/json`, listing every doc's filename.
- **`docs://documents/{docId}`** — a templated resource
  (`registerResource(name, new ResourceTemplate(...), config, cb)`),
  `text/markdown`, returning one doc's content. The `{docId}` variable
  comes through the read callback's second argument, not a separate
  "input" argument the way a tool call works.

The client reuses `MCPClient` from exercise 24 rather than talking to the
SDK directly — proof the wrapper is actually reusable across servers, not
just convenient for the one it was written against. It reads
`tools.md`'s resource, edits its heading through the `edit_document`
tool, re-reads the *same resource* to confirm the server's in-memory copy
changed, then reads the real file directly off disk (bypassing the
server entirely) to confirm it didn't:

```
readResource("docs://documents") -> ["code-execution.md","extended-thinking.md","fundamentals.md","mcp.md","multimodal.md","prompt-caching.md","prompt-engineering.md","rag.md","structured-output.md","tools.md"]

readResource("docs://documents/tools.md") ->
# Tool Use: Functions, Streaming, and Anthropic's Built-in Tools
...

After edit_document, same resource read again ->
# Tool Use (edited in-memory by exercise 25)

Real docs/tools.md on disk still starts with the original heading: true

readResource(nonexistent.md) -> threw: MCP error -32603: Doc with id nonexistent.md not found
```

That last line is a real protocol difference from tools, not just a style
choice: a `CallToolResult` has an `isError` field, so a failing tool call
still returns normally and the caller checks a flag. A resource read has
no equivalent result-shape for failure — a thrown error on the server
comes back as the JSON-RPC request itself failing, so `readResource()`
*rejects* rather than resolving with an error value. The demo's `docId`
case needs a `try`/`catch`, while exercise 22's tool-error case just
checked `toolResult.isError`.

## A second bug found while wiring this up

`MCPClient` from exercise 24 has an unconditional `main()` call at the
bottom of its file, meant to run its own demo. Once
`0025_mcp_defining_resources.ts` started `import`ing `MCPClient` from
that file, Node executed exercise 24's entire demo as a side effect of
the import — its output showed up interleaved before exercise 25's own,
every run. The fix is the standard Node ESM "was this file run directly"
guard:

```ts
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
```

Worth calling out because it's an easy trap the moment any exercise stops
being a single, standalone script and starts exporting something another
file imports — this repo's one-file-per-exercise convention had quietly
been hiding this class of bug until a file was reused for the first time.

## What's implemented — Accessing resources

Exercise: [`0026_mcp_accessing_resources.ts`](../src/0026_mcp_accessing_resources.ts)
Run: `npm run mcp-accessing-resources`

Exercise 22 gave Claude a `read_doc_contents` *tool* — Claude decides to
call it, a round trip happens, the result comes back as a `tool_result`.
This is the other way resources get used: the **application** notices an
`@tools.md`-style mention in the user's own message, resolves it through
`MCPClient.readResource()` before the request to Claude is even built,
and splices the content straight into the prompt. No tools are passed to
this exercise's `chat()` call at all — there's nothing left for Claude to
decide or call, the context is just already there.

This is an interactive REPL (same shape as [exercise 3](../src/0003_chat.ts)),
not a fixed demo — type your own questions, e.g. `What's in @mcp.md?`, and
mention any filename from `docs/`. Two things worth calling out from
actually using it:

- **A real parsing bug**: the first version pulled mentions out by
  splitting on whitespace, which captured `"tools.md,"` — comma and all —
  out of `"@tools.md, which exercise..."`. That never matches the real
  doc id `"tools.md"`, so the mention silently failed to resolve. Fixed
  by matching `@` followed only by word characters, dots, and hyphens
  (`/@([\w.-]+)/g`), which stops at the comma instead of swallowing it.
- **A "you have to trust it's working" UX gap**: with no output between
  hitting Enter and the response appearing, a multi-second wait for a
  longer doc reads as a hang rather than progress. A `  ...thinking`
  line printed immediately after submitting fixes that — cheap, but the
  kind of thing that only shows up from actually running the thing
  interactively rather than in a scripted demo.

### How an `@`-mention actually resolves

Before the app can match `@tools.md` against anything, it needs to know
which doc ids exist at all — that's a `ReadResourceRequest` for the
static `docs://documents` resource (from exercise 25), answered with a
`ReadResourceResult` containing the list of filenames. Only *then* does
`@tools.md` get compared against that list and, if it matches, resolved
to its content with a second `ReadResourceRequest` for
`docs://documents/tools.md`. Four participants, same shape regardless of
which resource is being fetched:

```mermaid
sequenceDiagram
    participant U as User
    participant A as Our code (0026)
    participant C as MCP Client (SDK)
    participant S as MCP Server (0025/0027)

    U->>A: "What's in @tools.md?"
    A->>C: readResource("docs://documents")
    C->>S: ReadResourceRequest
    S-->>C: ReadResourceResult (doc id list)
    C-->>A: ["tools.md", "rag.md", ...]
    Note over A: "tools.md" matches a mention -- resolve it
    A->>C: readResource("docs://documents/tools.md")
    C->>S: ReadResourceRequest
    S-->>C: ReadResourceResult (doc content)
    C-->>A: file content
    A->>A: splice content into the prompt as <context>
    A->>U: send augmented prompt to Claude, print the answer
```

(This diagram is an original recreation of the request/response shape
for *this repo's* implementation, not a copy of any course material —
built to document the actual code above, which is what matters here.)

## What's implemented — Defining prompts

Exercise: [`0027_mcp_defining_prompts.ts`](../src/0027_mcp_defining_prompts.ts) +
[`0027_mcp_defining_prompts_server.ts`](../src/0027_mcp_defining_prompts_server.ts)
Run: `npm run mcp-defining-prompts`
Also testable directly: `npm run mcp-inspector-prompts` (Inspector's
Prompts tab lets you pick `format`, fill in `docId`, and see the exact
messages it returns — before wiring it into any client code at all)

`listPrompts()` has returned `[]` since exercise 24, against every server
built so far — none of them registered one. This server adds `format`, a
prompt registered with `server.registerPrompt(name, config, cb)`. The
distinction from a tool matters: a tool is something *Claude* decides to
call mid-conversation; a prompt is something the *client* asks the server
for by name, up front, getting back a ready-made list of messages to seed
the conversation with. The value isn't the mechanism — it's that the
server author gets to spend real effort wording one instruction well,
once, instead of every caller writing their own weaker version of
"please reformat this doc" from scratch.

The lesson's own worked example reformats a document *into* markdown —
this project's docs are already markdown, so the useful version of that
same idea here is a light structural tidy-up instead (headers, bullet
points, a table, only where it genuinely clarifies something) without
touching the actual technical content. Same mechanism, adapted to be
actually useful against this repo's real content rather than following
the example literally where it wouldn't make sense.

The client fetches the prompt, converts its `PromptMessage[]` into
`Anthropic.MessageParam[]`, and feeds that straight into the *same*
agentic tool-use loop from exercise 22 — proof that prompts, tools, and
resources compose rather than being three separate systems. Run against
`structured-output.md` (the shortest chapter doc, kept small on purpose
to keep the demo's token count down):

```
listPrompts() -> format

structured-output.md before:
# Structured Output & Assistant Prefill
...

Claude: I'll start by reading the document to understand its current structure.
  ran read_doc_contents({"docId":"structured-output.md"}) -> ...
Claude: The doc is already fairly clear, but the "Current-API notes" section is
dense prose with several distinct points that would benefit from bullet
formatting. I'll restructure that section for scannability.
  ran edit_document({"docId":"structured-output.md", ...}) -> Updated structured-output.md (in-memory only)
Claude: The "Current-API notes" section was reformatted from dense prose into
three bullet points ...

Content actually changed: true
```

Claude didn't just follow instructions mechanically — it read the doc
first, identified which *specific* section actually needed restructuring
(rather than reformatting indiscriminately), and left the rest alone. The
prompt's job was giving it a well-scoped goal and pointing it at the
right tool; deciding *what* within that scope to change was still
Claude's own judgment call.

## What's implemented — Prompts in the client

Exercise: [`0028_mcp_prompts_in_the_client.ts`](../src/0028_mcp_prompts_in_the_client.ts)
Run: `npm run mcp-prompts-in-the-client`

Exercise 27 fetched `format` with one hardcoded call. This is the lesson
that actually belongs in an app: prompts as a `/command` a *user* types,
the same way exercise 26 made resources an `@mention` a user types. Both
mechanisms — plus tool use — now live in one interactive REPL, matching
how the course's own `core/cli_chat.py` combines them rather than keeping
each as an isolated demo:

- **`/format tools.md`** → `parseCommand()` splits it into `{name:
  "format", arg: "tools.md"}`, checks it against `listPrompts()`, calls
  `getPrompt("format", { docId: "tools.md" })`, and seeds the
  conversation with the messages that comes back — then runs the same
  agentic tool-use loop from exercise 22/27 so Claude can actually act on
  the instruction (calling `edit_document`).
- **A plain message with `@doc.md`** → falls through to exercise 26's
  `extractResourceContext()` unchanged.
- **Unlike exercise 26, tools are passed on every turn now** (not
  omitted) — `/format`'s whole point is driving `edit_document`, so tool
  use has to be available by default rather than deliberately withheld
  the way 26 did to isolate the resource-only mechanism.

Verified independently: the unknown-command path (typing `/nonexistent
tools.md` when only `format` is registered) correctly prints `Unknown
prompt "/nonexistent". Available: /format` without making an API call —
confirmed live. The `/format doc.md` → tool-use path reuses the exact
`getPrompt()` → `promptMessageToParam()` → agentic loop code already
proven end-to-end in exercise 27's own run (the "Defining prompts"
section above), and the REPL shape plus `@mention` resolution reuses
exercise 26's code, already proven end-to-end there. A full live run of
*this exact file* combining all three in one interactive session kept
getting killed by this sandbox's own background-task handling mid-test
(not a bug found in the script — the parts that did complete behaved
correctly) — worth running yourself with `npm run
mcp-prompts-in-the-client` to see the combined flow rather than taking
that composition on faith.

## Running it

All client scripts spawn their companion server via the local `tsx`
binary (`node_modules/.bin/tsx`), so they only work run from the project
root — same assumption the course's Python original makes about
`mcp_server.py` sitting next to `main.py`.

## Why it matters

Everything MCP does later — resources, prompts, remote servers — sits on
top of this same shape: a server declares capabilities, a client
discovers and calls them, and from the model's perspective an MCP tool and
a local function are indistinguishable. Getting the client/server split,
the stdio transport, and capability negotiation right in project setup is
what defining actual tools here — and everything after it — builds on.

← [Back to README](../README.md)
