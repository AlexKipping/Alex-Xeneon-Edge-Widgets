# Xeneon-Widgets

Custom iCUE widgets for the Corsair XENEON EDGE.

| Widget | Description |
| --- | --- |
| [XE Player for Spotify](xe-player-for-spotify/) | Spotify playback controller with album art and optional PC media fallback. Supports Small and Medium sizes, with an optional split view on Medium showing the Spotify queue |
| [XE Toolbox Pro](xe-toolbox-pro/) | Calculator, currency and unit converters, timer and stopwatch, world clock and European energy prices |
| [XE Sports Tracker](xe-sports-tracker/) | Upcoming games, race dates and tournaments, plus results, for F1, Badminton and Handball in one widget. Switch sport manually, or let it rotate to the next enabled sport after 120 seconds without touch input. Each sport can be turned on or off in the settings |
| [XE Weather Pro](xe-weather-pro/) | Clock and live weather (Open-Meteo, no account or key) with an animated scene behind the data: rain, snow, fog, clouds, lightning, sun, moon (with its real phase) and stars follow the real conditions. Supports Quarter and Medium sizes, display only. Each telemetry value can be turned on or off |

## Install

Go to releases. Download .icuewidget file. Import in iCUE

- [XE Player for Spotify v1.0.9](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Player-for-Spotify-v1.0.9)
- [XE Sports Tracker v1.0.7](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Sports-Tracker-v1.0.7)
- [XE Toolbox Pro v1.0.1](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Toolbox-Pro-v1.0.1)
- [XE Weather Pro v1.0.4](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Weather-Pro-v1.0.4)

All four widgets check GitHub every 6 hours and link the bottom-right update notice to that widget's matching release. Cached notices appear as soon as the widget loads.

## Build packages

Run `tools/build-widgets.ps1` to regenerate the standalone updater scripts and build all four `.icuewidget` packages in the repository root. The packages keep `manifest.json` at the archive root and use forward-slash entry paths. Update-check logic lives in `common/update-check.js`; do not edit the generated `scripts/update.js` copies. With Node.js installed, run `node tools/test-update-check.js` to check version comparison and release filtering.

## XE Player for Spotify setup

This is an unofficial widget and is not affiliated with or endorsed by Spotify. Requires Spotify Premium. The widget talks to the Spotify Web API directly using OAuth with PKCE, so each user creates their own Spotify app.

