# XE Toolbox Pro: documentation

Reference for the widget in `xe-toolbox-pro/`. Describes behaviour as of v1.0.1.

## Overview

XE Toolbox Pro combines a calculator, currency and unit converters, timer and stopwatch, world clock, and European day-ahead energy prices in one interactive iCUE widget.

- Manifest id: `com.alex.toolbox-pro`, package `XE-Toolbox-Pro.icuewidget`
- Interactive widget, Windows only, iCUE 5.47+, framework 1.4.0+, device type `dashboard_lcd`
- No account or API key is required
- Permissions (manifest): `er-api.com`, `elprisenligenu.dk`, `elprisetjustnu.se`, `hvakosterstrommen.no`, `awattar.de`, `awattar.at`, `energyzero.nl`, `spot-hinta.fi`, `apidatos.ree.es`, `octopus.energy`

## Install

Download `XE-Toolbox-Pro.icuewidget` from the [XE Toolbox Pro release](https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Toolbox-Pro-v1.0.1), import it in iCUE, and add the widget to the XENEON EDGE dashboard. Open the home page to choose a tool, or use the tab bar to switch tools.

## Tools

### Calculator

Supports addition, subtraction, multiplication, division, parentheses and percent, with an `Ans` key and a calculation history. The numpad can be set to **On**, **Symbols only**, or **Off**. When keyboard input is enabled, the calculator accepts keyboard input as well as touch.

### Currency converter

Enter an amount, then choose currencies for either side; the other amount updates using live exchange rates from [ExchangeRate-API](https://www.exchangerate-api.com/). Currency names follow the selected language or the PC locale. Use the swap control to reverse the pair, and the star to manage favourites. The refresh button requests current rates.

Rates are fetched when the widget starts and checked hourly. A saved response is reused for up to six hours; if a refresh fails, the last available rates remain visible as stale data. If rates have never loaded, the converter shows an unavailable state until a refresh succeeds.

### Unit converter

Converts between units in Length, Mass, Temperature, Volume, Area, Speed, Time, Data, Pressure and Energy. Choose the units from either side; the amount on the other side updates immediately. Unit conversion is calculated locally and does not need a network connection.

### Timer and stopwatch

The timer accepts digits in `HHMMSS` order, with leading zeroes omitted (for example, entering `500` sets five minutes). Presets are available for one minute through one hour. Start, pause, resume or reset the timer; when it finishes while the widget is open, it sounds an alert. The stopwatch supports start, pause and lap recording.

Timer and stopwatch state is saved locally in the widget, so it can be restored when the widget is reopened. If a timer expires while the widget is closed, it is shown as finished when reopened but does not sound an alarm.

### World clock

Displays up to four clocks in smaller layouts and up to eight in Medium and larger layouts. The first four default to local time, London, New York and Tokyo; the remaining slots start turned off. Choose from the built-in city/time-zone list, select 12- or 24-hour time, and choose a language for dates and number/currency names. The local time zone can use the PC setting or a selected zone.

### Energy prices

Shows day-ahead electricity prices for the selected area, with a chart for today and tomorrow, current price, daily low/average/high, and estimated appliance energy costs when an hour is selected. A price area's feed is selected from these public sources:

| Area | Source |
| --- | --- |
| Denmark | [elprisenligenu.dk](https://elprisenligenu.dk/) |
| Sweden | [elprisetjustnu.se](https://elprisetjustnu.se/) |
| Norway | [hvakosterstrommen.no](https://www.hvakosterstrommen.no/) |
| Germany and Austria | [aWATTar](https://www.awattar.com/) |
| Netherlands | [EnergyZero](https://www.energyzero.nl/) |
| Finland | [spot-hinta.fi](https://spot-hinta.fi/) |
| Spain | [REE](https://www.ree.es/en) |
| United Kingdom | [Octopus Agile](https://octopus.energy/) retail tariff |

Available areas include Danish DK1/DK2, Norwegian NO1–NO5, Swedish SE1–SE4, and the Octopus Agile regions shown in iCUE settings. Set the display currency to the area's currency, the PC region's currency, or one of the listed currencies. Non-area currencies use the exchange-rate service. The VAT setting adds 0–30% to the displayed price; it is 0% by default.

Prices are cached locally by area and refreshed when the saved data is more than 30 minutes old while Energy is open. Use the refresh button to request current data. Tomorrow's prices may not be published yet; the widget shows that day when the source provides it. If a request fails, previously cached prices remain available and are marked stale.

Appliance cost estimates use typical energy amounts (for example, one washing-machine load or one hour of PC use) multiplied by the selected hour's price. They are estimates of energy cost only, not a complete electricity bill; network charges, standing charges and other taxes are not included.

## Settings

Settings are declared in `index.html` in the General group.

- **Start tab** selects the first tool shown.
- **Show Calculator/Currency/Units/Timer/World clock/Energy prices** controls which tools are available. The homepage title can also be hidden.
- **Return to homepage after inactivity** is enabled by default; the delay is adjustable from 5 to 300 seconds (default 30). Running or ringing timers and a running stopwatch keep the widget on the Timer tab.
- **Calculator: numpad mode** controls whether the numeric keypad is shown; **Keyboard input** enables or disables physical keyboard input.
- **Clock: 24-hour format**, the eight city/time-zone slots, **Local time zone**, and **Language for dates, numbers and currency names** configure the world clock and formatting.
- **Energy: price area**, **currency**, and **add VAT to the price** configure the energy view.
- **Surface tint**, **Surface fade**, **Button and panel opacity**, **Text color** and **Accent color** control appearance. Surface fade can make the background transparent.

## Data, cache and connectivity

Currency rates and energy prices are fetched directly by the widget and cached in its local browser storage. The currency converter uses `https://open.er-api.com/v6/latest/USD`; its manifest permission is the parent domain `er-api.com`. Energy source domains are listed in the manifest. Calculator and unit conversions work offline; live currency rates and energy prices require a network connection.

The widget checks GitHub releases every six hours and shows “Update available: v…” in the bottom-right corner when a newer XE Toolbox Pro release exists. The notice links to the matching GitHub release. The result is cached locally, and failed checks retry after a short delay.

## Files

| File | Role |
| --- | --- |
| `index.html` | Markup, iCUE settings declarations and script order |
| `scripts/engine.js` | Calculator expression parsing, number formatting and unit conversion |
| `scripts/main.js` | Calculator, currency and unit converter UI, navigation, settings and rate loading |
| `scripts/tools.js` | Timer, stopwatch, world clock and energy prices |
| `scripts/update.js` | Generated GitHub release update checker |
| `styles/main.css`, `styles/tools.css` | Shared and tool-specific layout and styling |
| `resources/icon.svg` | iCUE preview icon |
| `translation.json` | iCUE setting labels |
| `manifest.json` | Package metadata, supported device and network permissions |

## Release steps

1. Bump `version` in `xe-toolbox-pro/manifest.json`.
2. Run `tools/build-widgets.ps1` to build all `.icuewidget` packages in the repository root.
3. Update the README install link and this file if the widget's behaviour or requirements changed.
4. Create the `XE-Toolbox-Pro-v<version>` release and attach `XE-Toolbox-Pro.icuewidget`.

## Version history

- 1.0.1: removed dynamic function evaluation from the iCUE settings helper.
- 1.0.0: first release.
