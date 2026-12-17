# AGENTS.md

Custom iCUE widgets for the Corsair XENEON EDGE (dashboard_lcd). Each widget is a static web app (HTML, CSS, vanilla JS) that iCUE loads in a Chromium view. There is no build step, bundler, package manager or test suite. Node is not installed on this machine, so JS syntax cannot be checked with `node --check`.

## Layout

| Path | Contents |
| --- | --- |
| `xe-player-for-spotify/` | Spotify controller. Single `scripts/main.js`, `styles/main.css`, bundled fonts, LICENSE (based on Cxeify, MIT) |
| `xe-sports-tracker/` | F1, Badminton and Handball in one widget. `scripts/core.js` (`prop()`, `esc()`, `Sports` registry), `scripts/sports/*.js` (one per sport), `scripts/data/ehf-clubs.js`, `scripts/app.js` (switcher, rotation), `scripts/update.js`, per-sport CSS, `common/tools/media_viewer/` |
| `xe-toolbox-pro/` | Calculator, converters, timer, world clock, energy prices. `scripts/engine.js`, `main.js`, `tools.js` |
| `xe-weather-pro/` | Clock and weather, non-interactive. `scripts/weather.js`, `scene.js` (canvas), `app.js`, `update.js` |
| `docs/` | GitHub Pages setup pages (Spotify token generator with `callback.html`, Sports Tracker key tester) |
| `documentation/` | Per-widget reference docs (behaviour, settings, polling, release steps) |
| `*.icuewidget` (repo root) | Built packages, gitignored, attached to GitHub releases |
| `BUILD-NOTES.md` | Local-only (gitignored) packaging procedure |
| `notes.txt` | Untracked scratch to-do list |

Each widget folder has `index.html`, `manifest.json`, `translation.json`, `scripts/`, `styles/`, `resources/icon.svg`.

## Widget conventions

- Settings are declared in `index.html` with `x-icue-property` meta tags and `x-icue-groups` JSON, labelled via `translation.json`. iCUE injects each setting as a global variable. Read it with the `prop(name, fallback)` helper, which falls back to a default in a browser preview.
- Use at most 3 groups in `x-icue-groups`. A 4th or later group is cut off outside the iCUE window. Merge settings into existing groups.
- Scripts are plain classic `<script>` tags with shared globals, so load order in `index.html` matters (Weather Pro: `weather.js` first because `scene.js` and `app.js` call `Weather.moonShape()`; Sports Tracker: `core.js` before the sport files, `app.js` last).
- Sports Tracker sports register through `Sports.register({id, label, enabledProp, start, applyProps, onShow, ...})`. A new sport needs a `<section id="sport-<id>">` in `index.html`, its own JS and CSS, and a script tag before `app.js`. Disabled sports make no network requests.
- Network access is allow-listed per domain in `manifest.json` `permissions` (type `url`). Add every new domain there, and include `github.com` and `api.github.com` where the update check is used.
- Update check: all four widgets poll GitHub releases every 6 hours (`scripts/update.js`) and show notices at the bottom-right. Each `scripts/update.js` is generated from `common/update-check.js` plus the widget's `manifest.json` version by `tools/build-update-checks.ps1` (run by `tools/build-widgets.ps1`). Edit `common/update-check.js`, never the generated copies, and bump only `version` in `manifest.json`. The release tag prefix is e.g. `XE-Weather-Pro-v`.
- Respect API rate limits (Parse.bot free tier 200 credits per month, API-Sports 100 requests per day, Spotify polling). Cache responses and read the widget's doc under `documentation/` before touching polling.
- Manifest ids: `com.alex.xe-weather-pro`, `com.alex.toolbox-pro`, and so on. Changing an id makes iCUE treat the widget as new.
- Current versions: Spotify 1.0.10, Sports Tracker 1.0.7, Toolbox Pro 1.0.1, Weather Pro 1.0.4.

## Workflow rules

- Design and validate widget layouts at the XENEON EDGE viewport sizes, not arbitrary editor window sizes. Prioritize readable text and balanced spacing over showing every value; hide lower-priority items rather than making them illegible.
- Reference landscape viewports: Small 840x344, Medium 840x696, Large 1688x696, full width 2536x696. These are documented community test sizes, not an official SDK size guarantee: https://github.com/inerthel-agi/icue-edge-widgets/blob/main/tests/ui-smoke.cjs. The official SDK reference is https://docs.elgato.com/icue/widgets/. Keep layouts responsive and check the actual iCUE viewport when it differs.
- After any approved change to a widget folder, rebuild the packages in the same turn. Do not wait to be asked. Run `powershell -ExecutionPolicy Bypass -File tools\build-widgets.ps1`: it regenerates the `update.js` files, then writes all four `.icuewidget` ZIPs with the folder contents at the archive root and forward-slash entry paths. Do not use `ZipFile::CreateFromDirectory` on PowerShell 5.1 (it writes backslashes). Check the entry count and that no path contains a backslash. Output names: `XE-Player-for-Spotify`, `XE-Sports-Tracker`, `XE-Toolbox-Pro`, `XE-Weather-Pro` plus `.icuewidget`.
- Rebuilding is separate from committing, bumping `version` or publishing a release, which need an explicit request.
- Keep the canonical `.icuewidget` filename when rebuilding or copying a package. For Spotify, use `XE-Player-for-Spotify.icuewidget`; do not add suffixes such as `rebuilt`, `fixed`, or feature names.
- Keep `README.md` and the matching file in `documentation/` in step with behaviour changes. Read `documentation/xe-player-for-spotify.md` before changing the Spotify widget.
- Releases use `gh`, which is not on PATH: `C:\Program Files\GitHub CLI\gh.exe`. Tags look like `XE-Sports-Tracker-v1.0.5`. Release notes contain an intro (download plus setup link), a "What the widget does" section, then a terse one-line-per-change version list, newest first, back to 1.0.0. After a Spotify release, delete the previous release and tag (`gh release delete <tag> --yes --cleanup-tag`). Update the release links in `README.md`.
- Commit messages follow the pattern `Widget name version: short summary` (see `git log`).
