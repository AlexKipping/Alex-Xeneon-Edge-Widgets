# XE Player for Spotify: documentation

Reference for version 1.0.10 of the widget in `xe-player-for-spotify/`.

## Overview

Unofficial Spotify player and queue for the Corsair Xeneon Edge. Requires Spotify Premium. The widget calls the Spotify Web API directly from the page (no companion server) using a refresh token obtained through OAuth with PKCE. Each user creates their own Spotify app and supplies the Client ID and refresh token in the widget settings. Based on Cxeify by AlexSch95 (MIT, see `xe-player-for-spotify/LICENSE`).

- Manifest id: `com.alex.spotify`, package `XE-Player-for-Spotify.icuewidget`
- Interactive widget, Windows only, iCUE 5.47+, framework 1.4.0+
- Required iCUE plugin: `widgetbuilder.mediadataprovider:Media:1.0` (PC media fallback, off by default)
- Supported sizes: small and medium (the manifest lists no others)
- Permissions: `api.spotify.com`, `accounts.spotify.com`, `scdn.co` (cover art), `github.com` and `api.github.com` (update check)

## Files

| File | Role |
| --- | --- |
| `index.html` | Markup, iCUE property declarations (`x-icue-property` meta tags), settings groups, iCUE event hooks |
| `scripts/main.js` | Settings, token handling, Spotify API calls, polling, UI state, controls and snapshot |
| `scripts/update.js` | Generated standalone updater for the widget package |
| `../common/update-check.js` | Shared source for all widget update checks |
| `styles/main.css` | Layouts per size, split view, preview mode, bundled fonts (Oswald, Roboto 200) |
| `translation.json` | Setting labels |
| `manifest.json` | Widget metadata, version, permissions |
| `docs/xe-player-for-spotify/` | GitHub Pages setup page that creates the Client ID and refresh token (`index.html`, `callback.html`) |

The OAuth setup uses PKCE plus a per-login random `state` value, checked by the callback. The verifier and temporary authorization result stay in tab-scoped `sessionStorage`; the callback removes the authorization code from the address bar and returns the refresh token without putting it in a URL. The Client ID remains saved in the setup page for convenience; it is not a secret.

## Sizes and layouts

Layout is chosen by CSS media queries on the viewport.

| Size | Viewport | Layout |
| --- | --- | --- |
| Small | width 700-999, height <= 500 (840 x 344 tile) | Album cover, track and album info, controls, progress bar |
| Medium | width 700-999, height > 500 (about 840 x 696) | Larger album cover and controls; optional split queue |
| Other widths | below 700 or from 1000 up | "Size Not Supported" message |
| iCUE preview | about 314 x 260, class `preview-mode` | vmin-based layout |

### Split view

Setting `splitView` (default off). Applies only on the Medium size. The widget is divided into two halves, each laid out like the Small tile: the player in the top half and a numbered queue in the bottom half, with the next track highlighted. There is no standalone queue view. If there is no previous track to display, the idle screen fills the widget. PC media hides the queue and, on Medium, appears above a separate Spotify play control regardless of this setting. On Small and in the preview split view has no effect.

Implementation: `isSplit()` in `main.js` checks the setting and the window size. `updateSplitLayout()` toggles the `split` class unless the player has no track or is displaying PC media. `showState()` shows both `#player` and `#queue` in split layout, or the full player otherwise. A `resize` listener re-evaluates the layout.

## Settings

Declared in `index.html`. Two groups only, because iCUE cuts off a fourth group outside its window.

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `splitView` | switch | off | Medium size only |
| `showPcMedia` | switch | off | Show iCUE PC media when Spotify is not playing |
| `albumColors` | switch | off | Derive the background gradient from the current artwork instead of the selected background color |
| `clientId` | text | empty | Spotify app Client ID |
| `refreshToken` | text | empty | From the setup page |
| `pollingInterval` | slider 1000-10000 ms | 1000 | Interval while playing |
| `backgroundColor`, `bgTransparency` | color, slider 0-100 % | `#121212`, 0 | The selected color determines the fixed gradient and is the fallback when artwork colors are unavailable; transparency applies to the background |
| `songInfoColor`, `playBtnColor`, `prevNextColor`, `activeBtnColor`, `barFillColor` | color | white or Spotify green | |

