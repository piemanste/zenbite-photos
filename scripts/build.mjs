// Builds the published photo library for the Zenbite app.
//
// Reads every image in photos/ (plus optional details in photo-details.json) and writes
// dist/ with:
//   photos.json        – the list the app downloads
//   large/<name>.jpg   – full-screen copy, 2400 px on the long edge
//   thumb/<name>.jpg   – thumbnail for the favorites list, 400 px on the long edge
//
// Run locally with `npm run build`; GitHub Actions runs it on every push and
// publishes dist/ to GitHub Pages.

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const photosDir = path.join(root, "photos");
const detailsFile = path.join(root, "photo-details.json");
const distDir = path.join(root, "dist");

const SIZES = {
  large: { longEdge: 2400, quality: 80 },
  thumb: { longEdge: 400, quality: 75 },
};
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff"]);
const SHOP_PRODUCTS_URL = "https://stemarsh.com/products/";

/// A stable numeric ID from the file name, so favorites keep pointing at the same
/// photo across rebuilds. Renaming a file gives it a new ID.
function photoID(fileName) {
  const digest = createHash("sha256").update(fileName.toLowerCase()).digest();
  return digest.readUInt32BE(0) & 0x7fffffff; // Positive 31-bit, fits any Int.
}

/// "Noosa (2).jpg" → "Noosa"; "Tea_Tree_Bay.jpg" → "Tea Tree Bay".
function titleFromFileName(fileName) {
  return path.parse(fileName).name
    .replace(/\s*\(\d+\)$/, "") // Finder's duplicate suffix
    .replaceAll("_", " ")
    .trim();
}

/// "Tea Tree Bay (2).jpg" → "tea-tree-bay-2"
function slug(fileName) {
  return path.parse(fileName).name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function loadDetails() {
  try {
    return JSON.parse(await readFile(detailsFile, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Error(`photo-details.json is not valid JSON: ${error.message}`);
  }
}

async function main() {
  const details = await loadDetails();
  const files = (await readdir(photosDir))
    .filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b));

  // Catch typos in photo-details.json, which would otherwise be silently ignored.
  for (const name of Object.keys(details)) {
    if (!files.includes(name)) console.warn(`⚠️  photo-details.json mentions "${name}", but there's no such file in photos/`);
  }

  await rm(distDir, { recursive: true, force: true });
  for (const size of Object.keys(SIZES)) await mkdir(path.join(distDir, size), { recursive: true });

  const photos = [];
  const seenIDs = new Map();
  for (const fileName of files) {
    const id = photoID(fileName);
    if (seenIDs.has(id)) throw new Error(`"${fileName}" and "${seenIDs.get(id)}" got the same ID; rename one of them.`);
    seenIDs.set(id, fileName);

    const source = await readFile(path.join(photosDir, fileName));
    // A short content hash in the file name means a replaced photo gets a new URL,
    // so phones don't keep showing a cached old version.
    const version = createHash("sha256").update(source).digest("hex").slice(0, 8);
    const outputName = `${slug(fileName)}-${version}.jpg`;

    for (const [size, { longEdge, quality }] of Object.entries(SIZES)) {
      await sharp(source)
        .rotate() // Apply the camera's orientation.
        .resize({ width: longEdge, height: longEdge, fit: "inside", withoutEnlargement: true })
        .toColorspace("srgb")
        .jpeg({ quality, mozjpeg: true })
        .toFile(path.join(distDir, size, outputName));
    }

    const extra = details[fileName] ?? {};
    photos.push({
      id,
      title: extra.title ?? titleFromFileName(fileName),
      // Relative to photos.json, so the library works on any domain.
      image: `large/${outputName}`,
      thumbnail: `thumb/${outputName}`,
      ...(extra.shop ? { shopURL: SHOP_PRODUCTS_URL + extra.shop } : {}),
    });
    console.log(`✓ ${fileName}`);
  }

  await writeFile(path.join(distDir, "photos.json"), JSON.stringify({ version: 1, photos }, null, 2));
  await writeFile(path.join(distDir, "index.html"), `<!doctype html><title>Zenbite photos</title><p>${photos.length} photos. See <a href="photos.json">photos.json</a>.</p>\n`);
  console.log(`\nBuilt ${photos.length} photo${photos.length === 1 ? "" : "s"} into dist/`);
}

await main();
