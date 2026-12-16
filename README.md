# Xeneon-Widgets

Custom iCUE widgets for the Corsair XENEON EDGE.

| Widget | Description |
| --- | --- |
| [XE Player for Spotify](xe-player-for-spotify/) | Playback controller with album art, seek, volume, shuffle and repeat, plus a queue view of the next 5 songs. Supports Small and Medium sizes, and an optional split view on Medium with Now Playing on top and the queue below |
| [XE Toolbox Pro](xe-toolbox-pro/) | Calculator, currency and unit converters, timer and stopwatch, world clock and European energy prices |
| [XE Sports Tracker](xe-sports-tracker/) | Upcoming games, race dates and tournaments, plus results, for F1, Badminton and Handball in one widget. Switch sport manually, or let it rotate to the next enabled sport after 120 seconds without touch input. Each sport can be turned on or off in the settings |
| [XE Weather Pro](xe-weather-pro/) | Clock and live weather (Open-Meteo, no account or key) with an animated scene behind the data: rain, snow, fog, clouds, lightning, sun, moon (with its real phase) and stars follow the real conditions. Supports Quarter and Medium sizes, display only. Each telemetry value can be turned on or off |

## Install

Go to releases. Download .icuewidget file. Import in iCUE

- [XE Player for Spotify v1.0.8](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Player-for-Spotify-v1.0.8)
- [XE Sports Tracker v1.0.6](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Sports-Tracker-v1.0.6)
- [XE Toolbox Pro v1.0.1](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Toolbox-Pro-v1.0.1)
- [XE Weather Pro v1.0.3](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Weather-Pro-v1.0.3)

XE Player for Spotify, XE Sports Tracker and XE Weather Pro check GitHub every 6 hours and link the update notice to that widget's matching release.

## Build packages

Run `tools/build-widgets.ps1` to regenerate the standalone updater scripts and build all four `.icuewidget` packages in the repository root. The packages keep `manifest.json` at the archive root and use forward-slash entry paths. Update-check logic lives in `common/update-check.js`; do not edit the generated `scripts/update.js` copies. With Node.js installed, run `node tools/test-update-check.js` to check version comparison and release filtering.

## XE Player for Spotify setup

This is an unofficial widget and is not affiliated with or endorsed by Spotify. Requires Spotify Premium. The widget talks to the Spotify Web API directly using OAuth with PKCE, so each user creates their own Spotify app.

1. Open the [setup page](https://alexkipping.github.io/Alex-Xeneon-Edge-Widgets/xe-player-for-spotify/) and follow the steps to create a Spotify app and generate a Client ID and refresh token.
2. Import the widget in iCUE and paste the Client ID and refresh token into its settings.

Split view: on the Medium size, turn on **Split view** in the settings to show Now Playing in the top half and the queue in the bottom half of one widget. It has no effect on the Small size. Full details are in [documentation/xe-player-for-spotify.md](documentation/xe-player-for-spotify.md).

The widget is based on [Cxeify](https://github.com/AlexSch95/cxeify-widget) by AlexSch95, expanded to fit my needs and wishes. Used under the MIT license (see [xe-player-for-spotify/LICENSE](xe-player-for-spotify/LICENSE)).

## XE Toolbox Pro

Needs no account or key. The currency converter uses live rates from er-api.com. The energy prices tool reads public day-ahead price feeds for Denmark, Sweden, Norway, Germany, Austria, the Netherlands, Finland, Spain and the UK, so only those domains are listed in the manifest permissions.

Full details are in [documentation/xe-toolbox-pro.md](documentation/xe-toolbox-pro.md).

## XE Sports Tracker

Shows information about upcoming games and tournaments for F1, Badminton and Handball in one widget, with results once they are in. Switch sport by touch, or let it rotate to the next enabled sport after a period without input. Each sport can be turned on or off in the settings. A disabled sport makes no network requests.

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

Team logos come from a bundled snapshot of the club list on eurohandball.com, then API-Sports, then Wikipedia. It is not an official EHF API.

## XE Weather Pro

Needs no account or key. Weather comes from [Open-Meteo](https://open-meteo.com), so only open-meteo.com (and github.com for the update notice) are listed in the manifest permissions. The widget is display only and supports the Quarter and Medium sizes.

1. Import the widget in iCUE.
2. Enter your city, or `latitude,longitude`, in the **Location** setting. The default is Copenhagen.

The scene behind the clock follows the live conditions: cloud cover, rain, snow, fog, wind, lightning, and the sun, moon and stars at local sunrise and sunset. The moon shows the real phase for today's date, mirrored in the southern hemisphere. Each telemetry value (feels like, high and low, wind, humidity, pressure, precipitation, cloud cover, visibility, UV index, sunrise and sunset) can be turned on or off, as can the telemetry icons and the hourly forecast. Animation quality, intensity and speed are adjustable, and **Weather preview**, **Time of day preview** and **Moon phase preview** show any scene without waiting for the weather. The last result is cached and shown while a refresh runs. Weather data may be delayed or unavailable.
