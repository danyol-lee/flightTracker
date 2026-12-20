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
