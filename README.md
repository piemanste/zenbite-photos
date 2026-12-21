# Zenbite photos

The photo library for the Zenbite app. Uploading a photo is all it takes: stemarsh.com
serves the app's list (`stemarsh.com/zenbite/photos.json`) straight from the uploaded
originals, resizes them on request, and the app picks up changes the next time it opens.
There is no build and nothing to push.

## Adding and removing photos

The originals live in a private Vercel Blob store, shared with stemarsh.com, which prints
from the same files. Nobody can open them by URL. `originals.json` lists them.

**Setup, once:** create `.env.local` in this folder with the store's token, which is
`BLOB_READ_WRITE_TOKEN` in the stemarsh project's environment variables on Vercel:

```
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...
```

**To add photos:**

1. Export from Lightroom as JPEG, **sRGB**, **full size**, with metadata **including location**
   (see *Location captions* below). Keep the original file name (e.g. `DJI_0004.jpg`).
2. In Terminal, in this folder: `npm run upload -- ~/path/to/exports` (a folder or files).
   It uploads new photos, replaces re-edited ones, updates `originals.json` and publishes
   the list. The photos are in the app within about five minutes.
3. Commit and push `originals.json` (and `photo-details.json` if you changed it), to keep a
   record. This doesn't publish anything.

To remove a photo, delete its line from `originals.json`, then run `npm run upload` with no
files, which publishes the list. Do the same after editing `photo-details.json`.

**Don't rename photos after they're published.** The name is how favorites find
the photo, so a rename breaks them. Lightroom's suffixes are ignored, so
`DJI_0004-2.jpg`, `DJI_0004-Edit.jpg` and `DJI_0004-Enhanced-NR.jpg` all count as the same
photo as `DJI_0004.jpg`, and uploading one replaces the other.

Older drone names like `DJI_0004` repeat between flights. Uploading a different shot with
the same name **replaces** the earlier photo (the upload shows `↻`), so rename one before
uploading. Two such files in one upload are refused.

Portrait photos look best. The app fills a portrait iPhone screen, so only about the
middle 60% of a 4:5 photo's width is visible there; iPad shows nearly all of it.

A print sold on stemarsh.com that shouldn't be in the app: upload it the same way and add
`"app": false` for it in `photo-details.json`.

## Shop links and captions (automatic)

A photo that's also a print on stemarsh.com gets the print's name as its caption ("Noosa")
and a **Buy this print** link. The link comes from stemarsh.com's catalogue, where each print
names the original it's printed from (`original` in its `data/photos.json`), so a new print
made from one of these photos is linked as soon as it's on the site.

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
`shop` is the end of the print's URL (`stemarsh.com/photos/noosa-1159` → `noosa-1159`; old
Shopify handles work too), or `false` to never link the photo. Run `npm run upload` after
editing it, to publish.

```json
{
  "DJI_0004.jpg": { "title": "Careel Bay" },
  "DJI_0720.jpg": { "shop": "noosa-1159" },
  "P8060535.jpg": { "shop": false }
}
```

## What gets published

`npm run upload` writes the list to the store as `originals/index.json`, with each photo's
size, location and its `photo-details.json` entry. From that, stemarsh.com serves:

| URL | Contents |
| --- | --- |
| `stemarsh.com/zenbite/photos.json` | The list the app reads: ID, caption, image links, shop link |
| `stemarsh.com/img/<id>/2400?v=…` | Full-screen copy, made from the original on first request |
| `stemarsh.com/img/<id>/400?v=…` | Thumbnail for the favorites list |

`v` is part of the original's hash, so a re-edited photo gets new links and phones don't keep
an old copy. Photo IDs come from the base file name, so favorites survive re-edits.

The old list at `piemanste.github.io/zenbite-photos/photos.json` is no longer updated. App
versions from before the switch keep showing it as it was.