`applySettings()` runs on every iCUE settings delivery. It re-reads the values, restyles, and restarts polling.

## Spotify API usage

All calls go through `spotifyApi()` in `main.js`, which counts requests, attaches the bearer token and handles 401 and 429.

| Endpoint | When |
| --- | --- |
| `POST accounts.spotify.com/api/token` | Refresh token grant. Cached for the token lifetime, persisted in localStorage, shared by concurrent callers |
| `GET /me/player` | Every poll. 204 means no active session |
| `GET /me/player/devices` | When `/me/player` returns 204, at most once per 60 s (result cached) |
| `GET /me/player/queue` | In split view while displaying Spotify: on track change, otherwise at most every 15 s |
| `PUT/POST /me/player/...` | Spotify controls: play, pause, next, previous, shuffle, repeat, seek; volume when shown in the idle screen |

Queue rows: up to 20 kept, five visible, the rest reachable by scrolling.

### Polling intervals

- Playing: `pollingInterval` (default 1 s) plus up to 0.5 s jitter.
- Paused or no session: fixed 5 s (5 x the base interval, so it scales up if the base interval is raised). A control click or the page coming into view triggers an immediate poll, and a control click also schedules a poll about 1.5 s later.
- Errors: after 3 consecutive failures the interval doubles up to 60 s.
- Page visibility: the widget does not stop polling while hidden. iCUE reloads the widget on page switches, so state survives through localStorage (see below).

### Rate limiting

On a 429, `handleRateLimit()` waits for `Retry-After` if present. Without it (the header is often unreadable from the widget) or on repeated 429s, it escalates 30 s, 1 m, 2 m, 4 m, up to 1 h. The streak resets after 10 minutes without a 429. The wait is stored in localStorage, so a reload does not restart requests. The error text shows the endpoint, the wait, and how many requests the widget sent in the last 60 s.

Spotify's limit applies per app (Client ID) over a rolling window of about 30 s, so other copies of the widget or other tools using the same Client ID count toward it. Several widget instances polling at once is the most likely cause of persistent 429s.

## State kept across page switches

iCUE reloads the widget on every page switch. Two localStorage keys preserve state:

- `spotify:net`: rate-limit wait and streak, last request time, cached access token and expiry. After a reload the first poll waits until 5 s have passed since the last request.
- `spotify:snapshot`: style settings, last playback, last queue and timestamp. Shown immediately on load (up to 1 hour old) so the widget never starts with "Connecting...". The first poll then replaces it.

A third key, `xeSpotifyUpdateCheck`, caches the update check result.

## UI states

`showState()` switches between `loading`, `offline` (with the last error text), `nodevice`, `noauth` (no Client ID or refresh token), `player` and `queue`. When playback is idle but a device exists, the last track is shown as paused and the play button targets that device by `device_id`. If there is no previous track, the player shows a centered idle message and music motif with the playback controls.

Now Playing shows the album name and release year when supplied by Spotify. Long titles, artist names and album names scroll when needed; with reduced motion enabled they can be swiped horizontally instead. Missing artwork uses a placeholder, and missing album details are omitted. The playing layout has a gradient background, an inset timeline and no volume slider. With album colors enabled, the gradient uses up to three distinct prominent artwork colours, preferring substantial colourful areas over neutral ones and falling back to a prominent neutral tone for monochrome artwork. The gradient also shows through the split queue. The artwork itself is not displayed in the background. If artwork is missing or cannot be read, it uses the selected background color. Progress is interpolated locally every 500 ms between polls. Split-view layout changes are applied immediately; the queue updates on the next Spotify poll.

### PC media fallback

