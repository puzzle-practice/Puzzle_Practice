# Voyage records feed

Standing voyage records as JSON for bots and other sites. Vampire Lair records with a crew size are published for crews of 1–12. Nothing on the site links to the feed.

**URL:** https://puzzle-practice.github.io/Puzzle_Practice/voyage-records.json

The build writes it from `src/voyage-records/records.json` (code in `src/voyage-records/feed.ts`), so it changes whenever new records are merged and the site redeploys. `npm run dev` serves it too, at http://localhost:5173/voyage-records.json.

## Shape

```jsonc
{
  "version": 1,                      // goes up only when a field is renamed or removed
  "generated": "2026-11-13T12:00:00.000Z",
  "sheetsFetched": "2026-11-07",     // when the record sheets were last copied
  "voyages": [{ "id": "woodhallow", "name": "Woodhallow", "chests": ["Dire chest", "Lunar locker", "Wolf box"] }, ...],
  "sources": [{ "voyage": "cursedIsles", "name": "CI Forages", "url": "https://tinyurl.com/CIForages" }, ...],
  "crewSizeRecords": [{
    "id": "woodhallow/emerald/3/chests", // voyage/ocean/crewSize/kind: the same id when the record is beaten
    "voyage": "woodhallow", "ocean": "emerald", "crewSize": 3,
    "kind": "chests",                // "score" or "chests" (tier 3 chests)
    "label": "Most dire chests",
    "value": 67,
    "date": "2026-10-29",            // or null
    "pirates": ["Jice", "Rock", "Vackert"],
    "screenshots": ["voyage-records/screenshots/woodhallow/sent/1.png"],
    "screenshotUrl": null,           // the old host, when the picture isn't on the site yet
    "source": "Jice's chatlog (emerald)"
  }],
  "otherRecords": [{
    "id": "cursedIsles/emerald/most-frays-in-one-entry/1", // ties get /2, /3...
    "voyage": "cursedIsles", "ocean": "emerald",
    "category": "Most frays in one entry",
    "crewSize": 1,                   // null where the category isn't split by crew size
    "value": "37 frays",             // text, as the sheets write it
    "date": null, "pirates": ["Jice"],
    "pirateScores": null, "everyone": null,
    "screenshots": [], "screenshotUrl": null, "videoUrl": null,
    "notes": null, "source": "CI Forages, CI Records tab"
  }],
  "emptySlots": [{
    "id": "woodhallow/emerald/most-dire-chests-in-one-th-dr/4",
    "voyage": "woodhallow", "ocean": "emerald",
    "category": "Most dire chests in one TH DR",
    "crewSize": 4, "value": null
  }]
}
```

Fields that can be missing are `null` (or `[]` for lists), never left out. Screenshot paths are relative to the feed's own URL: `new URL(path, feedUrl)` gives the full link.

## Woodhallow Treasure Haul

The feed supports four new categories:

- `Most dire chests in one TH DR`
- `Best score in one TH DR`
- `Most dire chests in one TH DR, one pirate`
- `Best score in one TH DR, one pirate`

The first two have one record per entry crew size, 1–12. The individual categories use `crewSize: null`, independent of entry size. That makes 26 slots per ocean. `pirateScores` holds each hauler's contribution to that record's metric, in the same order as `pirates`.

Claimed records use the existing `otherRecords` shape, with evidence, date and contributions. Unclaimed slots are listed in the additive `emptySlots` array with `value: null`; they do not represent standing records of zero. Filling a slot removes it from `emptySlots` and adds the same `id` to `otherRecords`. Oceans are those with Woodhallow records in the feed. Existing feed fields and version remain unchanged.

Gizmo clients with a fixed list of supported categories need to add the four TH categories to their checks. Existing forage categories retain their meaning.

## Checking for new records

Fetch the file every so often and compare by `id`: a new `id` is a new record, and the same `id` with a different `value` is a record beaten. GitHub Pages caches for about 10 minutes, so polling faster than that gains nothing.
