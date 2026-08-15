# Multimodal Input: Images, PDFs, and Citations

Exercises: [`0017_image_support.ts`](../src/0017_image_support.ts) ·
[`0018_pdf_support.ts`](../src/0018_pdf_support.ts)
Run: `npm run image-support` · `npm run pdf-support`
Resources: [`assets/images/`](../assets/images) (7 aerial property photos) ·
[`assets/pdfs/earth.pdf`](../assets/pdfs/earth.pdf) ·
[`assets/report.md`](../assets/report.md)

## The core idea

Claude accepts images and documents as content blocks alongside text in the
same message — either base64-encoded bytes or a fetchable URL for images,
and base64/URL/uploaded-file for documents. A local file has to go the
base64 route: read it, encode it, wrap it in the right block shape.

## 0017 — Image support (vision)

`encodeImage()` reads a local PNG and returns `{ fileName, mediaType, data
}`; `imageBlock()` wraps that into an `Anthropic.ImageBlockParam`. Two
demos, both using a set of real aerial/satellite property photos where tree
canopy often obscures most of the roof:

- **Single-image triage** — asks Claude to estimate what fraction of a
  roof is visible vs. obscured, and whether that's enough for a remote
  assessment or needs an in-person inspection — a realistic vision use case
  (roof-condition triage before dispatching an inspector), not a toy
  "what's in this picture" prompt.
- **Multi-image batch triage** — sends all 7 photos in *one* message, each
  preceded by a numbered text label (`"Image 1: prop1.png"`, ...). Claude
  tracks images by their position in the content array and returns one
  structured comparison across all of them — demonstrating that a single
  request can replace N separate round-trips when the images share context.

Claude correctly and consistently flagged the heavily tree-covered photos
as needing in-person inspection across repeated runs, which is the kind of
grounded, verifiable output worth checking for rather than assuming vision
"just works."

## 0018 — PDF support + citations

PDF support is a step up from image support: Claude reads a PDF as **both**
its extracted text **and** a rendered image of each page, in the same
request — which is what makes it able to answer questions about a chart,
diagram, or table layout that plain text extraction alone would flatten or
lose.

- **`documentBlock(base64)`** — wraps a base64-encoded PDF with
  `citations: { enabled: true }`, so Claude attaches a source location
  (page range) to claims it draws from the document.
- **Text Q&A demo** — asks what the document (a Wikipedia-style article
  about Earth) is about; the response comes back with page-level citations
  (`[cited p.1: "..."]`) traceable to the actual source text.
- **Visual understanding demo** — asks whether the document contains
  diagrams or photos, as opposed to plain paragraph text. This only works
  because Claude also sees each page *rendered as an image* — it correctly
  identified the "Blue Marble" photo, the infobox data tables, and a 2012
  protoplanetary-disk illustration, none of which plain text extraction
  would have surfaced.

The file was then extended (same file, in-place — a later "adjust it with
the Citations exercise" pass) to cover citations on **every** document
source type, since each has a different location shape in the response:

| Source type | Citation location field | Example |
|---|---|---|
| `document` (PDF, base64) | `page_location` | `start_page_number` / `end_page_number` |
| `document` (`type: "text"`, plain text) | `char_location` | `start_char_index` / `end_char_index` |
| `document` (`type: "content"`, pre-chunked blocks) | `content_block_location` | `start_block_index` / `end_block_index` |

`textDocumentBlock()` demonstrates the plain-text case against
[`assets/report.md`](../assets/report.md) — citations come back as exact
character spans, pinpointing the precise sentence a claim was drawn from
(e.g. isolating one paragraph of a multi-paragraph cybersecurity incident
report). `customContentDocumentBlock()` demonstrates the pre-chunked case,
reusing the section-chunking approach from [RAG](rag.md) — citations then
reference whole retrieval units (a block index) instead of arbitrary
character ranges, which is the natural fit when the caller already has
meaningful chunk boundaries.

## Why it matters

Vision and document understanding turn Claude into something that can
verify its own output against source material (a chart, a scanned page, a
photo) rather than only reasoning over text you've already transcribed for
it — and citations make model claims about long documents *checkable*
instead of taken on faith.

← [Back to README](../README.md)
