# XE Weather Pro: documentation

Reference for the widget in `xe-weather-pro/`. Describes behaviour as of v1.0.3.

## Overview

A clock and live weather for the Corsair Xeneon Edge, with an animated canvas scene behind the data. Cloud cover, precipitation, wind, fog, lightning, sun, moon (with its real phase) and stars follow the real conditions and the local time of day. Display only: there is no touch input.

- Manifest id: `com.alex.xe-weather-pro`, package `XE-Weather-Pro.icuewidget`
- Non-interactive widget, Windows only, iCUE 5.47+, framework 1.4.0+, device type `dashboard_lcd`, Quarter and Medium sizes
- Permissions (manifest): `open-meteo.com`, `api.open-meteo.com`, `geocoding-api.open-meteo.com`, `github.com`
- Data source: Open-Meteo forecast and geocoding APIs. No account or key

## Files

| File | Role |
| --- | --- |
| `index.html` | Markup, iCUE property declarations (`x-icue-property` meta tags), settings groups (`x-icue-groups`), script order |
| `scripts/weather.js` | `prop()` (reads iCUE settings, with a fallback for browser previews), `Weather`: geocoding, fetch, cache, `derive()` (scene values, day/night, moon phase) and `moonShape()` |
| `scripts/scene.js` | `Scene`: canvas animation (sky, stars, sun, moon, clouds, fog, rain, snow, glass droplets, lightning) |
| `scripts/app.js` | `App`: clock, SVG icons, telemetry tiles, hourly strip, layout, settings handling, refresh timers |
| `scripts/update.js` | Generated standalone updater for the widget package |
| `../common/update-check.js` | Shared source for all widget update checks |
| `styles/main.css` | Layout and styling |
| `resources/icon.svg` | Preview icon |
| `translation.json` | Setting labels |

Scripts load in the order `weather.js`, `scene.js`, `app.js`, `update.js`. `scene.js` and `app.js` call `Weather.moonShape()`, so `weather.js` must stay first.

## Settings

Declared in `index.html`. iCUE shows at most three groups reliably (a fourth group is cut off outside the iCUE window), so the settings are in three groups.

General: `city` (name or `latitude,longitude`, default Copenhagen), `unitSystem` (metric or imperial), `windUnit` (km/h, m/s, mph, knots), `use24h`, `clockLocation` (clock uses the location's time zone), `refreshMinutes` (default 15, minimum 5), and switches `showClock`, `showSeconds`, `showDate`, `showLocation`, `showIcon`, `showCondition`, `showHourly`.

Telemetry: switches for `showFeelsLike`, `showHighLow`, `showWind`, `showHumidity`, `showPressure` (off), `showPrecip`, `showCloudCover` (off), `showVisibility` (off), `showUV` (off), `showSunrise`, `showSunset`, and `showChipIcons`. When the tiles do not fit, `fit()` hides the last hourly entries and tiles until they do.

Appearance: `textColor`, `accentColor`, `backgroundColor`, `transparency`, `sceneOpacity`, `textShade`, `animQuality` (off, low, normal, high), `animIntensity` (particle density), `animSpeed` (default 60), and three previews:

| Key | Values | Effect |
| --- | --- | --- |
| `previewWeather` | `live`, clear, partly, overcast, fog, drizzle, rain, storm, thunder, snow, blizzard | Replaces the weather code, and ignores live cloud cover, precipitation and visibility |
| `previewTime` | `live`, day, night, twilight | Forces day, night or sunrise/sunset lighting |
| `previewMoon` | `live`, new, wxc, fq, wxg, full, wng, lq, wnc | Forces a moon phase. Only visible at night, so combine with the night preview |

`applyProps()` runs on every settings delivery. It re-renders from the cached data and fetches only when the location, unit system or wind unit changed.

## Data and caching

`Weather.geocode()` accepts a city name or `latitude,longitude`. City lookups use the Open-Meteo geocoding API and the last result is cached in `localStorage` (`xeWeatherPro.geo.v1`). `Weather.fetchWeather()` requests current conditions, hourly (temperature, weather code, precipitation probability, visibility, UV) and daily (high, low, sunrise, sunset) data for 3 days with `timezone=auto`. The response is cached (`xeWeatherPro.cache.v1`) and shown immediately at startup, marked offline until a refresh succeeds. A failed refresh retries after 60 seconds. `render` runs every 2 minutes so sunrise, sunset and the "Now" hour stay current between refreshes.

## Scene

`Weather.derive()` turns the data into scene values: cloud cover, rain, snow, fog, thunder, wind, wind direction, night, twilight, `arc` (position of the sun or moon across the sky) and the moon phase. `Scene.setState()` sets them as targets and `step()` eases the current values toward them, so changes fade instead of jumping. Changing a setting does not rebuild a running scene unless the size, quality or intensity changed.

Night is whatever lies outside the location's sunrise to sunset. Twilight is the 45 minutes either side of both. The sun and moon rise along an arc between the horizon positions and fade with cloud, rain, fog and snow.

## Moon phase

The phase comes from the date alone, with no API call.

1. `moonPhase(lat, preview)` takes the days since the new moon of 6 Jan 2000 18:14 UTC, modulo the mean synodic month of 29.530589 days. This is accurate to about a day. `f` is the position in the cycle: 0 new, 0.5 full, back to 1 at the next new moon.
2. The illuminated side is right while waxing (`f < 0.5`) and left while waning in the northern hemisphere. A latitude below 0 mirrors it. The latitude is read from the Open-Meteo response, with the geocoded place as fallback.
3. `moonShape(c, s)` returns the outline of the lit area on a unit disc: the lit limb from top to bottom, then the terminator, an ellipse with x radius `|cos(2πf)|`, back to the top.
4. The scene draws a faint dark disc, then the usual moon disc with craters clipped to that outline. The glow strength scales with the lit fraction. The night icons use the same outline as an SVG path over a faint disc.

The scene animates `moonF` as a circular value: `step()` moves it the short way round the cycle. The lit side flips at full and new moon, where the shape is symmetric, so a change between phases does not show a mirrored moon. Easing the cosine and the side separately caused exactly that jump, so do not split them again. `moonSouth` is copied without easing.

## Update notice

The shared updater reads the public GitHub release list every 6 hours and shows a clickable "Update available" link when a release tagged `XE-Weather-Pro-v<newer version>` exists. The link opens that Weather widget release, and the current version comes from `manifest.json`.

## Release steps

1. Bump `version` in `manifest.json`.
2. Run `tools/build-widgets.ps1`. It regenerates the standalone updater scripts from `common/update-check.js` and each widget manifest, then creates the `.icuewidget` ZIP packages with files at the archive root.
3. Update the README install link and widget section, and this file.
4. Commit and push, then create the release `XE-Weather-Pro-v<version>` with the package attached. Notes contain "What the widget does" and a terse changelog back to 1.0.0.
5. The `.icuewidget` files are gitignored and attached to the release. Update-check behavior is shared in `common/update-check.js`; change that source rather than editing generated `scripts/update.js` files. Delete the previous release and its tag afterwards (`gh release delete <tag> --yes --cleanup-tag`), so only the newest version stays.

## Version history

- 1.0.3: updater links to the matching release; removed dynamic function evaluation from the settings helper.
- 1.0.2: moon follows the real phase (scene and night icons), mirrored in the southern hemisphere, moon phase preview setting.
- 1.0.1: update notice, calmer rain, default speed 60%, no flash on setting changes.
- 1.0.0: first release.
