// Finds which stemarsh.com print (if any) a library photo is.
//
// Most shop images were renamed when uploaded ("Coolum_Rocks_Photo.jpg"), so file names
// can't be relied on. Instead each photo is compared with the cover image of every product.
// A cover is a crop of the photo, often stretched to a square and re-edited, so:
//
//   1. Search: square windows of the photo, at several sizes and positions, are compared
//      with each cover as tiny 16×16 colour thumbnails. The closest products go on.
//   2. Line up: each candidate's window is nudged (position, width and height separately)
//      until its light-and-dark layout best matches the cover.
//   3. Check detail: once lined up, the fine detail (edges, texture) of the same photo
//      correlates strongly; different photos with a similar look don't. Colour alone can't
//      tell a whale from a group of boats on the same blue sea.
//
// A match is accepted when the detail correlates well and clearly better than any other
// product. Near misses are returned as suggestions to confirm by hand.

import sharp from "sharp";
import { baseName } from "./shared.mjs";

const STORE_URL = "https://stemarsh.com";

/// Detail correlation (−1…1) needed to link a photo automatically. On the first 56 photos,
/// the same picture scored 0.6–1.0 when lined up; different pictures stayed below 0.55.
const ACCEPT_DETAIL = 0.6;
/// How far ahead of the next product the match must be.
const ACCEPT_MARGIN = 0.2;
/// When the cover's file name also matches the photo's, this much is enough.
const ACCEPT_DETAIL_WITH_NAME = 0.35;
/// Below acceptance but at least this, the product is suggested for a person to check.
const SUGGEST_DETAIL = 0.3;

/// Window sizes, as fractions of the photo's short edge, and the step between positions.
const WINDOW_SCALES = [1, 0.9, 0.8, 0.7, 0.6];
const WINDOW_STEP = 0.04;
/// Images are compared at this size (long edge, in pixels).
const WORKING_SIZE = 256;
/// How many of the closest products by colour are lined up and checked.
const CANDIDATE_COUNT = 8;

// MARK: - Pixels

async function loadPixels(input) {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: WORKING_SIZE, height: WORKING_SIZE, fit: "inside" })
    .toColorspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/// Averages a region of the image into an n×n grid, normalised for brightness and contrast.
/// - "colour": r, g, b per cell.
/// - "layout": brightness per cell.
/// - "detail": brightness minus the neighbouring cells' average, which removes the broad
///   layout (bright sky above dark land) that many different photos share.
function sample(image, { x, y, width, height }, n, mode) {
  const values = [];
  for (let row = 0; row < n; row++) {
    const top = y + Math.floor((row * height) / n);
    const bottom = Math.max(top + 1, y + Math.floor(((row + 1) * height) / n));
    for (let col = 0; col < n; col++) {
      const left = x + Math.floor((col * width) / n);
      const right = Math.max(left + 1, x + Math.floor(((col + 1) * width) / n));
      let r = 0, g = 0, b = 0;
      for (let py = top; py < bottom; py++) {
        let i = (py * image.width + left) * 3;
        for (let px = left; px < right; px++, i += 3) {
          r += image.data[i];
          g += image.data[i + 1];
          b += image.data[i + 2];
        }
      }
      const count = (bottom - top) * (right - left);
      if (mode === "colour") values.push(r / count, g / count, b / count);
      else values.push((0.299 * r + 0.587 * g + 0.114 * b) / count);
    }
  }
  return normalise(mode === "detail" ? highPass(values, n) : values);
}

function highPass(values, n) {
  const result = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      let sum = 0, count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const r = row + dy, c = col + dx;
          if ((dx || dy) && r >= 0 && r < n && c >= 0 && c < n) {
            sum += values[r * n + c];
            count++;
          }
        }
      }
      result.push(values[row * n + col] - sum / count);
    }
  }
  return result;
}

function normalise(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const spread = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) || 1;
  return values.map((v) => (v - mean) / spread);
}

/// Mean absolute difference of two normalised vectors (0 = identical).
function difference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/// Pearson correlation of two normalised vectors (1 = identical).
function correlation(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum / a.length;
}

// MARK: - Shop

