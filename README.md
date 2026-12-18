# Zenbite photos

The photo library for the Zenbite app. Every push to `main` resizes the photos and
publishes them, and the app picks up the changes the next time it opens.

## Adding and removing photos

1. Export the photo as a JPEG, **3000 px or less on the long edge**, about 85% quality.
   Don't add full-size camera files: they make the repo too big.
2. Name it after what it shows. The file name becomes the caption:
   `Noosa.jpg` shows as "Noosa". Underscores become spaces, and Finder's
   duplicate suffix is dropped (`Noosa (2).jpg` also shows as "Noosa").
3. Put it in `photos/`, then commit and push.

To remove a photo, delete it from `photos/` and push.

**Don't rename photos** once they're published: the name is how people's favorites
find the photo, so renaming one breaks those favorites.

Portrait or square photos look best. The app fills a portrait iPhone screen, so the
sides of landscape photos get cropped.

## Captions and shop links (optional)

`photo-details.json` changes the caption or adds a **Buy this print** link for any photo.
`shop` is the product's handle: the end of its URL on stemarsh.com
(`stemarsh.com/products/noosa-1159` → `noosa-1159`).

```json
{
  "Noosa.jpg": { "title": "Noosa Heads", "shop": "noosa-1159" },
  "Tea Tree Bay.jpg": { "shop": "tea-tree-bay-1171" }
}
```

## What gets published

| Path | Contents |
| --- | --- |
| `photos.json` | The list the app reads: ID, caption, image paths, shop link |
| `large/` | 2400 px copies for full-screen cards and sharing |
| `thumb/` | 400 px copies for the favorites list |

To preview locally: `npm install`, then `npm run build`, and look in `dist/`.
