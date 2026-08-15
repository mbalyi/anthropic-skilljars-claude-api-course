import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const model = "claude-sonnet-4-6";

// Claude accepts images as content blocks alongside text in the same
// message -- either base64-encoded bytes or a fetchable URL. Local files
// have to go the base64 route. Claude resizes internally (long edge capped
// around 1568px before it even reaches the model, per Anthropic's docs),
// so there's no need to pre-resize client-side for correctness -- only
// for cutting upload size/latency on very large source files.
const IMAGES_DIR = path.join(process.cwd(), "assets", "images");

interface EncodedImage {
  fileName: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  data: string;
}

function mediaTypeForExtension(fileName: string): EncodedImage["mediaType"] {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      throw new Error(`unsupported image extension: ${ext}`);
  }
}

function encodeImage(fileName: string): EncodedImage {
  const bytes = fs.readFileSync(path.join(IMAGES_DIR, fileName));
  return {
    fileName,
    mediaType: mediaTypeForExtension(fileName),
    data: bytes.toString("base64"),
  };
}

function imageBlock(image: EncodedImage): Anthropic.ImageBlockParam {
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: image.mediaType,
      data: image.data,
    },
  };
}

function renderResponse(response: Anthropic.Message) {
  for (const block of response.content) {
    if (block.type === "text") {
      console.log(block.text.trim());
    }
  }
}

// Demo 1: a single image. These are aerial/satellite shots of residential
// properties (tree canopy often obscuring most of the roof) -- a realistic
// vision use case is a remote roof-condition triage step before deciding
// whether a property needs an in-person inspector visit.
async function demoSingleImage() {
  console.log("=== Single image: roof visibility triage ===\n");

  const image = encodeImage("prop1.png");
  const response = await client.messages.create({
    model,
    max_tokens: 500,
    messages: [
      {
        role: "user",
        content: [
          imageBlock(image),
          {
            type: "text",
            text:
              "This is an aerial photo of a residential property. Estimate " +
              "roughly what fraction of the roof is visible versus obscured " +
              "by tree canopy, and say whether that's enough visibility for " +
              "a remote roof-condition assessment or whether it needs an " +
              "in-person inspection instead.",
          },
        ],
      },
    ],
  });

  console.log(`Image: ${image.fileName}\n`);
  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

// Demo 2: multiple images in one message. Claude numbers them ("Image 1",
// "Image 2", ...) in the order the content blocks appear, so a prompt can
// refer back to that numbering to get one structured comparison across
// all of them in a single request, instead of N separate round-trips.
async function demoMultipleImages() {
  console.log("=== Multiple images: batch triage across a property list ===\n");

  const fileNames = fs
    .readdirSync(IMAGES_DIR)
    .filter((name) => name.startsWith("prop"))
    .sort();
  const images = fileNames.map(encodeImage);

  const content: Anthropic.ContentBlockParam[] = [];
  images.forEach((image, i) => {
    content.push({ type: "text", text: `Image ${i + 1}: ${image.fileName}` });
    content.push(imageBlock(image));
  });
  content.push({
    type: "text",
    text:
      `Above are ${images.length} aerial property photos, each labeled with ` +
      "its image number and file name. For each one, give a one-line " +
      "verdict: \"clear\" (roof mostly visible, remote assessment OK) or " +
      "\"obstructed\" (tree canopy blocks too much of the roof, needs an " +
      "in-person visit). Then list which file names need an in-person visit.",
  });

  const response = await client.messages.create({
    model,
    max_tokens: 700,
    messages: [{ role: "user", content }],
  });

  console.log(`Images: ${fileNames.join(", ")}\n`);
  renderResponse(response);
  console.log(`\nstop_reason: ${response.stop_reason}\n---\n`);
}

async function main() {
  await demoSingleImage();
  await demoMultipleImages();
}

main();
