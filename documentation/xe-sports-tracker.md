# XE Sports Tracker: documentation

Reference for the widget in `xe-sports-tracker/`. Describes behaviour as of v1.0.7.

## Overview

Upcoming games, race dates, tournaments and results for F1, Badminton and Handball in one iCUE widget for the Corsair Xeneon Edge. The user switches sport by touch, or the widget rotates to the next enabled sport after a period without input. Each sport can be turned off, and a disabled sport makes no network requests.

Compact, wide layouts use larger match text; lists remain scrollable.
Badminton and Handball add 1rem of space below the header before the first section label at all sizes. Above 400 CSS pixels in height, cards use 0.9rem gaps. Lists remain scrollable to reach later cards.

Handball crests and fallback initials share a 2.4rem rounded, pale badge with padding. Images keep their original colours and proportions; the light backing improves dark-crest contrast without cropping or recolouring them.

- Manifest id: `com.alex.xe-sports-tracker`, package `XE-Sports-Tracker.icuewidget`
- Interactive widget, Windows only, iCUE 5.47+, framework 1.4.0+, device type `dashboard_lcd`
- Permissions (manifest): `jolpi.ca`, `openf1.org`, `api.openf1.org`, `formula1.com`, `githubusercontent.com`, `wikipedia.org`, `wikimedia.org`, `api.parse.bot`, `api-sports.io`, `eurohandball.com`, `r.jina.ai`, `github.com`, `api.github.com`
- Data sources: F1 from Jolpica and OpenF1 (no key), Badminton from Parse.bot (key), Handball from API-Sports (key)

## Files

| File | Role |
| --- | --- |
| `index.html` | Markup, iCUE property declarations (`x-icue-property` meta tags), settings groups (`x-icue-groups`), one `<section id="sport-<id>">` per sport |
| `scripts/core.js` | `prop()` (reads iCUE settings, with a fallback for browser previews), `esc()`, and the `Sports` registry |
| `scripts/app.js` | `Shell`: sport switcher, enable/disable, inactivity rotation, per-sport background media, saved colours |
| `scripts/update.js` | Generated standalone updater for the widget package |
| `../common/update-check.js` | Shared source for all widget update checks |
| `scripts/sports/f1.js`, `badminton.js`, `handball.js` | One module per sport, each ends with `Sports.register({...})` |
| `scripts/data/` | Bundled data, for example the EHF club list used for handball logos |
| `styles/main.css`, `styles/badminton.css`, ... | Shared styles and per-sport styles (badminton rules are scoped to `#sport-badminton`) |
| `resources/` | Icon and `flags/` (country flag PNGs; Windows does not draw flag emoji) |
| `translation.json` | Setting labels |
| `docs/xe-sports-tracker/` | GitHub Pages setup page that explains and tests the Parse.bot and API-Sports keys |

Registration order of the sports is the order of the switcher and of the rotation. To add a sport: add an `enable<Sport>` switch and its settings in `index.html`, add the group, add `scripts/sports/<id>.js`, and register it. The registry contract (`id`, `label`, `enabledProp`, `accentProp`, `mediaProp`, `controls`, `start`, `applyProps`, `onShow`, `hasUpcoming`) is documented in `core.js`.

## Settings

Declared in `index.html` and grouped in `x-icue-groups`. iCUE shows at most three groups reliably (a fourth group is cut off outside the iCUE window).

General: `startSport` (F1, Badminton or Handball), `autoSwitch` (default on), `idleSeconds` (10-300 s, default 120), `skipEmptySports`, `enableF1`, `enableBadminton`, `enableHandball` (all default on). Appearance: `backgroundColor`, `transparency`, `textColor`, per-sport accent colour, background media, image opacity and brightness.

Badminton settings:

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `badmintonApiKey` | text | empty | Parse.bot API key. Without it the widget shows an error |
| `badmintonStartView` | tab buttons | `matches` | `matches` or `tournaments`. Applies only when the setting is changed |
| `badmintonNationality` | combobox | `ALL` | IOC country code. A side matches by its players' country codes |
| `badmintonPlayers` | text | empty | Comma separated name fragments, accents ignored |
| `badmintonRefreshMinutes` | slider 15-720 | 180 | Automatic refresh interval |
| `badmintonSmartRefresh` | switch | off | Refresh optimise, see below. Needs a country selected |
| `badmintonAccentColor` | color | `#4f8ef7` | |

`applyProps()` runs on every settings delivery and re-renders without fetching.

## Badminton

Implemented in `scripts/sports/badminton.js`.

### Data and credits

