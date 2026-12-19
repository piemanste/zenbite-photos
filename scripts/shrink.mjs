// Optional: shrinks photos in photos/ that are larger than 3000 px on the long edge, to keep
// the repo small (GitHub recommends under 1 GB). Metadata, including GPS, is kept, so
// captions still work. Photos already 3000 px or smaller are left alone.
//
// Run with `npm run shrink-photos` before committing. It rewrites the files in place; they're
// exports, so the originals in Lightroom are untouched.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { listPhotos, photosDir } from "./shared.mjs";

const MAX_LONG_EDGE = 3000;
const QUALITY = 80;

let shrunk = 0;
let savedBytes = 0;
for (const file of await listPhotos()) {
  const fullPath = path.join(photosDir, file);
  const source = await readFile(fullPath);
  const { width, height, format } = await sharp(source).metadata();
  // Only JPEGs are rewritten in place; other formats are converted by the build anyway.
  if (format !== "jpeg" || Math.max(width, height) <= MAX_LONG_EDGE) continue;

  const output = await sharp(source)
    .rotate() // Bake in the orientation so the kept metadata can't rotate it twice.
    .resize({ width: MAX_LONG_EDGE, height: MAX_LONG_EDGE, fit: "inside" })
    .keepMetadata() // Keep EXIF (including GPS), XMP, IPTC and the colour profile.
    .jpeg({ quality: QUALITY, mozjpeg: true })
    .toBuffer();
  await writeFile(fullPath, output);

  savedBytes += source.length - output.length;
  console.log(`✓ ${file}  ${(source.length / 1e6).toFixed(1)} → ${(output.length / 1e6).toFixed(1)} MB`);
  shrunk++;
}
console.log(
  shrunk
    ? `\nShrank ${shrunk} photo${shrunk === 1 ? "" : "s"}, saving ${(savedBytes / 1e6).toFixed(0)} MB.`
    : "Nothing to shrink.",
);