1. Open the [setup page](https://alexkipping.github.io/Alex-Xeneon-Edge-Widgets/xe-player-for-spotify/) and follow the steps to create a Spotify app and generate a Client ID and refresh token.
2. Import the widget in iCUE and paste the Client ID and refresh token into its settings.

Split view: on the Medium size, turn on **Split view** in the settings to show Now Playing in the top half and the queue in the bottom half of one widget. It has no effect on the Small size. Full details are in [documentation/xe-player-for-spotify.md](documentation/xe-player-for-spotify.md).

Now Playing shows the album cover, name and release year when available. Choose a fixed gradient color or let it follow the album artwork. Long titles, artists and albums scroll when needed. The split-view queue highlights the next track; there is no standalone queue view. On Medium, PC media appears above a control to resume Spotify.

When a Spotify device is available but there is no previous track to display, the player shows a quiet idle screen with playback controls. In split view, this screen fills the widget until a track is available.

Enable **Show PC media when Spotify is not playing** to display media reported by iCUE when Spotify is paused or inactive. Spotify takes priority when its next poll reports playback. PC media offers play/pause only; Spotify errors appear at the bottom while PC media is shown. Split view still polls Spotify's queue, and multiple widget instances can still trigger rate limits.

The **Use Album Colours for Background** setting replaces Background Blur and is off by default. With it off, the gradient uses **Background Color**; with it on, it follows the current artwork, falling back to your chosen color when artwork cannot be read. On Medium, **Play Spotify** resumes an available Spotify device without automatically pausing PC media. Small keeps the full PC-media layout.

The current source and local build are version **1.0.10**, not yet published as a release. Local builds keep the filename `XE-Player-for-Spotify.icuewidget`; rebuilding does not change the version or publish a release.

The widget is based on [Cxeify](https://github.com/AlexSch95/cxeify-widget) by AlexSch95, expanded to fit my needs and wishes. Used under the MIT license (see [xe-player-for-spotify/LICENSE](xe-player-for-spotify/LICENSE)).

## XE Toolbox Pro

Needs no account or key. The currency converter uses live rates from er-api.com. The energy prices tool reads public day-ahead price feeds for Denmark, Sweden, Norway, Germany, Austria, the Netherlands, Finland, Spain and the UK, so only those domains are listed in the manifest permissions.

Full details are in [documentation/xe-toolbox-pro.md](documentation/xe-toolbox-pro.md).

## XE Sports Tracker

Shows information about upcoming games and tournaments for F1, Badminton and Handball in one widget, with results once they are in. Switch sport by touch, or let it rotate to the next enabled sport after a period without input. Each sport can be turned on or off in the settings. A disabled sport makes no network requests.

On compact, wide layouts, match details use larger text; scroll to see more results. Match sections have space below the header at both small and medium sizes.

The [setup page](https://alexkipping.github.io/Alex-Xeneon-Edge-Widgets/xe-sports-tracker/) walks through creating the Parse.bot and API-Sports accounts and can test each key.

### F1

Countdown to the next race and driver and constructor championship standings. Needs no account or key.

### Badminton

BWF World Tour matches for today and tomorrow with results, seeds and a nationality filter, plus a list of ongoing and upcoming tournaments. It needs a free [Parse.bot](https://parse.bot) account.

1. Create a Parse.bot account and copy your API key.
2. Import the widget in iCUE and paste the key into the Badminton setting **Parse.bot API key**.

The free Parse.bot tier includes 200 credits per month and 5 requests per minute, and each API call costs 1 credit. To stay within that, the widget caches responses and only refreshes automatically from the day before a tournament starts until its last day. Tournaments that have not started yet are fetched at most every 12 hours. The refresh button always fetches new data. The footer shows how many API calls the widget has made this month.

**Refresh optimise** cuts usage further when a nationality is selected. The widget stops refreshing while none of that country's matches are active and refreshes at each match's start time, then at the normal interval while a match is on. If no match is known, it checks again after midnight. It does nothing when the filter is set to All.

Match times are converted from the venue's local time to your own time zone. If the widget cannot work out the venue's time zone, the time is left unconverted and marked "(venue time)".

The data is scraped from bwfbadminton.com, so it is unofficial and shows no live scores.

### Handball

Handball matches for today and tomorrow with final results, plus a list of the competitions that have games. It reads data from [API-Sports Handball](https://api-sports.io/documentation/handball/v1), which needs a free account. Paste your key into **Handball API-Sports key**. Optional filters for country, teams and excluded tournaments are available in the settings.

The free plan allows 100 requests per day. One request returns every game on a date, so a refresh costs one request for today, and tomorrow is only fetched again every 6 hours. Responses are cached, and automatic refreshing pauses when about 10 requests remain for the day. The refresh button can still use the rest. The footer shows the number of requests made today. There are no live scores, only the match status and the final result.

Team logos come from a bundled snapshot of the club list on eurohandball.com, then API-Sports, then Wikipedia. Crests and fallback initials use matching rounded, pale badge backgrounds for consistent contrast against the cards. It is not an official EHF API.

## XE Weather Pro

Needs no account or key. Weather comes from [Open-Meteo](https://open-meteo.com); the manifest also permits GitHub for update notices. The widget is display only and supports the Quarter and Medium sizes.

1. Import the widget in iCUE.
2. Enter your city, or `latitude,longitude`, in the **Location** setting. The default is Copenhagen.

**Clock shows the location time zone** changes the clock and date from your PC's time zone to the weather city's time zone. If both use the same time zone, the displayed time stays the same. Forecast hours always use the weather location's time zone.

The scene behind the clock follows the live conditions: cloud cover, rain, snow, fog, wind, lightning, and the sun, moon and stars at local sunrise and sunset. The moon shows the real phase for today's date, mirrored in the southern hemisphere. Use the ten **Telemetry** dropdowns to choose and order readings. Select **None** to leave a slot empty. The telemetry icons and the hourly and daily forecasts have separate switches. Animation quality, intensity and speed are adjustable, and **Weather preview**, **Time of day preview** and **Moon phase preview** show any scene without waiting for the weather. The last result is cached and shown while a refresh runs. Weather data may be delayed or unavailable.

The tile-free layout keeps the large clock as a main feature. Telemetry slots 1–5 default to Hi / Lo, Precip, UV index, Sunrise and Sunset, in that order. Slots 6–10 default to None. The dropdowns replace the old telemetry switches, so previous switch selections do not carry over. Small (840x344) places the clock, current conditions and compact telemetry on the left, with six grouped forecast hours and a compact four-day outlook on the right. Medium (840x696) keeps the clock at the top left and emphasizes an enlarged, right-aligned current temperature, with the condition description aligned with the date. The full-width Telemetry section beneath them has its own heading and divider, uses tighter spacing for one row, and wraps after five readings, with wrapped rows starting from the left. The Telemetry section, six forecast hours and a compact six-day outlook stack together at the bottom, with any free space left beneath the date instead of inside the Telemetry section. Each day's forecast is centered within its column on both sizes.

The hourly forecast starts at the next full hour and advances on the first clock tick after the weather location's hour changes. When **Precip** is selected in any telemetry slot, both forecasts show rain chances, including 0% and low probabilities; unavailable values show `--`. Daily forecasts start tomorrow and also show the weekday, condition icon and high/low. Small shows up to six selected telemetry values; medium adds rows as space permits. Fewer details or forecast hours are shown when space is insufficient, and forecasts never extend beyond the available data. Daily data comes from the same weather request, without additional polling.
