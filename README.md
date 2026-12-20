# Flight Log

A static site that reads your flights from a Google Sheet and draws each one on a 3D globe built from blocks.

## Run it

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. It needs to be served over HTTP; opening `index.html` directly from disk won't work.

## Connect your sheet

1. In Google Sheets, either set **Share → General access** to "Anyone with the link can view", or use **File → Share → Publish to web** and choose CSV.
2. Paste the link into `sheetUrl` in `config.js`, or use the **Connect sheet** button on the page. The button saves the link in your browser only.

Columns are matched by header name, and capitalization and spaces don't matter:

| Field    | Accepted headers (examples)                         |
|----------|-----------------------------------------------------|
| From *   | From, Origin, Departure, Dep                        |
| To *     | To, Destination, Dest, Arrival, Arr                 |
| Date     | Date, Flight Date                                   |
| Flight   | Flight, Flight Number, Flight No                    |
| Airline  | Airline, Carrier                                    |
| Aircraft | Aircraft, Plane, Type, Equipment                    |
| Seat, Class, Duration, Registration, Notes | as named           |

\* Required. Use airport codes such as `SFO`, `KSFO`, or `San Francisco (SFO)`. Columns the site doesn't recognize still appear in the flight's detail card.

Major airports are built in. Other codes are looked up in the OpenFlights database, and you can add `From Lat`/`From Lon`/`To Lat`/`To Lon` columns to set positions yourself.

## Controls

- Click a flight, or use ↑/↓ (or j/k) to step through flights. Press Esc to go back to all flights.
- Drag to orbit the globe and scroll to zoom.
- **Pixels** changes how chunky the render looks (1×–4×).

## Hosting and the saved copy

Some hosts, including Claude artifacts, block the page from fetching other sites, so it can't read the live sheet there. In that case the page falls back to `data/flights.csv`, a saved copy of your sheet, and to the bundled world map in `data/land-110m.json`. Running locally or on a normal static host (GitHub Pages, Netlify), it reads the live sheet.

To update the saved copy after editing your sheet, run the command below, then republish:

```bash
./scripts/snapshot.sh
```

## Sky and weather

While a flight plays, the sky behind the globe shows what it looked like from the plane: the sun's real position at that place and moment sets the colours (night, dawn, daylight, golden hour, sunset), and the weather at takeoff and landing greys it out and adds clouds, rain, snow, fog or lightning over each airport. At cruise the plane is above the weather, so the sky is clear. A label at the bottom of the globe names the phase, local time, light and weather.

Weather comes from [Open-Meteo](https://open-meteo.com)'s historical data, fetched by the visitor's browser (free, no key). It also supplies each airport's time zone.

For the sky to match your real flights, add two optional columns to your sheet:

- **Departure time**: local time at the departure airport, e.g. `6:45 PM` or `18:45`.
- **Arrival time**: local time at the arrival airport. Add `+1` (e.g. `7:10 AM +1`) if it landed the next day; an arrival earlier than the departure is assumed to be the next day anyway.

If only one of the two is filled in, the other is worked out from a typical flight length. Flights with neither assume a late-morning departure and are marked "time estimated".

## Deploys and browser caching

GitHub Pages lets browsers cache files for up to 10 minutes, so right after a deploy a returning visitor could otherwise get the new page with old scripts. To prevent that, `index.html` tags every CSS and JS link with `?v=<version>`, and a pre-commit hook updates the tag whenever those files change. Turn the hook on once per clone:

```bash
git config core.hooksPath .githooks
```

If you add a new file under `js/`, also add it to the import map in `index.html`; the hook stops the commit and says so if you forget. To stamp by hand, run `./scripts/stamp-version.sh`.
