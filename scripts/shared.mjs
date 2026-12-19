// Helpers shared by shrink.mjs and build.mjs.

import { readdir } from "node:fs/promises";
import path from "node:path";
import exifr from "exifr";

export const root = path.resolve(import.meta.dirname, "..");
export const photosDir = path.join(root, "photos");

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff"]);

/// Every image in photos/ (subfolders included), as paths relative to photos/.
export async function listPhotos(dir = photosDir, prefix = "") {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...(await listPhotos(path.join(dir, entry.name), relative)));
    else if (IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(relative);
  }
  return files.sort((a, b) => a.localeCompare(b));
}

/// The part of a file name that identifies the original shot. Strips folders, the extension,
/// and the suffixes Lightroom and Shopify add: "DJI_0720-2-3.jpg" → "dji_0720",
/// "DJI_0066-Enhanced-NR-3.jpg" → "dji_0066". Also drops the ID Shopify appends when a name is
/// uploaded twice: "DJI_0093_8101e205-a59a-4fdd-b8c3-008eb3bf2907.jpg" → "dji_0093".
export function baseName(fileName) {
  return path.parse(fileName).name
    .toLowerCase()
    .replace(/_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, "")
    .replace(/(-enhanced(-nr|-sr)?|-edit|-duplicate|[- ]copy|-\d+)+$/, "");
}

/// An error message if two photos are the same shot (or two shoots reused a camera number),
/// since they'd share an ID. Otherwise null.
export function findDuplicateNames(files) {
  const byBase = new Map();
  for (const file of files) byBase.set(baseName(file), [...(byBase.get(baseName(file)) ?? []), file]);
  const clashes = [...byBase.values()].filter((group) => group.length > 1);
  if (clashes.length === 0) return null;
  return (
    "These photos are the same shot or share a name, so they can't be told apart. " +
    "Remove or rename one of each:\n" +
    clashes.map((group) => "  • " + group.join("  and  ")).join("\n")
  );
}

/// GPS in photos.json is rounded to 2 decimal places (about 1 km): enough for the app to
/// name the suburb, and it keeps the list small.
const COORDINATE_DECIMALS = 2;

/// Where a photo was taken, from its embedded metadata, or null if there's none.
/// `name` is Lightroom's Sublocation or Location field. Its City field isn't used: Lightroom
/// fills it with the council area ("Sunshine Coast"), which is too broad for a caption, so
/// the app names the suburb from the GPS instead.
export async function readLocation(source) {
  let data;
  try {
    data = await exifr.parse(source, { gps: true, iptc: true, xmp: true, tiff: false, exif: false });
  } catch {
    return null;
  }
  if (!data) return null;

  const name = [data.Sublocation, data.Location].find((v) => typeof v === "string" && v.trim())?.trim();
  const round = (v) => Number(v.toFixed(COORDINATE_DECIMALS));
  const hasGPS = Number.isFinite(data.latitude) && Number.isFinite(data.longitude);
  if (!name && !hasGPS) return null;
  return {
    ...(name ? { name } : {}),
    ...(hasGPS ? { latitude: round(data.latitude), longitude: round(data.longitude) } : {}),
  };
}
