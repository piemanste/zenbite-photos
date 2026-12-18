// Builds the published photo library for the Zenbite app.
//
// Reads every image in photos/ (subfolders included) and writes dist/ with:
//   photos.json        – the list the app downloads
//   large/<name>.jpg   – full-screen copy, 2400 px on the long edge
//   thumb/<name>.jpg   – thumbnail for the favorites list, 400 px on the long edge
//
// Photos are matched to prints in the stemarsh.com Shopify store by file name: Shopify keeps
// the original export name (e.g. DJI_0720.jpg is stored as DJI_0720-2-3.jpg). A match adds a
// caption from the product title and a "Buy this print" link. Because old-style camera names
// repeat across shoots, a name match is only accepted if the images also look alike.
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
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import exifr from "exifr";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const photosDir = path.join(root, "photos");
const detailsFile = path.join(root, "photo-details.json");
const distDir = path.join(root, "dist");

const STORE_URL = "https://stemarsh.com";
const SIZES = {
  large: { longEdge: 2400, quality: 80 },
  thumb: { longEdge: 400, quality: 75 },
};
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff"]);

/// Below this, a library photo and a shop image are treated as the same picture.
/// Calibrated on the store's prints: the same photo re-cropped or brightened scored ≤ 0.65,
/// different photos scored ≥ 0.78.
const SAME_IMAGE_THRESHOLD = 0.7;

// MARK: - Names

/// The part of a file name that identifies the original shot. Strips the extension and the
/// suffixes Lightroom and Shopify add: "DJI_0720-2-3.jpg" → "dji_0720",
/// "DJI_0066-Enhanced-NR-3.jpg" → "dji_0066".
function baseName(fileName) {
  return path.parse(fileName).name
    .toLowerCase()
    .replace(/(-enhanced(-nr|-sr)?|-edit|-\d+)+$/, "");
}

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

// MARK: - Location

/// Coordinates are rounded to 2 decimal places (about 1 km) before publishing, because
/// photos.json is public. That's still precise enough for the app to name the suburb.
const COORDINATE_DECIMALS = 2;

/// The place a photo was taken, from its embedded metadata (null if Lightroom removed it).
/// `name` comes from Lightroom's location fields, which it fills from the GPS when reverse
/// geocoding is enabled; `latitude`/`longitude` are rounded for privacy.
async function readLocation(source) {
  let data;
  try {
    data = await exifr.parse(source, { gps: true, iptc: true, xmp: true, tiff: false, exif: false });
  } catch {
    return null;
  }
  if (!data) return null;

  const name = [data.Sublocation, data.Location, data.City].find((v) => typeof v === "string" && v.trim())?.trim();
  const round = (v) => Number(v.toFixed(COORDINATE_DECIMALS));
  const hasGPS = Number.isFinite(data.latitude) && Number.isFinite(data.longitude);
  if (!name && !hasGPS) return null;
  return {
    ...(name ? { name } : {}),
    ...(hasGPS ? { latitude: round(data.latitude), longitude: round(data.longitude) } : {}),
  };
}

// MARK: - Image comparison

/// A tiny fingerprint of the centre of an image, normalised for brightness and contrast.
async function fingerprint(input) {
  const { data } = await sharp(input)
    .rotate()
    .resize(16, 16, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const values = Array.from(data);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const spread = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) || 1;
  return values.map((v) => (v - mean) / spread);
}

function difference(a, b) {
  return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
}

// MARK: - Shopify

/// Every product image in the store, indexed by base file name.
async function loadShopImages() {
  const byBase = new Map();
  for (let page = 1; ; page++) {
    const response = await fetch(`${STORE_URL}/products.json?limit=250&page=${page}`);
    if (!response.ok) throw new Error(`Couldn't load the shop's products (HTTP ${response.status})`);
    const { products } = await response.json();
    for (const product of products) {
      for (const image of product.images) {
        const base = baseName(decodeURIComponent(new URL(image.src).pathname.split("/").pop()));
        const entry = { product, imageURL: image.src };
        byBase.set(base, [...(byBase.get(base) ?? []), entry]);
      }
    }
    if (products.length < 250) break;
  }
  return byBase;
}

/// The shop product showing this photo, or nil. Only candidates whose image also looks
/// alike are accepted.
async function findShopProduct(base, source, shopImages, fileName) {
  const candidates = shopImages.get(base) ?? [];
  if (candidates.length === 0) return null;

  const mine = await fingerprint(source);
  let best = null;
  for (const candidate of candidates) {
    // A small copy from Shopify's CDN is plenty for comparing.
    const url = new URL(candidate.imageURL);
    url.searchParams.set("width", "128");
    const response = await fetch(url);
    if (!response.ok) continue;
    const score = difference(mine, await fingerprint(Buffer.from(await response.arrayBuffer())));
    if (!best || score < best.score) best = { ...candidate, score };
  }
  if (best && best.score < SAME_IMAGE_THRESHOLD) return best.product;
  console.warn(`⚠️  ${fileName}: a shop image has the same name ("${best?.product.title ?? base}") but looks different, so it isn't linked`);
  return null;
}

// MARK: - Build

async function listPhotos(dir, prefix = "") {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...(await listPhotos(path.join(dir, entry.name), relative)));
    else if (IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(relative);
  }
  return files.sort((a, b) => a.localeCompare(b));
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
  const [details, files, shopImages] = await Promise.all([loadDetails(), listPhotos(photosDir), loadShopImages()]);

  // photo-details.json is keyed by file name (without folders).
  const fileNames = new Set(files.map((f) => path.basename(f)));
  for (const name of Object.keys(details)) {
    if (!fileNames.has(name)) console.warn(`⚠️  photo-details.json mentions "${name}", but there's no such file in photos/`);
  }

  // Two files from the same shot (or two shoots with the same camera number) would share an ID.
  const byBase = new Map();
  for (const file of files) byBase.set(baseName(file), [...(byBase.get(baseName(file)) ?? []), file]);
  const clashes = [...byBase.values()].filter((group) => group.length > 1);
  if (clashes.length > 0) {
    throw new Error(
      "These photos have the same name, so they can't be told apart. Rename or remove one of each:\n" +
        clashes.map((group) => "  • " + group.join("  and  ")).join("\n"),
    );
  }

  await rm(distDir, { recursive: true, force: true });
  for (const size of Object.keys(SIZES)) await mkdir(path.join(distDir, size), { recursive: true });

  const photos = [];
  let linked = 0;
  for (const file of files) {
    const fileName = path.basename(file);
    const base = baseName(file);
    const source = await readFile(path.join(photosDir, file));
    const extra = details[fileName] ?? {};

    // A short content hash in the file name means a replaced photo gets a new URL,
    // so phones don't keep showing a cached old version.
    const version = createHash("sha256").update(source).digest("hex").slice(0, 8);
    const outputName = `${slug(base)}-${version}.jpg`;
    for (const [size, { longEdge, quality }] of Object.entries(SIZES)) {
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
    } else if (extra.shop !== false) {
      const product = await findShopProduct(base, source, shopImages, fileName);
      if (product) {
        shopHandle = product.handle;
        productTitle = product.title;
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
      image: `large/${outputName}`,
      thumbnail: `thumb/${outputName}`,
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
  console.log(`\nBuilt ${photos.length} photo${photos.length === 1 ? "" : "s"} (${linked} linked to the shop) into dist/`);
}

await main();
