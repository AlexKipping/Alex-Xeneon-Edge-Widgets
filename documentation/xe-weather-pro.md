# XE Weather Pro: documentation

Reference for the widget in `xe-weather-pro/`. Describes behaviour as of v1.0.4.

## Overview

A clock and live weather for the Corsair Xeneon Edge, with an animated canvas scene behind the data. Cloud cover, precipitation, wind, fog, lightning, sun, moon (with its real phase) and stars follow the real conditions and the local time of day. Display only: there is no touch input.

- Manifest id: `com.alex.xe-weather-pro`, package `XE-Weather-Pro.icuewidget`
- Non-interactive widget, Windows only, iCUE 5.47+, framework 1.4.0+, device type `dashboard_lcd`, Quarter and Medium sizes
- Permissions (manifest): `open-meteo.com`, `api.open-meteo.com`, `geocoding-api.open-meteo.com`, `github.com`, `api.github.com`
- Data source: Open-Meteo forecast and geocoding APIs. No account or key

## Files

| File | Role |
| --- | --- |
| `index.html` | Markup, iCUE property declarations (`x-icue-property` meta tags), settings groups (`x-icue-groups`), script order |
| `scripts/weather.js` | `prop()` (reads iCUE settings, with a fallback for browser previews), `Weather`: geocoding, fetch, cache, `derive()` (scene values, day/night, moon phase) and `moonShape()` |
| `scripts/scene.js` | `Scene`: canvas animation (sky, stars, sun, moon, clouds, fog, rain, snow, glass droplets, lightning) |
| `scripts/app.js` | `App`: clock, SVG icons, inline telemetry, hourly and daily forecasts, layout, settings handling, refresh timers |
| `scripts/update.js` | Generated standalone updater for the widget package |
| `../common/update-check.js` | Shared source for all widget update checks |
| `styles/main.css` | Layout and styling |
| `resources/icon.svg` | Preview icon |
| `translation.json` | Setting labels |

Scripts load in the order `weather.js`, `scene.js`, `app.js`, `update.js`. `scene.js` and `app.js` call `Weather.moonShape()`, so `weather.js` must stay first.

## Settings

Declared in `index.html`. iCUE shows at most three groups reliably (a fourth group is cut off outside the iCUE window), so the settings are in three groups.

