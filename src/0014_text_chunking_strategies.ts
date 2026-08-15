// No Anthropic client needed here -- chunking is pure text processing that
// happens before anything ever reaches the API. It matters because
// chunking quality directly bounds RAG performance: a chunk that mixes
// unrelated content produces irrelevant retrievals no matter how good the
// embedding model or the query is. There's no universally best strategy;
// which one to use depends on how much structure the document format
// actually guarantees.

import fs from "node:fs";
import path from "node:path";

// The same report.md the course's later RAG-flow lessons use. It has a
// genuine, real (not contrived) version of the ambiguity problem this
// lesson warns about: the identifier INC-2023-Q4-011 appears in both
// Section 2 (Software Engineering, as a cost reference for a stability
// bug fix) and Section 10 (Cybersecurity, as the actual intrusion
// incident being reported on) -- same string, two unrelated meanings.
const REPORT = fs.readFileSync(
  path.join(process.cwd(), "assets", "report.md"),
  "utf-8",
);

interface CharacterChunk {
  text: string;
  start: number;
  end: number;
}

// Strategy 1: size-based chunking. Easiest to implement and works on any
// document regardless of structure, which is why it's the most common
// fallback in production -- but a chunk boundary lands wherever the
// character count runs out, with no regard for word or sentence
// boundaries, let alone topic boundaries. `overlap` trades some
// duplication for a bit of preserved context across the cut.
function chunkByCharacter(
  text: string,
  chunkSize: number,
  overlap = 0,
): CharacterChunk[] {
  if (chunkSize <= 0) {
    throw new Error("chunkSize must be a positive integer");
  }
  if (overlap < 0 || overlap >= chunkSize) {
    throw new Error("overlap must be >= 0 and less than chunkSize");
  }

  const chunks: CharacterChunk[] = [];
  const step = chunkSize - overlap;
  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push({ text: text.slice(start, end), start, end });
    if (end === text.length) break;
  }
  return chunks;
}

// Strategy 2 (middle ground): sentence-based chunking. Never cuts a word
// or sentence in half, so each chunk reads cleanly on its own -- but it
// still knows nothing about topic boundaries, so a chunk can still mix
// the tail of one topic with the head of the next if a section ends and
// another begins mid-group.
function splitIntoSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function chunkBySentence(text: string, sentencesPerChunk = 3): string[] {
  if (sentencesPerChunk <= 0) {
    throw new Error("sentencesPerChunk must be a positive integer");
  }
  const sentences = splitIntoSentences(text);
  const chunks: string[] = [];
  for (let i = 0; i < sentences.length; i += sentencesPerChunk) {
    chunks.push(sentences.slice(i, i + sentencesPerChunk).join(" "));
  }
  return chunks;
}

// Strategy 3: structure-based chunking. Splits on the document's own
// markdown headers, so every chunk is exactly one topical section --
// no mid-word, mid-sentence, or mid-topic cuts possible. Best results of
// the three, but it only works because this document format guarantees
// `##` headers exist; it silently degrades to "one giant chunk" on a
// document that doesn't have them.
function chunkBySection(markdown: string): string[] {
  return markdown
    .split(/\n(?=## )/)
    .map((section) => section.trim())
    .filter(Boolean);
}

// Detects whether a size-based chunk straddles one of the document's own
// section boundaries -- this is what "poor chunking leads to irrelevant
// context retrieval" looks like concretely: a chunk that mixes the end of
// one topic with the start of another (e.g. software engineering "bugs"
// bleeding into a facilities "bug infestation" report).
function findSectionBoundaries(markdown: string): number[] {
  const boundaries: number[] = [];
  const regex = /\n(?=## )/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown))) {
    boundaries.push(match.index + 1);
  }
  return boundaries;
}

// Which section headers (if any) mention a given identifier -- used to
// make the "same ID, different meaning depending on section" problem
// concrete instead of just asserting it happens.
function sectionsContaining(markdown: string, needle: string): string[] {
  return chunkBySection(markdown)
    .filter((section) => section.includes(needle))
    .map((section) => section.match(/^##?\s*(.+)$/m)?.[1] ?? "(untitled)");
}

function preview(text: string, maxLength = 160): string {
  const flattened = text.replace(/\s+/g, " ").trim();
  return flattened.length > maxLength
    ? `${flattened.slice(0, maxLength)}...`
    : flattened;
}

function startsOrEndsMidWord(text: string, fullText: string, start: number, end: number): boolean {
  const charBefore = fullText[start - 1];
  const charAt = fullText[start];
  const startsMidWord = /\w/.test(charBefore ?? "") && /\w/.test(charAt ?? "");
  const charAtEndMinus1 = fullText[end - 1];
  const charAfterEnd = fullText[end];
  const endsMidWord =
    /\w/.test(charAtEndMinus1 ?? "") && /\w/.test(charAfterEnd ?? "");
  return startsMidWord || endsMidWord;
}

function main() {
  console.log(`=== Source document: report.md (${REPORT.length} characters) ===\n`);

  console.log("=== Strategy 1: chunk by character (size=800, overlap=100) ===\n");
  const characterChunks = chunkByCharacter(REPORT, 800, 100);
  const sectionBoundaries = findSectionBoundaries(REPORT);

  for (const [i, chunk] of characterChunks.entries()) {
    const crossesBoundary = sectionBoundaries.some(
      (boundary) => boundary > chunk.start && boundary < chunk.end,
    );
    const midWord = startsOrEndsMidWord(chunk.text, REPORT, chunk.start, chunk.end);
    const flags = [
      crossesBoundary && "MIXES TWO SECTIONS",
      midWord && "cuts a word",
    ]
      .filter(Boolean)
      .join(", ");
    console.log(
      `[chunk ${i}] chars ${chunk.start}-${chunk.end}${flags ? `  (${flags})` : ""}`,
    );
    console.log(`  "${preview(chunk.text)}"`);
  }

  console.log("\n=== Strategy 2: chunk by sentence (5 sentences/chunk) ===\n");
  const sentenceChunks = chunkBySentence(REPORT, 5);
  for (const [i, chunk] of sentenceChunks.entries()) {
    console.log(`[chunk ${i}] "${preview(chunk)}"`);
  }

  console.log("\n=== Strategy 3: chunk by section (markdown ## headers) ===\n");
  const sectionChunks = chunkBySection(REPORT);
  for (const [i, chunk] of sectionChunks.entries()) {
    const title = chunk.match(/^##?\s*(.+)$/m)?.[1] ?? "(untitled)";
    console.log(`[chunk ${i}] ${title}  (${chunk.length} chars)`);
    console.log(`  "${preview(chunk)}"`);
  }

  console.log("\n=== Summary ===");
  console.log(`by character: ${characterChunks.length} chunks`);
  console.log(`by sentence:  ${sentenceChunks.length} chunks`);
  console.log(
    `by section:   ${sectionChunks.length} chunks -- one per section, no chunk mixes two topics`,
  );

  const ambiguousId = "INC-2023-Q4-011";
  const sections = sectionsContaining(REPORT, ambiguousId);
  console.log(
    `\nReal ambiguity in this document: "${ambiguousId}" appears in ${sections.length} ` +
      `unrelated sections -- ${sections.join(" | ")}. A keyword search for that ID alone ` +
      "can't tell these apart; only the surrounding section context (which structure-based " +
      "chunking keeps intact, and which character/sentence chunking can sever) disambiguates them.",
  );
}

main();
