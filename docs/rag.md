# RAG: Text Chunking Strategies & a Multi-Index Pipeline

Exercises: [`0014_text_chunking_strategies.ts`](../src/0014_text_chunking_strategies.ts) ·
[`0015_multi_index_rag_pipeline.ts`](../src/0015_multi_index_rag_pipeline.ts)
Run: `npm run text-chunking` · `npm run multi-index-rag`
Resource: [`assets/report.md`](../assets/report.md) — a real 18KB "Annual
Interdisciplinary Research Review" document used by both exercises

## The core idea

Retrieval-Augmented Generation only works as well as what gets retrieved.
Two separate, compounding problems: **how you split a document into chunks**
(bad chunking mixes unrelated content into one retrieval unit, no matter how
good the embedding model or search algorithm is), and **how you rank
chunks against a query** (lexical vs. semantic search each miss things the
other catches).

## 0014 — Text chunking strategies

No Anthropic client at all — chunking is pure text processing that happens
*before* anything reaches the API. Three strategies, in increasing order of
structure-awareness:

- **`chunkByCharacter(text, chunkSize, overlap)`** — simplest, works on any
  document, but a boundary lands wherever the character count runs out with
  no regard for word, sentence, or topic boundaries. `overlap` trades some
  duplication for preserved context across a cut.
- **`chunkBySentence(text, sentencesPerChunk)`** — never cuts a word or
  sentence in half (`splitIntoSentences` does the real work), but still
  knows nothing about topic boundaries — a chunk can mix the tail of one
  section with the head of the next.
- **`chunkBySection(markdown)`** — splits on the document's own `##`
  headers, so every chunk is exactly one topical section with no mid-word,
  mid-sentence, or mid-topic cuts possible. The best results of the three,
  but it only works because this document format *guarantees* headers
  exist — it silently degrades to "one giant chunk" on a document without
  them.

`findSectionBoundaries` and `startsOrEndsMidWord` make the size-based
strategy's failure mode *visible*: every character-chunk is flagged if it
crosses a real section boundary or cuts a word. The exercise uses
[`assets/report.md`](../assets/report.md) specifically because it contains
a genuine (not contrived) instance of the ambiguity problem this lesson
warns about — the identifier `INC-2023-Q4-011` appears in two *unrelated*
sections (a Software Engineering cost reference, and the actual
Cybersecurity incident report), demonstrated via `sectionsContaining()`.

## 0015 — A multi-index RAG pipeline

Combines two independent search paradigms and merges their rankings:

- **`BM25Index`** — full BM25 lexical/keyword search (`k1 = 1.5, b = 0.75`,
  proper IDF weighting via `documentFrequency`). Catches exact identifiers
  and rare terms that "meaning" alone won't surface.
- **`VectorIndex`** — semantic search via cosine similarity over Voyage AI
  embeddings (`voyage-3.5`, real REST calls through `generateEmbeddings`).
  Catches paraphrases and conceptually-related matches that lexical search
  misses.
- **`reciprocalRankFusion(resultSets)`** — merges any number of ranked
  lists: each document gets `1/(rank+1)` per list it appears in (0-indexed
  rank), summed across lists, sorted descending. A document ranked
  decently by *every* method outranks one that's #1 in only one of them.
  `verifyReciprocalRankFusionExample()` reproduces the course's own worked
  example against synthetic data as a self-test, independent of whether
  embeddings are even available.
- **`Retriever`** — wraps both indexes behind one `search()`. Always
  indexes BM25 (local, free); vector indexing is best-effort — if
  `VOYAGE_API_KEY` is unset or a Voyage call fails, it disables vector
  search for the rest of the run and degrades gracefully to BM25-only
  rather than crashing. This repo doesn't have a Voyage key configured, so
  the exercise runs and is fully verified in BM25-only mode; the RRF logic
  itself is verified independently of network access via the synthetic
  test above.

A real bug caught during development is fixed in `BM25Index.search()`: it
originally padded results up to `k` even when fewer than `k` documents had
any actual term match — a score of `0` means "no query terms appeared at
all," not "a weak match," so those are filtered out before sorting/slicing
rather than returned as false hits.

## Why it matters

Naive RAG (split every N characters, embed, cosine-similarity top-k) is a
common first implementation and a common source of quiet quality problems.
These two exercises show, concretely, why structure-aware chunking and
hybrid (lexical + semantic) retrieval both matter, using a document with a
real ambiguity case rather than a synthetic one.

## Current-API notes

Embeddings go through Voyage AI's REST API directly
(`https://api.voyageai.com/v1/embeddings`), not the Anthropic Messages API —
Claude doesn't generate embeddings itself. Set `VOYAGE_API_KEY` in `.env` to
exercise the vector-search half of the pipeline live; without it, the
BM25-only degradation path is what actually runs.

← [Back to README](../README.md)