General: `city` (name or `latitude,longitude`, default Copenhagen), `unitSystem` (metric or imperial), `windUnit` (km/h, m/s, mph, knots), `use24h`, `clockLocation` (clock uses the location's time zone), `refreshMinutes` (default 15, minimum 5), and switches `showClock`, `showSeconds`, `showDate`, `showLocation`, `showIcon`, `showCondition`, `showHourly`, `showDaily`. Both forecast switches default to on and work independently.

With `clockLocation` off, the clock and date use the PC's time zone; with it on, they use the weather location's time zone. Switching has no visible effect when the two time zones currently have the same offset. Forecast hours and sunrise/sunset always use the weather location's time zone.

Telemetry: `telemetry1` through `telemetry10` are ordered dropdowns. The defaults are Hi / Lo, Precip, UV index, Sunrise, Sunset, then None for slots 6-10. Each slot offers every reading, including feels like, wind, humidity, pressure, cloud cover and visibility. None leaves no gap; if a reading is selected twice, only its first slot is used. Previous telemetry switches are replaced and their selections do not carry over. Small uses a two-column grid beneath the current temperature; medium shows up to five readings per row beneath the clock and current weather, with tighter spacing around the heading when only one row is visible. Readings have leading icons and no individual borders or backgrounds. Labels remain available to assistive technology and as tooltips; disabling `showChipIcons` displays those labels. Wind direction is shown as text beside its speed. Selecting Precip in any slot also enables rain chances in both forecasts.

The hourly forecast starts at the next full hour at all sizes. The existing one-second clock timer detects hour changes in the weather location (including fractional-hour UTC offsets) and redraws both forecasts on its first tick after the boundary, without an extra network request. Each hourly entry uses that hour's forecast conditions and its date's sunrise and sunset for the icon, including after midnight. Rain chances show every available value, including 0% and values below 5%; missing values show `--`.

The compact daily outlook shows up to four dates on small and six on medium, strictly after today in the weather location: weekday, daily condition icon, high and low, and maximum rain chance. Each forecast group and its temperatures are centered within the day's column. Resizing changes the visible count and heading without a new request. Day names are formatted from the forecast date, not the PC's time zone. Daily icons represent the day's conditions, using daytime symbols. Missing daily weather codes in an older cache show an explicit "Daily forecast unavailable" message until fresh data arrives, rather than inventing conditions. Headings reflect the actual number of available forecast hours or days.

Small (840x344) uses two columns: large clock and current weather on the left, grouped hourly and daily forecasts on the right. The clock uses 100px numbers, current temperature 80px, telemetry 24px, hourly temperatures 28px, and daily high/low values 20px. It shows the next six hours, four future days and up to six enabled telemetry values. Short intermediate viewports use the same arrangement.

Medium (840x696) anchors the clock at the top left and the enlarged current temperature at the right. A wider current-weather column accommodates the larger temperature, with its condition text right-aligned on the same baseline as the date and its icon to the left. Beneath them, the full-width Telemetry section uses the same heading and divider style as the forecasts. It shows up to five readings per row and grows to fit extra rows as space permits. A single row with fewer than five readings is centered; wrapped rows start from the left so readings line up with the columns above. The section is hidden if no readings are enabled. Icons span the label and value; labels stay visible even when icons are enabled. Telemetry, six forecast hours and six compact future days stack together at the bottom, fitting their content and keeping a consistent gap between them; any free space sits between the date and the Telemetry section. The clock uses up to 144px numbers, current temperature up to 192px, telemetry values 24px with 12px labels and 20px icons, hourly temperatures 32px, and daily high/low values 24px. Intermediate viewports shorter than 640px retain the more compact current-weather layout while still capping the hourly outlook at six. Neither layout uses individual tiles. Clock numbers adapt if seconds and AM/PM would exceed the available width. When space is insufficient, `fit()` hides trailing telemetry values before removing trailing forecast hours, preserving the daily outlook and readable text sizes.

Reference viewports: Small 840x344, Medium 840x696, Large 1688x696, full width 2536x696, cross-checked against [community XENEON test fixtures](https://github.com/inerthel-agi/icue-edge-widgets/blob/main/tests/ui-smoke.cjs). The [official iCUE SDK reference](https://docs.elgato.com/icue/widgets/specification/) documents the widget API but does not publish this size table. These dimensions are validation targets, not a reason to ignore the live viewport.

Appearance: `textColor`, `accentColor`, `backgroundColor`, `transparency`, `sceneOpacity`, `textShade`, `animQuality` (off, low, normal, high), `animIntensity` (particle density), `animSpeed` (default 60), and three previews:

| Key | Values | Effect |
| --- | --- | --- |
| `previewWeather` | `live`, clear, partly, overcast, fog, drizzle, rain, storm, thunder, snow, blizzard | Replaces the weather code, and ignores live cloud cover, precipitation and visibility |
| `previewTime` | `live`, day, night, twilight | Forces day, night or sunrise/sunset lighting |
| `previewMoon` | `live`, new, wxc, fq, wxg, full, wng, lq, wnc | Forces a moon phase. Only visible at night, so combine with the night preview |

`applyProps()` runs on every settings delivery. It re-renders from the cached data and fetches only when the location, unit system or wind unit changed.

## Data and caching

`Weather.geocode()` accepts a city name or `latitude,longitude`. City lookups use the Open-Meteo geocoding API and the last result is cached in `localStorage` (`xeWeatherPro.geo.v1`). `Weather.fetchWeather()` requests current conditions, hourly (temperature, weather code, precipitation probability, visibility, UV) and daily (weather code, high, low, sunrise, sunset, maximum rain chance) data for 7 days with `timezone=auto`: today plus the next six days. This remains one request at the existing refresh interval, not a separate daily poll. The response is cached (`xeWeatherPro.cache.v1`) and shown immediately at startup, marked offline until a refresh succeeds. A failed refresh retries after 60 seconds. `render` runs every 2 minutes to keep sunrise/sunset scene values current between refreshes, and also when the weather location's hour changes. If a cached forecast ends before the full outlook, only available future dates are shown.

## Scene

`Weather.derive()` turns the data into scene values: cloud cover, rain, snow, fog, thunder, wind, wind direction, night, twilight, `arc` (position of the sun or moon across the sky) and the moon phase. `Scene.setState()` sets them as targets and `step()` eases the current values toward them, so changes fade instead of jumping. Changing a setting does not rebuild a running scene unless the size, quality or intensity changed.

Night is whatever lies outside the location's sunrise to sunset. Twilight is the 45 minutes either side of both. The sun and moon rise along an arc between the horizon positions and fade with cloud, rain, fog and snow.

## Moon phase

The phase comes from the date alone, with no API call.

1. `moonPhase(lat, preview)` takes the days since the new moon of 6 Jan 2000 18:14 UTC, modulo the mean synodic month of 29.530589 days. This is accurate to about a day. `f` is the position in the cycle: 0 new, 0.5 full, back to 1 at the next new moon.
2. The illuminated side is right while waxing (`f < 0.5`) and left while waning in the northern hemisphere. A latitude below 0 mirrors it. The latitude is read from the Open-Meteo response, with the geocoded place as fallback.
3. `moonShape(c, s)` returns the outline of the lit area on a unit disc: the lit limb from top to bottom, then the terminator, an ellipse with x radius `|cos(2πf)|`, back to the top.
4. The scene draws a faint dark disc, then the usual moon disc with craters clipped to that outline. Clouds are rendered afterward, so they pass in front of the moon; at night their opacity is boosted and the nearby cloud layer picks up a subtle moonlit rim. The glow strength scales with the lit fraction. The night icons use the same outline as an SVG path over a faint disc.

The scene animates `moonF` as a circular value: `step()` moves it the short way round the cycle. The lit side flips at full and new moon, where the shape is symmetric, so a change between phases does not show a mirrored moon. Easing the cosine and the side separately caused exactly that jump, so do not split them again. `moonSouth` is copied without easing.

## Update notice

The shared updater reads the public GitHub release list every 6 hours and shows a bottom-right "Update available" link when a release tagged `XE-Weather-Pro-v<newer version>` exists. A cached notice appears immediately on load. The link points to that Weather widget release, and the current version comes from `manifest.json`.

## Release steps

1. Bump `version` in `manifest.json`.
2. Run `tools/build-widgets.ps1`. It regenerates the standalone updater scripts from `common/update-check.js` and each widget manifest, then creates the `.icuewidget` ZIP packages with files at the archive root.
3. Update the README install link and widget section, and this file.
4. Commit and push, then create the release `XE-Weather-Pro-v<version>` with the package attached. Notes contain "What the widget does" and a terse changelog back to 1.0.0.
5. The `.icuewidget` files are gitignored and attached to the release. Update-check behavior is shared in `common/update-check.js`; change that source rather than editing generated `scripts/update.js` files. Delete the previous release and its tag afterwards (`gh release delete <tag> --yes --cleanup-tag`), so only the newest version stays.

## Version history

- 1.0.4: tile-free layout tuned for small and medium, telemetry chosen with ten ordered dropdowns (defaults Hi / Lo, Precip, UV, Sunrise, Sunset), six-hour forecast with rain chances, four/six-day outlook, clouds hide the moon at night, cached update notice shown on load.
- 1.0.3: updater links to the matching release; removed dynamic function evaluation from the settings helper.
- 1.0.2: moon follows the real phase (scene and night icons), mirrored in the southern hemisphere, moon phase preview setting.
- 1.0.1: update notice, calmer rain, default speed 60%, no flash on setting changes.
- 1.0.0: first release.
