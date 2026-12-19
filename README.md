# Zenbite photos

The photo library for the Zenbite app. Every push to `main` resizes the photos and
publishes them, and the app picks up the changes the next time it opens. It also
rebuilds once a day, so prints you add to the shop get linked automatically.

## Adding and removing photos

1. Export from Lightroom as JPEG, **sRGB**, with metadata **including location**
   (see *Location captions* below). Keep the original file name (e.g. `DJI_0004.jpg`).
2. Put it in `photos/`. Subfolders are fine, e.g. `photos/2026 Careel Bay/`.
3. **Optional, recommended:** in Terminal, in this folder, run `npm run shrink-photos`.
   It shrinks any photo over 3000 px to 3000 px at quality 80, roughly halving its size,
   and keeps all metadata including GPS. It rewrites the files in place; your Lightroom
   originals are untouched. Without it, 700 photos is about 1.8 GB; with it, about 900 MB
   (GitHub recommends under 1 GB).
4. Commit and push.

Photos are public here, including their GPS position.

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

Each photo is matched to a print on stemarsh.com by comparing the pictures. File names
aren't needed: the build compares every photo with every product's main image, allowing
for crops, stretching to square and re-edits (see `scripts/shop-match.mjs`).
It only links a photo automatically when the match is certain.

A matched photo gets:
- the product name as its caption ("Noosa"; the catalogue number is dropped)
- a **Buy this print** link

The build log lists every match. At the end it lists **possible matches**: photos that look
like a print but not certainly (often calm water or heavily re-edited prints). Each line is
ready to paste into `photo-details.json`. Check the link, then paste the line if it's right,
or add `"shop": false` to stop the suggestion. Locally, `npm run build` shows the same list.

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