The widget calls a Parse.bot scraper of bwfbadminton.com (`list_tournaments`, `get_tournament_matches`). Each successful call costs 1 credit (free tier: 200 per month, 5 per minute). Everything is cached in `localStorage` under the `bt:` prefix:

- Tournament calendar per year, 30 days.
- Matches per tournament and date range, aged by the refresh interval. A tournament that has not started is refetched at most every 12 hours.
- One call covers a whole date range, not one per day. Concurrent requests for the same key share one call.
- Automatic loading pauses when no tournament is active (from the day before the first day to the last day). The refresh button forces a load.
- `showCached()` paints the last saved matches at startup, whatever their age, so a page switch in iCUE does not show "Loading".
- Credits: the `X-Credits-Remaining` response header when readable, otherwise a local monthly call tally.

### Refresh optimise

With the switch on and a country selected, `scheduleNext()` stops refreshing while none of that country's matches are active, refreshes at each match start, and uses the normal interval while one is active. With nothing known it checks again just after midnight. It bypasses the cache for these timed refreshes.

### Time zones

The API returns `match_time` as `YYYY-MM-DD HH:MM:SS` in the venue's local time, with no zone. `normMatch()` converts it to the viewer's local time so that "Today", "Tomorrow", the green active header and refresh optimise all use the viewer's clock.

1. `tournamentZone(t)` picks an IANA zone: a `timezone`, `time_zone` or `tz` field on the tournament if the API ever provides one, then a city match from `TZ_CITY` (needed for multi-zone countries such as USA, Canada, Australia, Indonesia, Malaysia), then a country match from `TZ_COUNTRY`. The text searched is the tournament's `location`, `country` and `tournament_name`. The longest country key wins.
2. `toLocalTime()` turns the venue wall-clock into a UTC instant using `Intl.DateTimeFormat` offsets (two passes to settle DST edges) and formats it in the viewer's local zone.
3. If no zone is found, the time is left as the venue's clock and the match is flagged `venueTime`. The card shows "(venue time)" after the time, and the tooltip says the venue's zone is unknown.

To support a new venue, add its city to `TZ_CITY` or its country to `TZ_COUNTRY`. The location text format of the API was not available when this was written, so the matching is a best effort. `matchUrl()` still uses the original, unconverted `match_time` for the BWF results-page day.

Because a conversion can move a match across midnight, `fetchRange()` requests yesterday to the day after tomorrow (clipped to each tournament's dates). This costs no extra credits (one call per tournament) but uses new cache keys, and `render()` filters to the viewer's today and tomorrow. `hasUpcoming()` and refresh optimise consider every loaded match that is not finished.

### UI

- Matches view: three sections, Active / Upcoming (today, always shown), Tomorrow, Results (today, newest first). Cards show the time, tournament, discipline and round, court, then one line per side with flag, seed, name and, when finished, game scores. The winner is highlighted from `winner`.
- Tournaments view: ongoing and upcoming tournaments from the cached calendar, no extra calls.
- iCUE's embedded browser cannot open links, so a click on a card or tournament copies the BWF link to the clipboard and shows a toast. Card links go to the head-to-head page when player ids are available.
- No live scores are shown. A match that is not finished and whose start time has passed is treated as active.

## Known limitations

- Badminton data is scraped and unofficial.
- Venue time zones rely on location text matching (see Time zones).
- Daylight saving is handled by `Intl`, so conversion is correct only if the browser's time zone database is current.

## Cache limits

The handball logo-verdict and Wikipedia logo caches keep the most recent 500 entries each, subject to their existing 30-day and found/missing 30-/7-day lifetimes. F1 Wikipedia thumbnails keep at most 100 entries for 7 days. Eviction affects only cached images and logo lookups; it does not remove match results or API-budget accounting.

## Update notice

The bottom-right update notice links to the matching XE Sports Tracker release. A cached notice appears immediately on load.

## Release steps

1. Bump `version` in `manifest.json`.
2. Run `tools/build-widgets.ps1`. It regenerates the standalone updater scripts from `common/update-check.js` and each widget manifest, then creates the `.icuewidget` ZIP packages with files at the archive root.
3. Update the README section and the release notes.
4. `.icuewidget` files are gitignored and attached to the GitHub release. Update-check behavior is shared in `common/update-check.js`; change that source rather than editing generated `scripts/update.js` files.

## Version history

- 1.0.7: larger text on compact wide layouts, more space below the header and between cards, pale rounded handball crest badges, larger cached update notice shown on load.
- 1.0.6: bounded image/logo caches, removed dynamic settings evaluation, and linked the update notice to the matching release.
