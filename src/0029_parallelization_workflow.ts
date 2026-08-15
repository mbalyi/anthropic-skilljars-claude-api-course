// Agents and Workflows — Parallelization workflows.
//
// The course's own example fans an image out across several independent
// material-suitability checks (metal vs. polymer vs. ceramic vs.
// composite), run concurrently, then combines the verdicts into one
// recommendation. Same shape, applied to something this repo actually
// has: instead of grading a part against material criteria, this grades
// a chapter doc against several independent *quality* criteria at once
// -- each criterion doesn't depend on any other's answer, which is
// exactly what makes a task a parallelization candidate rather than a
// chain.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const TARGET_DOC = "code-execution.md";

interface Criterion {
  name: string;
  instruction: string;
}

// Four independent lenses on the same doc -- none of these needs to know
// what any other one concluded, which is the actual precondition for
// parallelizing rather than chaining them.
const CRITERIA: Criterion[] = [
  {
    name: "Verified output",
    instruction:
      "Does this chapter doc include real, verified command output (actual run results), or does it only describe what *should* happen without evidence it was actually run? Quote the strongest piece of evidence if present. Respond with PASS or NEEDS WORK, then one sentence of reasoning.",
  },
  {
    name: "Explains WHY, not just WHAT",
    instruction:
      "Does this chapter doc explain the reasoning behind design decisions (why a technique was chosen, why something changed) rather than only describing mechanics? Respond with PASS or NEEDS WORK, then one sentence of reasoning.",
  },
  {
    name: "Flags version-specific gotchas",
    instruction:
      "Does this chapter doc call out places where the current API diverges from older docs, a previous model generation, or course material? Respond with PASS or NEEDS WORK, then one sentence of reasoning.",
  },
  {
    name: "Actionable for a new contributor",
    instruction:
      "Could someone unfamiliar with this exercise actually run it themselves from what's written here (a clear command, a clear entry point)? Respond with PASS or NEEDS WORK, then one sentence of reasoning.",
  },
];

interface CriterionResult {
  name: string;
  verdict: string;
  startedAt: number;
  finishedAt: number;
}

async function evaluateCriterion(
  docContent: string,
  criterion: Criterion,
): Promise<CriterionResult> {
  const startedAt = Date.now();
  const response = await client.messages.create({
    model,
    max_tokens: 200,
    messages: [
      {
        role: "user",
        content: `${criterion.instruction}\n\n<doc>\n${docContent}\n</doc>`,
      },
    ],
  });
  const finishedAt = Date.now();
  const textBlock = response.content.find((block) => block.type === "text");
  return {
    name: criterion.name,
    verdict: textBlock?.text ?? "",
    startedAt,
    finishedAt,
  };
}

// The aggregator step -- takes N independent verdicts nobody else saw
// while being produced, and synthesizes one final call, the same
// fan-in half of the pattern as the parallel fan-out above.
async function aggregate(
  docId: string,
  results: CriterionResult[],
): Promise<string> {
  const summary = results
    .map((r) => `### ${r.name}\n${r.verdict}`)
    .join("\n\n");

  const response = await client.messages.create({
    model,
    max_tokens: 400,
    messages: [
      {
        role: "user",
        content: `You've received ${results.length} independent reviews of the chapter doc "${docId}", each against a separate criterion. Synthesize them into one final recommendation: ready to publish, or needs revision -- and if revision, the top 1-3 concrete action items.\n\n${summary}`,
      },
    ],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock?.text ?? "";
}

async function main() {
  const docPath = path.resolve(process.cwd(), "docs", TARGET_DOC);
  const docContent = readFileSync(docPath, "utf-8");

  console.log(
    `Reviewing ${TARGET_DOC} against ${CRITERIA.length} criteria in parallel...\n`,
  );

  const overallStart = Date.now();
  // Promise.all -- all four requests fire concurrently. Sequential
  // awaits here (evaluate, then evaluate, then evaluate...) would still
  // produce correct results, just slower -- proving the concurrency
  // actually happened, not just assuming it, is the point of the timing
  // check below.
  const results = await Promise.all(
    CRITERIA.map((criterion) => evaluateCriterion(docContent, criterion)),
  );
  const overallElapsed = Date.now() - overallStart;

  for (const result of results) {
    console.log(
      `[${result.name}] (${result.finishedAt - result.startedAt}ms)\n${result.verdict}\n`,
    );
  }

  const summedIndividualDurations = results.reduce(
    (sum, r) => sum + (r.finishedAt - r.startedAt),
    0,
  );
  console.log(`Wall-clock time for all ${CRITERIA.length} calls: ${overallElapsed}ms`);
  console.log(`Sum of each call's own duration: ${summedIndividualDurations}ms`);
  console.log(
    summedIndividualDurations > overallElapsed
      ? "-> wall-clock is less than the sum, so the calls genuinely overlapped.\n"
      : "-> wall-clock isn't less than the sum -- something serialized these calls.\n",
  );

  console.log("--- Aggregating into a final recommendation ---\n");
  const finalRecommendation = await aggregate(TARGET_DOC, results);
  console.log(finalRecommendation);
}

main();
