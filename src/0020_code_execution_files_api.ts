import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { File as NodeFile } from "node:buffer";
import Anthropic, { toFile } from "@anthropic-ai/sdk";

// Node 18 has no global `File` (added in Node 20) -- the SDK's file-upload
// helper requires one to exist on globalThis regardless of runtime version.
if (!("File" in globalThis)) {
  (globalThis as unknown as { File: unknown }).File = NodeFile;
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-opus-5";

// Code execution (`code_execution_20260120`) is GA -- no beta header needed
// on the messages call itself. The Files API is still beta, so every
// client.beta.files.* call (and any messages.create that references an
// uploaded file) needs the files-api-2025-04-14 header.
const FILES_BETA = ["files-api-2025-04-14"] as const;
const FILES_BETA_HEADER = { headers: { "anthropic-beta": FILES_BETA[0] } };

const CODE_EXECUTION_TOOL: Anthropic.ToolUnion = {
  type: "code_execution_20260120",
  name: "code_execution",
};

const DATA_PATH = path.join(process.cwd(), "assets", "streaming.csv");
const OUTPUT_DIR = path.join(process.cwd(), "outputs", "code-execution");

async function uploadDataset() {
  const uploaded = await client.beta.files.upload({
    file: await toFile(fs.createReadStream(DATA_PATH), undefined, {
      type: "text/csv",
    }),
    betas: [...FILES_BETA],
  });
  console.log(`Uploaded ${uploaded.filename} as ${uploaded.id} (${uploaded.size_bytes} bytes)\n`);
  return uploaded;
}

// The server runs its own tool-call loop internally (up to 10 iterations)
// before handing control back. If it hits that cap mid-task it returns
// stop_reason "pause_turn" instead of "end_turn" -- resuming just means
// resending the conversation as-is, with NO extra user message appended;
// the trailing server_tool_use block is what tells the server to continue.
async function runWithCodeExecution(
  messages: Anthropic.MessageParam[],
  containerId?: string,
): Promise<Anthropic.Message> {
  while (true) {
    const response = await client.messages.create(
      {
        model,
        max_tokens: 8000,
        container: containerId,
        tools: [CODE_EXECUTION_TOOL],
        messages,
      },
      FILES_BETA_HEADER,
    );

    if (response.stop_reason !== "pause_turn") {
      return response;
    }
    messages.push({ role: "assistant", content: response.content });
  }
}

async function downloadOutputFiles(response: Anthropic.Message) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const saved: string[] = [];

  for (const block of response.content) {
    if (block.type !== "bash_code_execution_tool_result") continue;
    const result = block.content;
    if (result.type !== "bash_code_execution_result" || !result.content) continue;

    for (const fileRef of result.content) {
      if (fileRef.type !== "bash_code_execution_output") continue;
      const metadata = await client.beta.files.retrieveMetadata(fileRef.file_id, {
        betas: [...FILES_BETA],
      });
      const downloadResponse = await client.beta.files.download(fileRef.file_id, {
        betas: [...FILES_BETA],
      });
      const bytes = Buffer.from(await downloadResponse.arrayBuffer());
      const safeName = path.basename(metadata.filename);
      const outPath = path.join(OUTPUT_DIR, safeName);
      fs.writeFileSync(outPath, bytes);
      saved.push(outPath);
    }
  }
  return saved;
}

function renderResponse(response: Anthropic.Message) {
  for (const block of response.content) {
    if (block.type === "text") {
      console.log(block.text.trim());
    } else if (block.type === "server_tool_use" && block.name === "bash_code_execution") {
      const command = (block.input as { command?: string }).command ?? "";
      console.log(`\n[running code]\n${command.trim()}\n`);
    } else if (block.type === "bash_code_execution_tool_result") {
      const result = block.content;
      if (result.type === "bash_code_execution_result") {
        if (result.stdout) console.log(`[stdout]\n${result.stdout.trim()}`);
        if (result.stderr) console.log(`[stderr]\n${result.stderr.trim()}`);
        console.log(`[return_code] ${result.return_code}\n`);
      }
    }
  }
}

// Demo 1 (upload streaming.csv, run a churn-driver analysis with a plot --
// exercising container_upload plus the bash + text-editor sub-tools bundled
// under code_execution) lives inline in main() below, since its container
// id feeds directly into demo 2.

// Demo 2: container reuse across a SEPARATE request. code_execution_20260120
// gives the container a persistent REPL, so `df` (built in demo 1's code)
// should still be usable here without re-reading the CSV from disk --
// unlike the pre-20260120 tool version, where every execution started
// from a clean interpreter and nothing survived between calls.
async function demoContainerReuse(containerId: string | undefined) {
  console.log("=== Container reuse: is `df` still alive in a new request? ===\n");

  if (!containerId) {
    console.log("(no container id from demo 1 -- skipping)\n");
    return;
  }

  const messages: Anthropic.MessageParam[] = [
    {
      role: "user",
      content:
        "Without re-reading streaming.csv from disk, use the `df` DataFrame you " +
        "already have in memory to print the mean MonthlyCost for churned vs. " +
        "non-churned users.",
    },
  ];

  const response = await runWithCodeExecution(messages, containerId);
  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

// Demo 3: the Files API's own CRUD surface, independent of code execution --
// list what's in the account, then clean up the source upload (leave any
// generated chart alone; it's already saved locally).
async function demoFilesApiCrud(uploadedFileId: string) {
  console.log("=== Files API: list + delete ===\n");

  const files = await client.beta.files.list({ betas: [...FILES_BETA] });
  for (const f of files.data) {
    console.log(`  ${f.id}  ${f.filename}  (${f.size_bytes} bytes)`);
  }

  await client.beta.files.delete(uploadedFileId, { betas: [...FILES_BETA] });
  console.log(`\nDeleted uploaded source file ${uploadedFileId}.\n`);
}

async function main() {
  const file = await uploadDataset();

  const messages: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: [
        {
          type: "text",
          text:
            "Load the attached streaming.csv into a pandas DataFrame called `df` and " +
            "run a churn-driver analysis: which columns correlate most with `Churned`? " +
            "Produce one chart summarizing the strongest driver and save it as a PNG. " +
            "Report the top 3 drivers in a short table.",
        },
        { type: "container_upload", file_id: file.id },
      ],
    },
  ];

  console.log("=== Churn driver analysis (upload + code execution) ===\n");
  const response = await runWithCodeExecution(messages);
  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}`);
  console.log(`container: ${response.container?.id}\n---\n`);

  const saved = await downloadOutputFiles(response);
  for (const p of saved) console.log(`Saved output: ${p}`);
  console.log();

  await demoContainerReuse(response.container?.id);
  await demoFilesApiCrud(file.id);
}

main();
