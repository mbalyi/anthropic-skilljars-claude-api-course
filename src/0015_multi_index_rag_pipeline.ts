import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

// A Multi-Index RAG Pipeline combines two independent search paradigms --
// semantic (vector/embedding) search and lexical (BM25/keyword) search --
// and merges their rankings with Reciprocal Rank Fusion. Semantic search
// alone can miss an exact identifier or rare term because "meaning" isn't
// the same as "contains this string"; BM25 alone can miss a paraphrased
// or conceptually-related match. Combining them covers each other's blind
// spots.
//
// NOTE: the vector half needs a Voyage AI API key (VOYAGE_API_KEY in
// .env) to generate real embeddings, which this environment doesn't have.
// Everything is still fully implemented -- generateEmbeddings really
// calls Voyage's API -- but the retriever detects a missing/failing key
// and degrades gracefully to BM25-only search instead of crashing, so
// this file runs and demonstrates the whole pipeline either way. The RRF
// merge logic itself is verified independently below using the lesson's
// own worked example, with no embeddings involved at all.

// --- Vector index (semantic search) ---

interface Ranked<TMetadata> {
  metadata: TMetadata;
  score: number;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`vector length mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Standardized API (addVector/search) so this and BM25Index below are
// interchangeable from the Retriever's point of view -- the point of the
// "modular design" the lesson describes.
class VectorIndex<TMetadata> {
  private entries: { embedding: number[]; metadata: TMetadata }[] = [];

  addVector(embedding: number[], metadata: TMetadata): void {
    this.entries.push({ embedding, metadata });
  }

  search(queryEmbedding: number[], k: number): Ranked<TMetadata>[] {
    return this.entries
      .map((entry) => ({
        metadata: entry.metadata,
        score: cosineSimilarity(queryEmbedding, entry.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

// --- BM25 index (lexical search) ---

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

class BM25Index<TMetadata> {
  private entries: { tokens: string[]; metadata: TMetadata }[] = [];
  private readonly k1 = 1.5;
  private readonly b = 0.75;

  addDocument(text: string, metadata: TMetadata): void {
    this.entries.push({ tokens: tokenize(text), metadata });
  }

  search(query: string, k: number): Ranked<TMetadata>[] {
    const n = this.entries.length;
    if (n === 0) return [];

    const queryTerms = [...new Set(tokenize(query))];
    const avgDocLength =
      this.entries.reduce((sum, entry) => sum + entry.tokens.length, 0) / n;

    // Document frequency per query term: how many documents contain it
    // at least once -- rare terms get weighted higher via idf below.
    const documentFrequency = new Map<string, number>();
    for (const term of queryTerms) {
      let count = 0;
      for (const entry of this.entries) {
        if (entry.tokens.includes(term)) count++;
      }
      documentFrequency.set(term, count);
    }

    const scored = this.entries.map((entry) => {
      const termFrequency = new Map<string, number>();
      for (const token of entry.tokens) {
        termFrequency.set(token, (termFrequency.get(token) ?? 0) + 1);
      }

      let score = 0;
      for (const term of queryTerms) {
        const freq = termFrequency.get(term) ?? 0;
        if (freq === 0) continue;

        const df = documentFrequency.get(term) ?? 0;
        // +1 keeps idf positive even for terms in every document, rather
        // than the classic BM25 idf which can go negative there.
        const idf = Math.log((n - df + 0.5) / (df + 0.5) + 1);
        const numerator = freq * (this.k1 + 1);
        const denominator =
          freq +
          this.k1 * (1 - this.b + (this.b * entry.tokens.length) / avgDocLength);
        score += idf * (numerator / denominator);
      }

      return { metadata: entry.metadata, score };
    });

    // A score of 0 means none of the query terms appeared at all -- not a
    // weak match, a non-match. Drop those rather than padding the top-k
    // with documents that have nothing to do with the query.
    return scored
      .filter((result) => result.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

// --- Voyage AI embeddings (semantic search's data source) ---

const VOYAGE_API_KEY = process.env.VOYAGE_API_KEY;
const VOYAGE_MODEL = "voyage-3.5";

async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (!VOYAGE_API_KEY) {
    throw new Error(
      "VOYAGE_API_KEY is not set -- add it to .env to enable real vector search.",
    );
  }

  const response = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${VOYAGE_API_KEY}`,
    },
    body: JSON.stringify({ input: texts, model: VOYAGE_MODEL }),
  });

  if (!response.ok) {
    throw new Error(
      `Voyage embeddings request failed (${response.status}): ${await response.text()}`,
    );
  }

  const body = (await response.json()) as {
    data: { embedding: number[]; index: number }[];
  };

  return body.data
    .sort((a, b) => a.index - b.index)
    .map((item) => item.embedding);
}

async function generateEmbedding(text: string): Promise<number[]> {
  const [embedding] = await generateEmbeddings([text]);
  return embedding;
}

// --- Reciprocal Rank Fusion ---