When enabled, iCUE's Media Data Provider supplies the PC track, artist, album, artwork and playback state. Its play/pause control is the only control shown for PC media; seek, progress, shuffle, repeat and track skipping are unavailable. On Medium, PC media occupies the upper half, with a Spotify play button underneath; on Small it fills the widget. The Spotify button resumes playback on an available Spotify device, and can retry device discovery when none is available. It cannot open the Spotify app. A PC track stays visible when paused so it can be resumed. The provider does not identify the source or supply a release year, duration or progress.

Spotify continues polling in the background. A successful response reporting Spotify playback switches the display back to Spotify. When Spotify is paused or inactive, playing PC media takes over. A Spotify request failure or rate limit is shown at the bottom while PC media remains visible, and the existing retry/backoff continues; Spotify's state and priority cannot be confirmed until a request succeeds. The widget allows up to five seconds for the iCUE provider to initialize before showing an unavailable warning; an initialization event can still connect it later. PC media data is not saved in the Spotify playback snapshot.

## Update check

Every 30 minutes the widget checks whether the cached result is older than 6 hours, and if so reads the GitHub releases list and looks for tags starting with `XE-Player-for-Spotify-v`. A higher version shows an "Update available: vX.Y.Z" notice in the top right corner, linked to that Spotify widget release. A cached notice appears immediately on load.

## Setup flow (end user)

1. Open the GitHub Pages setup page, create a Spotify app, and generate a Client ID and refresh token.
2. Import the `.icuewidget` in iCUE and paste both values into the widget settings.

## Releasing

For a local rebuild without a release, run `powershell -ExecutionPolicy Bypass -File tools\build-widgets.ps1`. Keep the output named `XE-Player-for-Spotify.icuewidget`, including when copying it to `C:\Users\alex\Documents\Alex-Xeneon-Edge-Widgets`. Do not append build or feature suffixes. Rebuilding does not bump the version or publish a release.

1. Bump `version` in `manifest.json`.
2. Run `tools/build-widgets.ps1`. It regenerates the standalone updater scripts from `common/update-check.js` and each widget manifest, then creates the `.icuewidget` ZIP packages with files at the archive root.
3. Update the README install link and any feature text.
4. Commit, push, then `gh release create XE-Player-for-Spotify-vX.Y.Z` with the package attached. The tag format matters because the update check parses it.
5. Release notes: intro with download and setup link, a "What the widget does" section, then one terse line per change for every version back to 1.0.0, newest first.
6. The `.icuewidget` files are gitignored and live only as release assets. Update-check behavior is shared in `common/update-check.js`; change that source rather than editing generated `scripts/update.js` files.

## Version history

| Version | Change |
| --- | --- |
| 1.0.10 | Album-focused Now Playing and idle layouts, scrolling metadata, fixed or album-colored gradients, removal of standalone queue mode and background blur, optional PC media with a Spotify resume control on Medium |
| 1.0.9 | Larger update notice that appears from cache on load; `github.com` permission added |
| 1.0.8 | OAuth state validation and callback data moved out of the URL; updater links to the matching release |
| 1.0.7 | Split view on Medium replaces half mode (one widget instead of two); fewer API calls when idle; idle polling capped at 5 s so playback is detected quickly |
| 1.0.6 | Escalating backoff when Retry-After is missing |
| 1.0.5 | Fewer API calls when switching pages quickly; cached view not shown after an error |
| 1.0.4 | Folders and package renamed to match the widget name |
| 1.0.3 | Last view shown while the widget reloads after a page switch |
| 1.0.2 | Update notice in the widget |
| 1.0.1 | Clickable setup link in settings |
| 1.0.0 | First public release |

## Known limits

- No live push from Spotify: the display lags by up to one polling interval (about 5 s when idle) if playback starts on another device (clicking in the widget or switching to the page refreshes at once).
- Split view needs the Medium size.
- Only the next 20 queue entries are kept.
- Premium is required for the playback control endpoints.
