// Adds photos to the library: uploads Lightroom exports to the private store, lists them in
// originals.json, and publishes the list to the store as originals/index.json. stemarsh.com
// serves the app's photos.json from that list, so the photos are live in the app a few
// minutes later. Commit and push originals.json and photo-details.json to keep a record.
//
//   npm run upload -- <folder or files>      add new photos, replace changed ones
//   npm run upload                            just republish the list (after editing
//                                             photo-details.json or originals.json)
//
// Export full size from Lightroom as JPEG, sRGB, with location metadata (see README). Files
// keep their names, which is how favorites and photo-details.json find them. To remove a
// photo, delete its line from originals.json and run `npm run upload`.

import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { baseName, findDuplicateNames, readLocation } from "./shared.mjs";
import { loadManifest, saveManifest, sha256, publishIndex, readOriginal } from "./originals.mjs";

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
if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("Set BLOB_READ_WRITE_TOKEN in .env.local first (see README).");

const manifest = await loadManifest();
const files = (await Promise.all(inputs.map(collect))).flat();
const clash = findDuplicateNames(files);
if (clash) throw new Error(clash);
let added = 0, replaced = 0, same = 0;

for (const file of files) {
  const fileName = path.basename(file);
  // Lightroom suffixes count as the same photo, so a re-edit replaces the earlier export.
  const existing = Object.keys(manifest).find((name) => baseName(name) === baseName(fileName));
  const buffer = await readFile(file);
  const hash = sha256(buffer);
  if (existing && manifest[existing].sha256 === hash) {
    // Fill in the location for entries uploaded before it was recorded.
    if (!("location" in manifest[existing])) manifest[existing].location = await readLocation(buffer);
    same++;
    continue;
  }

  const { width, height, orientation } = await sharp(buffer).metadata();
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  const pathname = `originals/${hash.slice(0, 12)}/${fileName}`;
  await put(pathname, buffer, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "image/jpeg" });

  // Keep the first name, so favorites and photo-details.json keep pointing at it.
  const key = existing ?? fileName;
  // Lightroom's place name and the GPS position, for the caption (see README).
  const location = await readLocation(buffer);
  manifest[key] = { pathname, sha256: hash, bytes: buffer.length, width: w, height: h, location };
  existing ? replaced++ : added++;
  console.log(`${existing ? "↻" : "+"} ${key}  ${w}×${h}`);
}

// Entries uploaded before locations were recorded.
for (const [name, entry] of Object.entries(manifest)) {
  if (!("location" in entry)) entry.location = await readLocation(await readOriginal(name, entry));
}

await saveManifest(manifest);
await publishIndex(manifest);
console.log(`\n${added} added, ${replaced} replaced, ${same} unchanged. Published: the app and stemarsh.com see the changes within a few minutes.`);
console.log("Commit and push originals.json and photo-details.json too, to keep a record.");