// Merges any number of independently-ranked result lists into one. Each
// document gets 1/(rank+1) added to its score per list it appears in
// (rank is 0-indexed -- 1st place contributes 1/1, 2nd place 1/2, ...),
// summed across lists, then sorted descending. A document ranked
// decently by *every* method outranks one that's #1 in only one of them.
function reciprocalRankFusion<TMetadata extends { id: string }>(
  resultSets: Ranked<TMetadata>[][],
): Ranked<TMetadata>[] {
  const rrfScores = new Map<string, number>();
  const metadataById = new Map<string, TMetadata>();

  for (const results of resultSets) {
    results.forEach((result, rank) => {
      metadataById.set(result.metadata.id, result.metadata);
      const contribution = 1 / (rank + 1);
      rrfScores.set(
        result.metadata.id,
        (rrfScores.get(result.metadata.id) ?? 0) + contribution,
      );
    });
  }

  return [...rrfScores.entries()]
    .map(([id, score]) => ({ metadata: metadataById.get(id)!, score }))
    .sort((a, b) => b.score - a.score);
}

// Reproduces the lesson's own worked example exactly, with synthetic
// ranked lists -- no embeddings or documents needed. Confirms the RRF
// implementation is correct independent of whether Voyage is reachable.
function verifyReciprocalRankFusionExample() {
  interface Doc {
    id: string;
  }

  const vectorResults: Ranked<Doc>[] = [
    { metadata: { id: "doc2" }, score: 0.91 },
    { metadata: { id: "doc7" }, score: 0.84 },
    { metadata: { id: "doc6" }, score: 0.77 },
  ];
  const bm25Results: Ranked<Doc>[] = [
    { metadata: { id: "doc6" }, score: 5.1 },
    { metadata: { id: "doc2" }, score: 4.2 },
    { metadata: { id: "doc7" }, score: 3.0 },
  ];

  const merged = reciprocalRankFusion([vectorResults, bm25Results]);
  const order = merged.map((result) => result.metadata.id);
  const expected = ["doc2", "doc6", "doc7"];

  console.log("=== Verifying Reciprocal Rank Fusion against the lesson's example ===\n");
  console.log(`Vector search order: ${vectorResults.map((r) => r.metadata.id).join(", ")}`);
  console.log(`BM25 search order:   ${bm25Results.map((r) => r.metadata.id).join(", ")}`);
  console.log(
    `RRF merged order:    ${order.join(", ")} (scores: ${merged
      .map((r) => r.score.toFixed(3))
      .join(", ")})`,
  );
  console.log(
    order.join(",") === expected.join(",")
      ? `Matches the expected [${expected.join(", ")}] exactly.\n`
      : `MISMATCH -- expected [${expected.join(", ")}]\n`,
  );
}

// --- Retriever: wraps both indexes behind one search() ---

interface DocumentMetadata {
  id: string;
  title: string;
  content: string;
}

class Retriever {
  private vectorIndex = new VectorIndex<DocumentMetadata>();
  private bm25Index = new BM25Index<DocumentMetadata>();
  private embeddingsAvailable = Boolean(VOYAGE_API_KEY);

  async addDocument(metadata: DocumentMetadata): Promise<void> {
    // BM25 is always indexed -- it's local and free. Vector indexing is
    // best-effort: if Voyage is unreachable or the key is missing/bad,
    // disable it for the rest of the run rather than fail per-document.
    this.bm25Index.addDocument(metadata.content, metadata);

    if (!this.embeddingsAvailable) return;

    try {
      const embedding = await generateEmbedding(metadata.content);
      this.vectorIndex.addVector(embedding, metadata);
    } catch (error) {
      console.warn(
        `  (disabling vector search: ${
          error instanceof Error ? error.message : error
        })`,
      );
      this.embeddingsAvailable = false;
    }
  }

  async search(query: string, k: number): Promise<Ranked<DocumentMetadata>[]> {
    // Over-fetch from each index (k * 2) before fusing, so a document
    // that ranks just outside the top-k in one method but well inside it
    // in the other still has a chance to make the final cut.
    const bm25Results = this.bm25Index.search(query, k * 2);

    if (!this.embeddingsAvailable) {
      return bm25Results.slice(0, k);
    }

    const queryEmbedding = await generateEmbedding(query);
    const vectorResults = this.vectorIndex.search(queryEmbedding, k * 2);
    return reciprocalRankFusion([vectorResults, bm25Results]).slice(0, k);
  }
}

// --- Demo: index report.md, run some queries ---

function chunkBySection(markdown: string): string[] {
  return markdown
    .split(/\n(?=## )/)
    .map((section) => section.trim())
    .filter(Boolean);
}

async function main() {
  verifyReciprocalRankFusionExample();

  console.log("=== Building the multi-index retriever from report.md ===\n");
  const report = fs.readFileSync(path.join(process.cwd(), "assets", "report.md"), "utf-8");
  const sections = chunkBySection(report);

  const retriever = new Retriever();
  for (const [i, section] of sections.entries()) {
    const title = section.match(/^##?\s*(.+)$/m)?.[1] ?? `Section ${i}`;
    await retriever.addDocument({ id: `doc${i}`, title, content: section });
  }

  console.log(
    `Indexed ${sections.length} sections -- BM25${
      VOYAGE_API_KEY ? " + vector (Voyage)" : " only (no VOYAGE_API_KEY set)"
    }.\n`,
  );

  const queries = [
    "INC-2023-Q4-011",
    "cybersecurity intrusion incident response",
    "clinical trial biomarker results",
  ];

  for (const query of queries) {
    console.log(`Query: "${query}"`);
    const results = await retriever.search(query, 3);
    if (results.length === 0) {
      console.log("  (no matches)");
    }
    for (const [rank, result] of results.entries()) {
      console.log(
        `  ${rank + 1}. ${result.metadata.title}  (score: ${result.score.toFixed(3)})`,
      );
    }
    console.log();
  }
}

main();
