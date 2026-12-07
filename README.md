# Xeneon-Widgets

Custom iCUE widgets for the Corsair XENEON EDGE.

| Widget | Description |
| --- | --- |
| [XE Player for Spotify](spotify/) | Playback controller with album art, seek, volume, shuffle and repeat, plus a queue view of the next 5 songs. Supports Small and Medium sizes |
| [XE Toolbox Pro](toolbox-pro/) | Calculator with history, currency converter (live rates), unit converter, timer and stopwatch, world clock and European energy prices. Homepage, selectable tools, favourite currencies and units, and a surface tint and fade (transparency) setting |
| [XE Sports Tracker](sports-tracker/) | F1, Badminton and Handball in one widget (replaces the former separate F1 and Badminton trackers). Switch sport manually, or let it rotate to the next enabled sport after 120 seconds without touch input. Each sport can be turned on or off in the settings |

## Install

Go to releases. Download .icuewidget file. Import in iCUE

- [XE Player for Spotify v1.0.2](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Player-for-Spotify-v1.0.2)
- [XE Sports Tracker v1.0.1](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Sports-Tracker-v1.0.1)
- [XE Toolbox Pro v1.0.0](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Toolbox-Pro-v1.0.0)

XE Player for Spotify and XE Sports Tracker check GitHub every 6 hours and show a notice in the widget when a newer release is available.

## XE Player for Spotify setup

This is an unofficial widget and is not affiliated with or endorsed by Spotify. Requires Spotify Premium. The widget talks to the Spotify Web API directly using OAuth with PKCE, so each user creates their own Spotify app.

1. Open the [setup page](https://alexkipping.github.io/Alex-Xeneon-Edge-Widgets/spotify/) and follow the steps to create a Spotify app and generate a Client ID and refresh token.
2. Import the widget in iCUE and paste the Client ID and refresh token into its settings.

The widget is based on [Cxeify](https://github.com/AlexSch95/cxeify-widget) by AlexSch95, expanded to fit my needs and wishes. Used under the MIT license (see [spotify/LICENSE](spotify/LICENSE)).

## XE Toolbox Pro

Needs no account or key. The currency converter uses live rates from er-api.com. The energy prices tool reads public day-ahead price feeds for Denmark, Sweden, Norway, Germany, Austria, the Netherlands, Finland, Spain and the UK, so only those domains are listed in the manifest permissions.

## XE Sports Tracker

Combines F1, Badminton and Handball in one widget. It replaces the earlier separate F1 Tracker and Badminton Tracker widgets, which no longer exist. A sport switcher sits at the left of the header and the active sport's own tabs at the right. After the inactivity time (default 120 s, adjustable 10 to 300 s) with no touch, click, scroll or key input, the widget moves to the next enabled sport and keeps rotating until someone interacts again. The rotation can be turned off, and it is skipped when only one sport is enabled. A disabled sport makes no network requests, so the Parse.bot API key is only used while Badminton is enabled.

All settings sit in one General group: start sport, rotation, text color, one Show switch per sport, then each sport's own settings with a sport prefix. Badminton nationality is a dropdown. The [setup page](https://alexkipping.github.io/Alex-Xeneon-Edge-Widgets/sports-tracker/) walks through creating the Parse.bot and API-Sports accounts and can test each key. See the Badminton section below for the Parse.bot key and the Handball section for the API-Sports key.

### F1

Countdown to the next race and driver and constructor championship standings. Needs no account or key.

### Badminton

Shows BWF World Tour matches for today and tomorrow with results, seeds and a nationality filter, plus a list of ongoing and upcoming tournaments. It needs a free [Parse.bot](https://parse.bot) account, because it reads BWF data through the Parse.bot BWF Badminton API.

1. Create a Parse.bot account and copy your API key.
2. Import the widget in iCUE and paste the key into the Badminton setting **Parse.bot API key**.
3. Optionally pick a nationality filter, how often the widget refreshes, and whether to turn on **Refresh optimise**.

The free Parse.bot tier includes 200 credits per month and 5 requests per minute, and each API call costs 1 credit. To stay within that, the widget caches responses and only refreshes automatically from the day before a tournament starts until its last day. Tournaments that have not started yet are fetched at most every 12 hours. The refresh button always fetches new data. The footer shows how many API calls the widget has made this month.

**Refresh optimise** cuts usage further when a nationality is selected. The widget stops refreshing while none of that country's matches are active and refreshes at each match's start time, then at the normal interval while a match is on. If no match is known, it checks again after midnight. It does nothing when the filter is set to All. Match times are read as the device's local time.

The data is scraped from bwfbadminton.com, so it is unofficial and shows no live scores.

### Handball

Shows handball matches for today and tomorrow with final results, plus a list of the competitions that have games. It reads data from [API-Sports Handball](https://api-sports.io/documentation/handball/v1), which needs a free account. Paste your key into **Handball API-Sports key**.

The free plan allows 100 requests per day. One request returns every game on a date, so a refresh costs one request for today, and tomorrow is only fetched again every 6 hours. The default refresh is every 30 minutes (adjustable from 10 to 240). Responses are cached, and automatic refreshing pauses when about 10 requests remain for the day. The refresh button can still use the rest. The footer shows the number of requests made today. There are no live scores, only the match status (green header while a match is on) and the final result.

Team logos come first from a bundled snapshot of the club list on eurohandball.com (about 890 European clubs, matched by name, men or women, and country), then from API-Sports, then from a Wikipedia infobox crest, and finally an initials badge. The snapshot is `sports-tracker/scripts/data/ehf-clubs.js`. It is not an official EHF API and was taken on 2026-11-25, so clubs that joined later fall back to the other sources, and EHF could change its logo URLs.

Optional filters: **Handball country** is a dropdown that shows every match with a team from that country (club or national team), and **Handball teams** (comma separated) matches team names (for example `Aalborg, Barcelona`). When both are set, a match must pass both. **Handball excluded tournaments** (comma separated) hides every game whose competition name contains one of the terms, in both the Matches and the Tournaments views, for example `1. Division`. Competition and team names are taken from the API as written, so spelling follows API-Sports. The free plan may limit which dates or seasons you can read, and any such message from the API is shown in the widget.

### Adding a sport

1. Create `scripts/sports/<id>.js` that wraps its code in an IIFE and ends with `Sports.register({ id, label, enabledProp, accentProp, defaultAccent, controls, start, applyProps, onShow })` (see `scripts/core.js` for what each field does).
2. In `index.html` add a `<section class="sport" id="sport-<id>">` whose first child is the sport's controls element (tabs, buttons), prefix every element id with the sport's short name, and add the script tag before `scripts/app.js`.
3. Add `styles/<id>.css` with every selector scoped under `#sport-<id>`, and link it.
4. Add the `enable<Sport>` switch, the sport's own settings (labels prefixed with the sport name) to the iCUE meta block and the General group in `index.html`, add the sport to the `startSport` values, and add the new labels to `translation.json`.
