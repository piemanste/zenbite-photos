# Zenbite photos

The photo library for the Zenbite app. Every push to `main` resizes the photos and
publishes them, and the app picks up the changes the next time it opens. It also
rebuilds once a day, so prints you add to the shop get linked automatically.

## Adding and removing photos

1. Export from Lightroom as JPEG: **3000 px on the long edge** (2400 × 3000 for 4:5),
   **quality ~80**, **sRGB**. Keep the original file name (e.g. `DJI_0004.jpg`).
2. Put it in `photos/`. Subfolders are fine, e.g. `photos/2026 Careel Bay/`.
3. Commit and push.

To remove a photo, delete it and push.

Portrait photos look best. The app fills a portrait iPhone screen, so only about the
middle 60% of a 4:5 photo's width is visible there; iPad shows nearly all of it.

**Don't rename photos after they're published.** The name is how favorites find
the photo, so a rename breaks them. Re-exporting with Lightroom's `-2` style suffix is
fine: `DJI_0004-2.jpg` is treated as the same photo as `DJI_0004.jpg`.

If two photos have the same name (older drone names like `DJI_0004` repeat between
flights), the build stops and lists them. Rename one of the pair before it's published.

## Shop links and captions (automatic)

Each photo is matched to a print on stemarsh.com by its file name. Shopify keeps the
original export name, so `DJI_0720.jpg` here matches the Noosa print whose image is
`DJI_0720-2-3.jpg`. To avoid linking the wrong print when names repeat, the two images
must also look alike.

A matched photo gets:
- the product name as its caption ("Noosa"; the catalogue number is dropped)
- a **Buy this print** link

The build log lists every match, plus a warning when a name matches but the pictures don't.

## Location captions (automatic)

Photos that aren't shop prints are captioned with where they were taken:

1. **Lightroom's place name**, if set (Sublocation, Location or City in the Location panel).
   Lightroom Classic fills these from the GPS when *Catalog Settings → Metadata →
   Enable reverse geocoding* is on.
2. Otherwise **the GPS position**: the app looks up the suburb with Apple Maps,
   e.g. "Scotland Island".

For this to work, the export must keep location data:
- **Lightroom Classic:** Export → Metadata → Include *All Except Camera Raw Info*, and
  **untick "Remove Location Info"**.
- **Lightroom:** Export → Metadata → *All metadata*, with **Include location info** on.

**Privacy:** GPS is rounded to about 1 km before it's published, which is still enough
to name the suburb. The published images themselves contain no GPS or other metadata.

Caption order: `photo-details.json` → shop print name → Lightroom place name → GPS suburb.
A photo with none of these has no caption.

## Overrides (optional)

`photo-details.json` changes the caption or the link for any photo, keyed by file name.
`shop` is the end of the product's URL (`stemarsh.com/products/noosa-1159` → `noosa-1159`),
or `false` to never link the photo.

```json
{
  "DJI_0004.jpg": { "title": "Careel Bay" },
  "DJI_0720.jpg": { "shop": "noosa-1159" },
  "P8060535.jpg": { "shop": false }
}
```

## What gets published

| Path | Contents |
| --- | --- |
| `photos.json` | The list the app reads: ID, caption, image paths, shop link |
| `large/` | 2400 px copies for full-screen cards and sharing |
| `thumb/` | 400 px copies for the favorites list |

To preview locally: `npm install`, then `npm run build`, and look in `dist/`.
