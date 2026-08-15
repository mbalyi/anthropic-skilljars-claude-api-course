// Agents and Workflows — Chaining workflows.
//
// The long-prompt problem: pile enough constraints into one request and
// Claude reliably violates at least one of them, no matter how clearly
// they're stated. The chaining fix isn't a better prompt -- it's a
// *second*, narrowly-scoped Claude call whose only job is fixing
// whatever the first call actually got wrong, rather than trying to get
// everything right in one shot. Unlike exercise 29's parallelization,
// this is inherently sequential: step 2 needs step 1's actual output as
// input, so there's nothing to run concurrently here.
//
// The course's own example checks constraint violations by eye (does
// this article still have emojis in it?). This version checks them with
// code instead -- the same "don't just trust the model's self-report,
// verify it" instinct this repo's other exercises already lean on -- so
// the chain only fires when a violation is *confirmed*, and the fix is
// *confirmed* too, not just re-read and assumed correct.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import path from "node:path";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

const TARGET_DOC = "tools.md";

const HYPE_WORDS = [
  "unlock",
  "supercharge",
  "seamless",
  "seamlessly",
  "game-changer",
  "game changer",
  "revolutionize",
  "elevate",
  "unleash",
  "effortlessly",
];

interface Violations {
  hypeWord: string | undefined;
  hasEmoji: boolean;
  missingExerciseNumber: boolean;
  wordCount: number;
  overWordLimit: boolean;
}

// Code-based checks, not a model asked to grade itself -- an emoji, a
// banned word, and a word count are all things a regex can answer with
// certainty, so there's no reason to spend a Claude call confirming them.
function checkViolations(text: string): Violations {
  const lower = text.toLowerCase();
  const hypeWord = HYPE_WORDS.find((word) => lower.includes(word));
  const hasEmoji = /\p{Extended_Pictographic}/u.test(text);
  const missingExerciseNumber = !/\b00\d\d\b/.test(text);
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  const overWordLimit = wordCount > 60;

  return { hypeWord, hasEmoji, missingExerciseNumber, wordCount, overWordLimit };
}

function describeViolations(v: Violations): string[] {
  const issues: string[] = [];
  if (v.hypeWord) issues.push(`uses a hype/marketing word ("${v.hypeWord}")`);
  if (v.hasEmoji) issues.push("contains an emoji");
  if (v.missingExerciseNumber) {
    issues.push('doesn\'t cite a specific exercise number (e.g. "0010")');
  }
  if (v.overWordLimit) issues.push(`is ${v.wordCount} words, over the 60-word limit`);
  return issues;
}

const CONSTRAINTS = `CONSTRAINTS (do not violate any of these):
- Do NOT use hype/marketing words like "unlock", "supercharge", "seamless", "game-changer", "revolutionize", "elevate", "unleash", "effortlessly"
- Do NOT use any emoji
- MUST cite at least one specific exercise number from the doc (e.g. "0010")
- MUST be 60 words or fewer`;

// Step 1: the "long prompt" -- one request, several constraints, asked
// to hold all of them at once while also writing something that reads
// well. This is exactly the kind of task the lesson predicts Claude
// will get partially wrong.
async function generateDraft(docContent: string): Promise<string> {
  const response = await client.messages.create({
    model,
    max_tokens: 300,
    messages: [
      {
        role: "user",
        content: `Write a short elevator-pitch paragraph selling this chapter doc to a developer skimming a README.\n\n${CONSTRAINTS}\n\n<doc>\n${docContent}\n</doc>`,
      },
    ],
  });
  return response.content.find((block) => block.type === "text")?.text ?? "";
}

// Step 2: the chain -- a second call whose entire job is fixing the
// *specific*, code-confirmed issues from step 1. Nothing else about the
// paragraph is in scope, which is the whole point: a focused fix instead
// of a full regeneration that risks introducing new violations.
async function reviseDraft(draft: string, issues: string[]): Promise<string> {
  const response = await client.messages.create({
    model,
    max_tokens: 300,
    messages: [
      {
        role: "user",
        content: `Revise the paragraph below. Fix ONLY these specific issues, and change nothing else about it:\n${issues.map((i) => `- ${i}`).join("\n")}\n\n<paragraph>\n${draft}\n</paragraph>\n\nReturn only the revised paragraph, no preamble or explanation.`,
      },
    ],
  });
  return response.content.find((block) => block.type === "text")?.text ?? "";
}

async function main() {
  const docPath = path.resolve(process.cwd(), "docs", TARGET_DOC);
  const docContent = readFileSync(docPath, "utf-8");

  console.log(`Step 1: generating an elevator pitch for ${TARGET_DOC}...\n`);
  const draft = await generateDraft(docContent);
  console.log(`Draft:\n${draft}\n`);

  const draftIssues = describeViolations(checkViolations(draft));

  if (draftIssues.length === 0) {
    console.log(
      "No constraint violations found (code-checked) -- the chain wasn't needed on this run.",
    );
    return;
  }

  console.log(`Violations found, confirmed by code, not by re-reading it: ${draftIssues.join("; ")}\n`);
  console.log("Step 2: chaining a targeted revision call to fix ONLY those issues...\n");

  const revised = await reviseDraft(draft, draftIssues);
  console.log(`Revised:\n${revised}\n`);

  const remainingIssues = describeViolations(checkViolations(revised));
  console.log(
    remainingIssues.length === 0
      ? "All flagged violations are gone -- re-confirmed by running the same code check again, not by trusting the model said it fixed them."
      : `Some issues remain after the revision pass: ${remainingIssues.join("; ")}`,
  );
}

main();
