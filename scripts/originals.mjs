// The original photos live in a private Vercel Blob store (stemarsh-print-files, under
// originals/), shared with stemarsh.com, which prints from the same files. Nobody can open
// them by URL. originals.json in this repo lists them; the build downloads each one with
// BLOB_READ_WRITE_TOKEN and keeps a local copy in .cache/originals/ between runs.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { get } from "@vercel/blob";
import { root } from "./shared.mjs";

export const manifestFile = path.join(root, "originals.json");
export const cacheDir = path.join(root, ".cache", "originals");

/// { "DJI_0004.jpg": { "pathname": "originals/DJI_0004.jpg", "sha256": "…", "bytes": 1234, "width": 5280, "height": 3956 } }
export async function loadManifest() {
  try {
    return JSON.parse(await readFile(manifestFile, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

export async function saveManifest(manifest) {
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(manifestFile, JSON.stringify(sorted, null, 2) + "\n");
}

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

/// The original's bytes, from the cache when it's current, otherwise from the store.
export async function readOriginal(fileName, entry) {
  const cached = path.join(cacheDir, `${entry.sha256}${path.extname(fileName).toLowerCase()}`);
  try {
    await access(cached);
    return await readFile(cached);
  } catch {}
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("BLOB_READ_WRITE_TOKEN isn't set, so the originals can't be downloaded. Put it in .env.local (see README).");
  }
  const result = await get(entry.pathname, { access: "private" });
  if (!result) throw new Error(`${fileName} is listed in originals.json but isn't in the store (${entry.pathname})`);
  const buffer = Buffer.from(await new Response(result.stream).arrayBuffer());
  if (sha256(buffer) !== entry.sha256) throw new Error(`${fileName} in the store doesn't match originals.json`);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cached, buffer);
  return buffer;
}

/// Copies the list to the store as originals/index.json, which stemarsh.com reads.
export async function publishIndex(manifest) {
  const { put } = await import("@vercel/blob");
  await put("originals/index.json", JSON.stringify(manifest, null, 2), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60,
  });
}
