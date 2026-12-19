// Prepares new photos in photos/ before they're committed to this public repo:
//   • records where each was taken in photo-locations.json, with GPS rounded to ~1 km
//     (plus Lightroom's place name, if it has one)
//   • shrinks it to 3000 px on the long edge at quality 80
//   • strips all metadata, so the exact GPS position is never published
//
// Run with `npm run prepare-photos` before committing new photos. Photos that are already
// prepared are left alone. The build on GitHub refuses to publish if any photo still has GPS.
//
// This rewrites the files in photos/ in place. They're exports, so the originals in
// Lightroom are untouched.

import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import exifr from "exifr";
import sharp from "sharp";
import { baseName, findDuplicateNames, listPhotos, photosDir, readLocation, root } from "./shared.mjs";

const locationsFile = path.join(root, "photo-locations.json");
const MAX_LONG_EDGE = 3000;
const QUALITY = 80;

/// A photo needs preparing if it still has metadata or is bigger than we store.
async function needsPreparing(file) {
  const metadata = await sharp(file).metadata();
  const longEdge = Math.max(metadata.width, metadata.height);
  return Boolean(metadata.exif || metadata.xmp || metadata.iptc) || longEdge > MAX_LONG_EDGE;
}

async function main() {
  const files = await listPhotos();
  const duplicates = findDuplicateNames(files);
  if (duplicates) throw new Error(duplicates);

  let locations = {};
  try {
    locations = JSON.parse(await readFile(locationsFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  let prepared = 0;
  for (const file of files) {
    const fullPath = path.join(photosDir, file);
    if (!(await needsPreparing(fullPath))) continue;

    const source = await readFile(fullPath);
    const location = await readLocation(source);
    const base = baseName(file);
    if (location) locations[base] = location;
    else delete locations[base];

    // Output as JPEG under the same name (a PNG/HEIC gets a .jpg extension).
    const output = await sharp(source)
      .rotate() // Apply the camera's orientation before the metadata is dropped.
      .resize({ width: MAX_LONG_EDGE, height: MAX_LONG_EDGE, fit: "inside", withoutEnlargement: true })
      .toColorspace("srgb")
      .jpeg({ quality: QUALITY, mozjpeg: true })
      .toBuffer(); // No .withMetadata(), so EXIF, GPS, XMP and IPTC are all removed.

    // Safety check: never leave GPS in a file that's about to be published.
    if (await exifr.gps(output).catch(() => null)) throw new Error(`${file} still has GPS after preparing`);

    const jpegPath = fullPath.replace(/\.[^.]+$/, ".jpg");
    await writeFile(jpegPath, output);
    if (jpegPath !== fullPath) await unlink(fullPath);

    const before = (source.length / 1e6).toFixed(1);
    const after = (output.length / 1e6).toFixed(1);
    const where = location?.name ?? (location ? `GPS ${location.latitude}, ${location.longitude}` : "no location");
    console.log(`✓ ${file}  ${before} → ${after} MB  (${where})`);
    prepared++;
  }

  // Drop entries for photos that have been deleted.
  const bases = new Set(files.map(baseName));
  for (const base of Object.keys(locations)) if (!bases.has(base)) delete locations[base];
  const sorted = Object.fromEntries(Object.entries(locations).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(locationsFile, JSON.stringify(sorted, null, 2) + "\n");

  console.log(prepared ? `\nPrepared ${prepared} photo${prepared === 1 ? "" : "s"}.` : "All photos already prepared.");
}

await main();
