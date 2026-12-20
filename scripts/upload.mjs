// Adds photos to the library: uploads Lightroom exports to the private store and lists them
// in originals.json. Commit and push originals.json afterwards to publish them to the app.
//
//   npm run upload -- <folder or files>      add new photos, replace changed ones
//
// Export full size from Lightroom as JPEG, sRGB, with location metadata (see README). Files
// keep their names, which is how favorites and photo-details.json find them. To remove a
// photo, delete its line from originals.json and push.

import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { baseName } from "./shared.mjs";
import { loadManifest, saveManifest, sha256, publishIndex } from "./originals.mjs";

const IMAGE = /\.(jpe?g|png|heic|heif|webp|tiff?)$/i;

async function collect(p) {
  if (!(await stat(p)).isDirectory()) return IMAGE.test(p) ? [p] : [];
  const out = [];
  for (const entry of await readdir(p, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    out.push(...(await collect(path.join(p, entry.name))));
  }
  return out;
}

const inputs = process.argv.slice(2);
if (!inputs.length) throw new Error("Usage: npm run upload -- <folder or files>");
if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("Set BLOB_READ_WRITE_TOKEN in .env.local first (see README).");

const manifest = await loadManifest();
const files = (await Promise.all(inputs.map(collect))).flat();
let added = 0, replaced = 0, same = 0;

for (const file of files) {
  const fileName = path.basename(file);
  // Lightroom suffixes count as the same photo, so a re-edit replaces the earlier export.
  const existing = Object.keys(manifest).find((name) => baseName(name) === baseName(fileName));
  const buffer = await readFile(file);
  const hash = sha256(buffer);
  if (existing && manifest[existing].sha256 === hash) { same++; continue; }

  const { width, height, orientation } = await sharp(buffer).metadata();
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  const pathname = `originals/${hash.slice(0, 12)}/${fileName}`;
  await put(pathname, buffer, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "image/jpeg" });

  // Keep the first name, so favorites and photo-details.json keep pointing at it.
  const key = existing ?? fileName;
  manifest[key] = { pathname, sha256: hash, bytes: buffer.length, width: w, height: h };
  existing ? replaced++ : added++;
  console.log(`${existing ? "↻" : "+"} ${key}  ${w}×${h}`);
}

await saveManifest(manifest);
await publishIndex(manifest);
console.log(`\n${added} added, ${replaced} replaced, ${same} unchanged. Commit and push originals.json to publish.`);
