import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
// Dataset generation is cheap, high-volume work that doesn't need
// Opus/Sonnet-level reasoning, so a fast model like Haiku is the better
// fit -- and it still supports assistant prefill (unlike the 4.6+
// Sonnet/Opus tier).
const model = "claude-haiku-4-5";

interface TestCase {
  task: string;
  format: "python" | "json" | "regex";
}

interface TestResult {
  output: string;
  testCase: TestCase;
  score: number;
  modelScore: number;
  syntaxScore: number;
  reasoning: string;
}

interface GradeResult {
  strengths: string;
  weaknesses: string;
  reasoning: string;
  score: number;
}

// Prompts Claude to invent test cases for an AWS coding-assistant prompt
// (one we'll build and evaluate in a later exercise). Reuses the prefill +
// stop sequence trick from the Structured Data exercise to get a clean,
// directly parseable JSON array back.
async function generateDataset(count: number): Promise<TestCase[]> {
  const prompt = `Generate ${count} diverse test cases for an AWS coding
assistant. Each test case should describe a request that ought to be
answered with exactly one of: a Python function, a JSON configuration
snippet (e.g. an IAM policy or CloudFormation resource), or a regular
expression (e.g. for validating an ARN or bucket name).

Return a JSON array where each object has:
- "task": a natural-language description of the request
- "format": one of "python", "json", or "regex"

Return ONLY the JSON array, with no other text.`;

  const response = await client.messages.create({
    model,
    max_tokens: 2000,
    messages: [
      { role: "user", content: prompt },
      { role: "assistant", content: "```json" },
    ],
    stop_sequences: ["```"],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  const rawJson = textBlock?.text.trim() ?? "[]";

  return JSON.parse(rawJson) as TestCase[];
}

// v2 prompt: the v1 grader run consistently flagged two problems -- Claude
// wrapping the answer in a markdown tutorial instead of the requested
// format, and responses getting cut off mid-answer. Being clear and direct
// about the expected format, plus reusing the prefill + stop sequence
// trick (keyed on testCase.format) to force Claude straight into the code
// fence, fixes the format violations. Raising max_tokens gives the now
// much-shorter answers plenty of headroom, fixing the truncation.
async function runPrompt(testCase: TestCase): Promise<string> {
  const prompt = `Solve the following task. Respond with ONLY the ${testCase.format} \
solution and nothing else -- no explanation, no alternative approaches, no \
markdown headers, no commentary before or after the code.

Task: ${testCase.task}`;

  const response = await client.messages.create({
    model,
    max_tokens: 1500,
    messages: [
      { role: "user", content: prompt },
      { role: "assistant", content: `\`\`\`${testCase.format}` },
    ],
    stop_sequences: ["```"],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text.trim() ?? "";
}

// Model-based grader: a second Claude call scores the first call's output.
// Asking only for a bare score tends to collapse toward a default middling
// number -- forcing the model to write out strengths/weaknesses/reasoning
// first makes it actually engage with the response before committing to a
// score. Same prefill + stop sequence trick as everywhere else for clean
// JSON back.
async function gradeOutput(
  testCase: TestCase,
  output: string,
): Promise<GradeResult> {
  const prompt = `You are grading an AI coding assistant's response to a task.

<task>
${testCase.task}
</task>

<expected_format>
${testCase.format}
</expected_format>

<response>
${output}
</response>

Evaluate the response. Consider whether it correctly solves the task,
whether it is provided in the expected format (${testCase.format}), and
whether it includes unnecessary commentary, headers, or filler.

Return a JSON object with:
- "strengths": what the response does well
- "weaknesses": what the response does poorly
- "reasoning": your reasoning for the score you give
- "score": an integer from 1 (poor) to 10 (excellent)

If you quote code, regex, or other snippets inside these string values,
make sure they are valid JSON strings (e.g. escape backslashes as \\\\
and quotes as \\").

Return ONLY the JSON object, with no other text.`;

  // Graders occasionally emit near-JSON with an unescaped backslash (e.g.
  // quoting a raw regex snippet in "weaknesses"), or valid-but-incomplete
  // JSON missing the "score" key entirely -- either failure mode silently
  // corrupts the average (a missing score becomes NaN), so both are
  // treated as failures worth retrying rather than just the parse error.
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.create({
      model,
      max_tokens: 1000,
      messages: [
        { role: "user", content: prompt },
        { role: "assistant", content: "```json" },
      ],
      stop_sequences: ["```"],
    });

    const textBlock = response.content.find((block) => block.type === "text");
    const rawJson = textBlock?.text.trim() ?? "{}";

    try {
      const parsed = JSON.parse(rawJson) as Partial<GradeResult>;
      if (
        typeof parsed.score !== "number" ||
        Number.isNaN(parsed.score) ||
        typeof parsed.reasoning !== "string"
      ) {
        throw new Error(
          `Grader JSON is missing a valid "score" or "reasoning" field: ${rawJson}`,
        );
      }
      return parsed as GradeResult;
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(
    `Grader returned invalid JSON after retrying: ${String(lastError)}`,
  );
}

// Code-based graders: no LLM call, just a cheap, deterministic pass/fail
// check on whether the output actually parses as the format it claims to
// be. Unlike the model grader, these can't judge correctness or quality --
// only syntactic validity -- but they're fast, free, and 100% consistent.
function validateJson(code: string): number {
  try {
    JSON.parse(code);
    return 10;
  } catch {
    return 0;
  }
}

function validateRegex(code: string): number {
  try {
    new RegExp(code);
    return 10;
  } catch {
    return 0;
  }
}

// Node has no built-in Python parser, so shell out to the system's Python
// interpreter and attempt an AST parse -- the same check the course does
// with ast.parse(), just invoked from TypeScript via a subprocess.
function validatePython(code: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn("python3", [
      "-c",
      "import ast, sys; ast.parse(sys.stdin.read())",
    ]);
    proc.on("error", () => resolve(0)); // e.g. python3 not on PATH
    proc.on("close", (exitCode) => resolve(exitCode === 0 ? 10 : 0));
    proc.stdin.write(code);
    proc.stdin.end();
  });
}

async function validateSyntax(
  testCase: TestCase,
  output: string,
): Promise<number> {
  switch (testCase.format) {
    case "json":
      return validateJson(output);
    case "regex":
      return validateRegex(output);
    case "python":
      return validatePython(output);
  }
}

// Final score blends the model grader's semantic judgment (does this
// actually solve the task well?) with the code-based grader's syntax check
// (does it even parse?). A syntactically broken answer gets capped low
// regardless of how favorably the model reads it, and vice versa.
async function runTestCase(testCase: TestCase): Promise<TestResult> {
  const output = await runPrompt(testCase);
  const [grade, syntaxScore] = await Promise.all([
    gradeOutput(testCase, output),
    validateSyntax(testCase, output),
  ]);
  const score = (grade.score + syntaxScore) / 2;

  return {
    output,
    testCase,
    score,
    modelScore: grade.score,
    syntaxScore,
    reasoning: grade.reasoning,
  };
}

async function runEval(dataset: TestCase[]): Promise<TestResult[]> {
  const results: TestResult[] = [];
  for (const testCase of dataset) {
    try {
      results.push(await runTestCase(testCase));
    } catch (error) {
      console.error(`Skipping "${testCase.task}" -- ${String(error)}\n`);
    }
  }
  return results;
}

async function main() {
  const dataset = await generateDataset(5);

  console.log(`Generated ${dataset.length} test cases:\n`);
  for (const testCase of dataset) {
    console.log(`[${testCase.format}] ${testCase.task}`);
  }

  const datasetPath = path.join(process.cwd(), "outputs", "prompt-evals", "dataset.json");
  await mkdir(path.dirname(datasetPath), { recursive: true });
  await writeFile(datasetPath, JSON.stringify(dataset, null, 2));
  console.log(`\nSaved to ${datasetPath}`);

  console.log(`\nRunning eval on ${dataset.length} test cases...\n`);
  const start = Date.now();
  const results = await runEval(dataset);
  const elapsedSeconds = ((Date.now() - start) / 1000).toFixed(1);

  for (const result of results) {
    console.log(`[${result.testCase.format}] ${result.testCase.task}`);
    console.log(
      `Score: ${result.score.toFixed(1)}/10 ` +
        `(model: ${result.modelScore}/10, syntax: ${result.syntaxScore}/10) -- ${result.reasoning}`,
    );
    console.log("---\n");
  }

  const averageScore =
    results.reduce((sum, result) => sum + result.score, 0) / results.length;
  const passRate =
    results.filter((result) => result.score >= 7).length / results.length;

  console.log(`Ran ${results.length} test cases in ${elapsedSeconds}s`);
  console.log(`Average score: ${averageScore.toFixed(2)}/10`);
  console.log(`Pass rate (score >= 7): ${(passRate * 100).toFixed(0)}%\n`);

  console.log("By format:");
  for (const format of ["python", "json", "regex"] as const) {
    const forFormat = results.filter(
      (result) => result.testCase.format === format,
    );
    if (forFormat.length === 0) continue;
    const formatAverage =
      forFormat.reduce((sum, result) => sum + result.score, 0) /
      forFormat.length;
    console.log(
      `  ${format}: ${formatAverage.toFixed(2)}/10 (${forFormat.length} case${forFormat.length === 1 ? "" : "s"})`,
    );
  }

  const resultsPath = path.join(process.cwd(), "outputs", "prompt-evals", "eval-results.json");
  await mkdir(path.dirname(resultsPath), { recursive: true });
  await writeFile(resultsPath, JSON.stringify(results, null, 2));
  console.log(`Saved eval results to ${resultsPath}`);
}

main();
