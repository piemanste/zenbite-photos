// Builds the published photo library for the Zenbite app.
//
// The originals are in a private Vercel Blob store, listed in originals.json (see
// originals.mjs and `npm run upload`). The build downloads them and writes dist/ with:
//   photos.json        – the list the app downloads
//   large/<name>.jpg   – full-screen copy, 2400 px on the long edge
//   thumb/<name>.jpg   – thumbnail for the favorites list, 400 px on the long edge
//
// Once stemarsh.com's image service is live, set IMAGE_SERVICE=https://stemarsh.com and
// photos.json links straight to it (stemarsh.com/img/<id>/<width>?v=<hash>), resized on
// request from the same originals. dist/ then holds only photos.json.
//
// Photos are matched to prints in the stemarsh.com Shopify store by comparing the pictures
// (see shop-match.mjs). A match adds a caption from the product title and a "Buy this print"
// link. Likely matches that aren't certain enough are listed at the end, ready to confirm.
//
// Photos that aren't shop prints are captioned from Lightroom's location fields, or failing
// that, get GPS coordinates (rounded to ~1 km) that the app turns into a suburb name.
//
// photo-details.json can override any of this per file:
//   { "DJI_0004.jpg": { "title": "Careel Bay", "shop": "careel-bay-1240" } }
//   { "DJI_0005.jpg": { "shop": false } }   ← never link this photo
//
// Run locally with `npm run build`. GitHub Actions runs it on every push and daily
// (so new shop prints get linked), then publishes dist/ to GitHub Pages.

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { baseName, findDuplicateNames, readLocation, root } from "./shared.mjs";
import { loadShop, matchPhoto } from "./shop-match.mjs";
import { loadManifest, readOriginal, publishIndex } from "./originals.mjs";

const detailsFile = path.join(root, "photo-details.json");
const distDir = path.join(root, "dist");

const STORE_URL = "https://stemarsh.com";
const IMAGE_SERVICE = process.env.IMAGE_SERVICE?.replace(/\/$/, "") || null;
const SIZES = {
  large: { longEdge: 2400, quality: 80 },
  thumb: { longEdge: 400, quality: 75 },
};

// MARK: - Names

/// A stable numeric ID, so favorites keep pointing at the same photo across rebuilds and
/// re-exports. Based on the base name, so "DJI_0720.jpg" and "DJI_0720-2.jpg" share an ID.
function photoID(base) {
  const digest = createHash("sha256").update(base).digest();
  return digest.readUInt32BE(0) & 0x7fffffff; // Positive 31-bit, fits any Int.
}

/// "Noosa - 1159" → "Noosa" (drops the store's catalogue number).
function captionFromProductTitle(title) {
  return title.replace(/\s*-\s*\d+\s*$/, "").trim();
}

/// "DJI_0004.jpg" → "dji-0004", for output file names.
function slug(base) {
  return base.normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// MARK: - Build

async function loadJSON(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Error(`${path.basename(file)} is not valid JSON: ${error.message}`);
  }
}

