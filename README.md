# Zenbite photos

The photo library for the Zenbite app. Every push to `main` resizes the photos and
publishes them, and the app picks up the changes the next time it opens. It also
rebuilds once a day, so prints you add to the shop get linked automatically.

## Adding and removing photos

1. Export from Lightroom as JPEG, **sRGB**, with metadata **including location**
   (see *Location captions* below). Keep the original file name (e.g. `DJI_0004.jpg`).
   Any size and quality is fine.
2. Put it in `photos/`. Subfolders are fine, e.g. `photos/2026 Careel Bay/`.
3. **Prepare it:** in Terminal, in this folder, run `npm run prepare-photos`.
   This shrinks each new photo to 3000 px at quality 80, saves where it was taken
   (rounded to ~1 km) in `photo-locations.json`, and **strips its metadata, including
   the exact GPS position**. It rewrites the files in place; your Lightroom originals are
   untouched. Photos that are already prepared are skipped.
4. Commit and push (including `photo-locations.json`).

**This repo is public**, so step 3 matters: anything pushed without it would publish
the exact spot each photo was taken. As a safety net, the build refuses to publish if
any photo still has GPS, and lists the ones to prepare.

To remove a photo, delete it and push.

Portrait photos look best. The app fills a portrait iPhone screen, so only about the
middle 60% of a 4:5 photo's width is visible there; iPad shows nearly all of it.

**Don't rename photos after they're published.** The name is how favorites find
the photo, so a rename breaks them. Lightroom's suffixes are ignored, so
`DJI_0004-2.jpg`, `DJI_0004-Edit.jpg` and `DJI_0004-Enhanced-NR.jpg` all count as the same
photo as `DJI_0004.jpg`. That also means you can only keep **one** export of each shot.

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

1. **Lightroom's place name**, if you've set Sublocation or Location in the Location panel.
   (City isn't used: Lightroom fills it with the council area, e.g. "Sunshine Coast".)
2. Otherwise **the GPS position**: the app looks up the suburb with Apple Maps,
   e.g. "Scotland Island", "Noosa Heads", "Maroochydore".

For this to work, the export must keep location data:
- **Lightroom Classic:** Export → Metadata → Include *All Except Camera Raw Info*, and
  **untick "Remove Location Info"**.
- **Lightroom:** Export → Metadata → *All metadata*, with **Include location info** on.

**Privacy:** `npm run prepare-photos` rounds GPS to about 1 km and strips it from the
photos before they're committed. That's still enough to name the suburb.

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
