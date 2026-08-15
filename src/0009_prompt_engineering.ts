import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
// Used for the evaluator's own internal calls (dataset generation,
// grading). Still supports assistant prefill (unlike the 4.6+ Sonnet/Opus
// tier), which both rely on for clean JSON output.
const evaluatorModel = "claude-haiku-4-5";

type PromptInputs = Record<string, string | number>;

interface GradeResult {
  strengths: string;
  weaknesses: string;
  reasoning: string;
  score: number;
}

interface EvalCaseResult {
  inputs: PromptInputs;
  output: string;
  score: number;
  reasoning: string;
}

interface EvalReport {
  results: EvalCaseResult[];
  averageScore: number;
}

// Tiny concurrency limiter -- no dependency needed for "run at most N of
// these promises at once". Each call to limit() queues its work and only
// starts once a slot frees up.
function createLimiter(maxConcurrent: number) {
  let active = 0;
  const queue: (() => void)[] = [];

  function next() {
    if (active >= maxConcurrent || queue.length === 0) return;
    active++;
    queue.shift()!();
  }

  return async function limit<T>(task: () => Promise<T>): Promise<T> {
    await new Promise<void>((resolve) => {
      queue.push(resolve);
      next();
    });
    try {
      return await task();
    } finally {
      active--;
      next();
    }
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// A reusable evaluation harness -- unlike the AWS-coding-assistant pipeline
// from the earlier exercises, this isn't tied to one task. You hand it a
// task description + the inputs your prompt needs, and it generates a
// dataset, runs your prompt function against each case, grades the
// results (optionally against extra criteria), and writes an HTML report.
class PromptEvaluator {
  private maxConcurrentTasks: number;

  constructor(options: { maxConcurrentTasks?: number } = {}) {
    this.maxConcurrentTasks = options.maxConcurrentTasks ?? 3;
  }

  async generateDataset(options: {
    taskDescription: string;
    promptInputsSpec: Record<string, string>;
    outputFile: string;
    numCases: number;
  }): Promise<PromptInputs[]> {
    const { taskDescription, promptInputsSpec, outputFile, numCases } = options;

    const fieldList = Object.entries(promptInputsSpec)
      .map(([key, description]) => `- "${key}": ${description}`)
      .join("\n");

    const prompt = `Generate ${numCases} diverse, realistic test cases for the following task:

${taskDescription}

Each test case is a JSON object with these fields:
${fieldList}

Return a JSON array of ${numCases} such objects, with plausible, varied values for each field.

Return ONLY the JSON array, with no other text.`;

    const response = await client.messages.create({
      model: evaluatorModel,
      max_tokens: 2000,
      messages: [
        { role: "user", content: prompt },
        { role: "assistant", content: "```json" },
      ],
      stop_sequences: ["```"],
    });

    const textBlock = response.content.find((block) => block.type === "text");
    const rawJson = textBlock?.text.trim() ?? "[]";
    const dataset = JSON.parse(rawJson) as PromptInputs[];

    const outputPath = path.join(process.cwd(), outputFile);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, JSON.stringify(dataset, null, 2));

    return dataset;
  }

  async runEvaluation(options: {
    runPromptFunction: (inputs: PromptInputs) => Promise<string>;
    datasetFile: string;
    extraCriteria?: string;
  }): Promise<EvalReport> {
    const { runPromptFunction, datasetFile, extraCriteria } = options;

    const raw = await readFile(path.join(process.cwd(), datasetFile), "utf-8");
    const dataset = JSON.parse(raw) as PromptInputs[];

    const limit = createLimiter(this.maxConcurrentTasks);

    const settled = await Promise.allSettled(
      dataset.map((inputs) =>
        limit(async () => {
          const output = await runPromptFunction(inputs);
          const grade = await this.gradeOutput(inputs, output, extraCriteria);
          return {
            inputs,
            output,
            score: grade.score,
            reasoning: grade.reasoning,
          };
        }),
      ),
    );

    const results: EvalCaseResult[] = [];
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        results.push(outcome.value);
      } else {
        console.error(`Skipping a test case -- ${String(outcome.reason)}\n`);
      }
    }

    const averageScore =
      results.reduce((sum, result) => sum + result.score, 0) / results.length;

    await this.writeHtmlReport(results, averageScore);

    return { results, averageScore };
  }

  // Model-based grader: asks for strengths/weaknesses/reasoning before the
  // score (a bare score prompt collapses toward a default middling
  // number), and folds in any task-specific extraCriteria the caller
  // supplied. Retries once if the JSON comes back invalid or missing a
  // usable score.
  private async gradeOutput(
    inputs: PromptInputs,
    output: string,
    extraCriteria?: string,
  ): Promise<GradeResult> {
    const prompt = `You are grading an AI-generated response against the inputs it was given.

<inputs>
${JSON.stringify(inputs, null, 2)}
</inputs>

<response>
${output}
</response>
${
  extraCriteria
    ? `\nAdditional criteria the response should satisfy:\n${extraCriteria}\n`
    : ""
}
Evaluate how well the response addresses the inputs above${extraCriteria ? " and the additional criteria" : ""}.

Return a JSON object with:
- "strengths": what the response does well
- "weaknesses": what the response does poorly
- "reasoning": your reasoning for the score you give
- "score": an integer from 1 (poor) to 10 (excellent)

If you quote text from the response inside these string values, make sure
it stays valid JSON (escape backslashes as \\\\ and quotes as \\").

Return ONLY the JSON object, with no other text.`;

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await client.messages.create({
        model: evaluatorModel,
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
            `Grader JSON is missing a valid "score" or "reasoning": ${rawJson}`,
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

  private async writeHtmlReport(
    results: EvalCaseResult[],
    averageScore: number,
  ): Promise<void> {
    const rows = results
      .map(
        (result) => `
    <tr>
      <td><pre>${escapeHtml(JSON.stringify(result.inputs, null, 2))}</pre></td>
      <td><pre>${escapeHtml(result.output)}</pre></td>
      <td>${result.score}/10</td>
      <td>${escapeHtml(result.reasoning)}</td>
    </tr>`,
      )
      .join("\n");

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Prompt Evaluation Report</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; color: #1a1a1a; }
    table { border-collapse: collapse; width: 100%; margin-top: 1rem; }
    th, td { border: 1px solid #ccc; padding: 0.6rem; vertical-align: top; text-align: left; }
    th { background: #f4f4f4; }
    pre { white-space: pre-wrap; margin: 0; font-size: 0.85rem; }
  </style>
</head>
<body>
  <h1>Prompt Evaluation Report</h1>
  <p>Average score: <strong>${averageScore.toFixed(2)}/10</strong> (${results.length} test cases)</p>
  <table>
    <thead>
      <tr><th>Inputs</th><th>Output</th><th>Score</th><th>Reasoning</th></tr>
    </thead>
    <tbody>${rows}
    </tbody>
  </table>
</body>
</html>`;

    const htmlPath = path.join(process.cwd(), "outputs", "prompt-engineering", "output.html");
    await mkdir(path.dirname(htmlPath), { recursive: true });
    await writeFile(htmlPath, html);
  }
}

function addUserMessage(messages: Anthropic.MessageParam[], text: string) {
  messages.push({ role: "user", content: text });
}

async function chat(messages: Anthropic.MessageParam[]): Promise<string> {
  // The v2 "Being Specific" prompt asks for a calorie calculation, a macro
  // table, and four meals with exact portions and timing -- meaningfully
  // more output than the v1 baseline. 1000 tokens was cutting responses
  // off mid-meal-plan, which the grader (correctly) penalized as
  // incompleteness rather than a specificity failure.
  const response = await client.messages.create({
    model: evaluatorModel,
    max_tokens: 2000,
    messages,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

// v4: "Providing Examples". v3's grader feedback consistently praised the
// structure but penalized arithmetic self-consistency -- Claude would
// state daily calorie/macro targets, then write a meal plan whose actual
// totals fell 10-25% short of them. Telling it to "check the totals match"
// (v2's Type B step) wasn't enough on its own, because nothing in the
// prompt showed what a correctly-summed plan actually looks like. A
// worked example fixes that: it demonstrates the exact behavior we want
// (per-meal macros that are shown adding up to the daily target, not just
// asserted) rather than just describing it, and the closing sentence
// explains *why* the example is ideal so Claude generalizes the right
// property instead of copying the specific foods. Placed after the
// guidelines per best practice, and in its own <example> tag so it isn't
// confused with this athlete's actual profile.
async function runPrompt(promptInputs: PromptInputs): Promise<string> {
  const prompt = `Create a one-day meal plan for the athlete described below.

<athlete_profile>
Height: ${promptInputs.height} cm
Weight: ${promptInputs.weight} kg
Goal: ${promptInputs.goal}
Dietary restrictions: ${promptInputs.restrictions}
</athlete_profile>

<guidelines>
- Calculate the athlete's estimated daily caloric needs using only the
  facts in <athlete_profile> above, and state the total. Do not assume an
  activity level that isn't stated -- if you must assume one, say so
  explicitly.
- Give a macronutrient breakdown (grams of protein, carbohydrates, and fat)
  that supports the stated goal.
- Structure the plan as breakfast, lunch, dinner, and one snack. For each,
  list the exact foods, their portions (grams or standard units), and a
  suggested time.
- Respect the dietary restrictions in every meal -- never include an
  excluded ingredient.
- Before finalizing, add up the calories and macros across all meals and
  check they roughly match the daily targets you calculated. Adjust
  portions if they don't.
</guidelines>

<example>
For an athlete who is 170cm, 65kg, with a goal of "general fitness" and no
dietary restrictions, an ideal response looks like this:

Daily caloric target: 2,200 kcal
Macronutrient targets: 140g protein / 260g carbs / 67g fat

Breakfast (7:00 AM) -- 550 kcal, 35g protein, 65g carb, 15g fat
- 3 whole eggs
- 60g rolled oats, cooked with water
- 150g mixed berries

Lunch (12:30 PM) -- 650 kcal, 40g protein, 75g carb, 20g fat
- 150g grilled chicken breast
- 200g cooked brown rice
- 100g steamed broccoli
- 1 tsp olive oil, drizzled

Snack (3:30 PM) -- 350 kcal, 20g protein, 40g carb, 12g fat
- 170g plain Greek yogurt
- 1 medium banana
- 15g mixed nuts

Dinner (7:00 PM) -- 650 kcal, 45g protein, 80g carb, 20g fat
- 150g baked salmon
- 200g roasted sweet potato
- 100g sauteed spinach

Daily totals check: 550+650+350+650 = 2,200 kcal | 35+40+20+45 = 140g
protein | 65+75+40+80 = 260g carbs | 15+20+12+20 = 67g fat -- matches the
targets stated above.

This response is ideal because every meal has an exact time, exact foods,
and exact portions, and the per-meal macros are shown explicitly summing
to the stated daily targets rather than just being asserted.
</example>`;

  const messages: Anthropic.MessageParam[] = [];
  addUserMessage(messages, prompt);
  return chat(messages);
}

async function main() {
  // Keep concurrency and dataset size low during development to iterate
  // fast and stay clear of rate limits; scale both up for a final run.
  const evaluator = new PromptEvaluator({ maxConcurrentTasks: 3 });

  console.log("Generating dataset...\n");
  await evaluator.generateDataset({
    taskDescription:
      "Write a compact, concise 1 day meal plan for a single athlete",
    promptInputsSpec: {
      height: "Athlete's height in cm",
      weight: "Athlete's weight in kg",
      goal: "Goal of the athlete",
      restrictions: "Dietary restrictions of the athlete",
    },
    outputFile: "outputs/prompt-engineering/dataset.json",
    numCases: 3,
  });

  console.log("Running evaluation...\n");
  const { results, averageScore } = await evaluator.runEvaluation({
    runPromptFunction: runPrompt,
    datasetFile: "outputs/prompt-engineering/dataset.json",
    extraCriteria: `The output should include:
- Daily caloric total
- Macronutrient breakdown
- Meals with exact foods, portions, and timing`,
  });

  for (const result of results) {
    console.log(`Inputs: ${JSON.stringify(result.inputs)}`);
    console.log(`Score: ${result.score}/10 -- ${result.reasoning}`);
    console.log("---\n");
  }

  console.log(`Average score: ${averageScore.toFixed(2)}/10`);
  console.log(
    `Detailed report saved to ${path.join(process.cwd(), "outputs", "prompt-engineering", "output.html")}`,
  );
}

main();