async function main() {
  const [details, manifest, shop] = await Promise.all([loadJSON(detailsFile), loadManifest(), loadShop()]);
  // A photo with "app": false in photo-details.json is a print only, not shown in the app.
  const files = Object.keys(manifest).filter((name) => details[name]?.app !== false);
  // Keep stemarsh.com's copy of the list in step (e.g. after a photo is removed by hand).
  if (process.env.CI && process.env.BLOB_READ_WRITE_TOKEN) await publishIndex(manifest);

  // photo-details.json is keyed by file name (without folders).
  const fileNames = new Set(files.map((f) => path.basename(f)));
  for (const name of Object.keys(details)) {
    if (!fileNames.has(name)) console.warn(`⚠️  photo-details.json mentions "${name}", but it isn't in originals.json`);
  }

  const duplicates = findDuplicateNames(files);
  if (duplicates) throw new Error(duplicates);

  await rm(distDir, { recursive: true, force: true });
  for (const size of Object.keys(SIZES)) await mkdir(path.join(distDir, size), { recursive: true });

  const photos = [];
  const suggestions = [];
  let linked = 0;
  for (const file of files) {
    const fileName = path.basename(file);
    const base = baseName(file);
    const source = await readOriginal(file, manifest[file]);
    const extra = details[fileName] ?? {};

    // A short content hash in the file name means a replaced photo gets a new URL,
    // so phones don't keep showing a cached old version.
    const version = manifest[file].sha256.slice(0, 8);
    const outputName = `${slug(base)}-${version}.jpg`;
    for (const [size, { longEdge, quality }] of Object.entries(IMAGE_SERVICE ? {} : SIZES)) {
      await sharp(source)
        .rotate() // Apply the camera's orientation.
        .resize({ width: longEdge, height: longEdge, fit: "inside", withoutEnlargement: true })
        .toColorspace("srgb")
        .jpeg({ quality, mozjpeg: true })
        .toFile(path.join(distDir, size, outputName));
    }

    // Shop link: an explicit handle wins, `false` opts out, otherwise match automatically.
    let shopHandle = null;
    let productTitle = null;
    if (typeof extra.shop === "string") {
      shopHandle = extra.shop;
      const product = shop.find((entry) => entry.product.handle === shopHandle)?.product;
      if (product) productTitle = product.title;
      else console.warn(`⚠️  ${fileName}: photo-details.json links to "${shopHandle}", which isn't a product in the shop`);
    } else if (extra.shop !== false) {
      const { match, suggestion } = await matchPhoto(source, base, shop);
      if (match) {
        shopHandle = match.handle;
        productTitle = match.title;
      } else if (suggestion) {
        suggestions.push({ fileName, product: suggestion.product });
      }
    }
    if (shopHandle) linked++;

    // Caption, in order of preference: photo-details.json, the shop print's name, the place
    // name Lightroom stored. Failing all of those, the app names the place from `location`.
    const location = await readLocation(source);
    const title =
      extra.title ?? (productTitle ? captionFromProductTitle(productTitle) : null) ?? location?.name ?? null;
    const coordinates =
      !title && location?.latitude !== undefined
        ? { location: { latitude: location.latitude, longitude: location.longitude } }
        : {};

    photos.push({
      id: photoID(base),
      ...(title ? { title } : {}),
      ...coordinates,
      // Relative to photos.json, so the library works on any domain.
      image: IMAGE_SERVICE ? `${IMAGE_SERVICE}/img/${slug(base)}/${SIZES.large.longEdge}?v=${version}` : `large/${outputName}`,
      thumbnail: IMAGE_SERVICE ? `${IMAGE_SERVICE}/img/${slug(base)}/${SIZES.thumb.longEdge}?v=${version}` : `thumb/${outputName}`,
      ...(shopHandle ? { shopURL: `${STORE_URL}/products/${shopHandle}` } : {}),
    });
    const note = title ?? (coordinates.location ? `GPS ${location.latitude}, ${location.longitude}` : "no caption");
    console.log(`✓ ${file}  →  ${note}${shopHandle ? "  (shop link)" : ""}`);
  }

  await writeFile(path.join(distDir, "photos.json"), JSON.stringify({ version: 1, photos }, null, 2));
  await writeFile(
    path.join(distDir, "index.html"),
    `<!doctype html><title>Zenbite photos</title><p>${photos.length} photos. See <a href="photos.json">photos.json</a>.</p>\n`,
  );
  if (suggestions.length > 0) {
    console.log(
      `\n${suggestions.length} photo${suggestions.length === 1 ? " looks" : "s look"} like a shop print, but not certainly. ` +
        `Check each one, and add the ones that are right to photo-details.json (or "shop": false to stop the suggestion):`,
    );
    for (const { fileName, product } of suggestions) {
      console.log(`  ${JSON.stringify(fileName)}: { "shop": ${JSON.stringify(product.handle)} },   ← ${product.title}  ${STORE_URL}/products/${product.handle}`);
    }
  }
  console.log(`\nBuilt ${photos.length} photo${photos.length === 1 ? "" : "s"} (${linked} linked to the shop) into dist/`);
}

await main();