/// Every product with fingerprints of its cover image (the first product image), fetched
/// small from Shopify's CDN.
export async function loadShop() {
  const products = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`${STORE_URL}/products.json?limit=250&page=${page}`);
    if (!response.ok) throw new Error(`Couldn't load the shop's products (HTTP ${response.status})`);
    const batch = (await response.json()).products;
    products.push(...batch);
    if (batch.length < 250) break;
  }

  const shop = [];
  await Promise.all(
    products.map(async (product) => {
      const cover = product.images[0];
      if (!cover) return;
      const url = new URL(cover.src);
      url.searchParams.set("width", String(WORKING_SIZE));
      const response = await fetch(url);
      if (!response.ok) {
        console.warn(`⚠️  Couldn't download the image for "${product.title}", so it can't be matched`);
        return;
      }
      const image = await loadPixels(Buffer.from(await response.arrayBuffer()));
      const whole = { x: 0, y: 0, width: image.width, height: image.height };
      shop.push({
        product,
        // Some covers still have the camera's file name, which helps confirm a match.
        names: new Set(product.images.map((i) => baseName(decodeURIComponent(new URL(i.src).pathname.split("/").pop())))),
        colour: sample(image, whole, 16, "colour"),
        layout: sample(image, whole, 32, "layout"),
        detail: sample(image, whole, 32, "detail"),
      });
    }),
  );
  return shop;
}

// MARK: - Matching

/// Which product this photo is.
/// - `match`: the product to link, or null.
/// - `suggestion`: when there's no match, a product that might be it ({ product, detail }),
///   for a person to check.
export async function matchPhoto(source, base, shop) {
  const image = await loadPixels(source);

  // 1. Search: the closest square window to each cover, by colour.
  const short = Math.min(image.width, image.height);
  const step = Math.max(1, Math.round(short * WINDOW_STEP));
  const closest = shop.map(() => ({ score: Infinity, window: null }));
  for (const scale of WINDOW_SCALES) {
    const side = Math.round(short * scale);
    for (const y of positions(image.height - side, step)) {
      for (const x of positions(image.width - side, step)) {
        const window = { x, y, width: side, height: side };
        const print = sample(image, window, 16, "colour");
        shop.forEach((entry, i) => {
          const score = difference(print, entry.colour);
          if (score < closest[i].score) closest[i] = { score, window };
        });
      }
    }
  }

  // 2 and 3. Line up and check the closest products, plus any whose file name matches.
  const order = shop.map((_, i) => i).sort((a, b) => closest[a].score - closest[b].score);
  const chosen = new Set(order.slice(0, CANDIDATE_COUNT));
  shop.forEach((entry, i) => entry.names.has(base) && chosen.add(i));
  const results = [...chosen]
    .map((i) => {
      const entry = shop[i];
      const lined = align(image, closest[i].window, entry.layout, "layout").window;
      return { product: entry.product, named: entry.names.has(base), detail: align(image, lined, entry.detail, "detail").score };
    })
    .sort((a, b) => b.detail - a.detail);

  const [best, next] = results;
  const margin = best.detail - (next?.detail ?? 0);
  const confident = best.detail >= ACCEPT_DETAIL && margin >= ACCEPT_MARGIN;
  const confirmedByName = best.named && best.detail >= ACCEPT_DETAIL_WITH_NAME && margin >= ACCEPT_MARGIN / 2;
  if (confident || confirmedByName) return { match: best.product, suggestion: null };
  return { match: null, suggestion: best.detail >= SUGGEST_DETAIL ? best : null };
}

/// Nudges the window's position, width and height until `target` correlates best, from big
/// steps down to single pixels. Returns the window and its correlation.
function align(image, start, target, mode) {
  const score = (window) => correlation(sample(image, window, 32, mode), target);
  let best = { window: start, score: score(start) };
  for (let delta = 8; delta >= 1; delta = Math.floor(delta / 2)) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [dx, dy, dw, dh] of MOVES) {
        const { x, y, width, height } = best.window;
        const window = {
          x: x + dx * delta - Math.round((dw * delta) / 2),
          y: y + dy * delta - Math.round((dh * delta) / 2),
          width: width + dw * delta,
          height: height + dh * delta,
        };
        if (window.width < 16 || window.height < 16 || window.x < 0 || window.y < 0) continue;
        if (window.x + window.width > image.width || window.y + window.height > image.height) continue;
        const s = score(window);
        if (s > best.score) {
          best = { window, score: s };
          improved = true;
        }
      }
    }
  }
  return best;
}

/// Move [x, y] or grow [width, height] (about the centre), in both directions.
const MOVES = [
  [1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0],
  [0, 0, 1, 1], [0, 0, -1, -1], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1],
];

/// 0, step, 2·step… and finally `max`.
function positions(max, step) {
  const result = [];
  for (let p = 0; p < max; p += step) result.push(p);
  result.push(max);
  return result;
}
