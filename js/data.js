// Loading and normalizing flight rows from a Google Sheet (or any CSV).
import { resolveAirports } from "./airports.js";

export function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

// Turn whatever Google Sheets link the user has into a CSV URL.
export function sheetToCsvUrl(input) {
  input = (input || "").trim();
  if (!input) return null;
  if (/output=csv|tqx=out:csv|\.csv(\?|$)/.test(input)) return input;
  const published = input.match(/\/spreadsheets\/d\/e\/([\w-]+)/);
  if (published) {
    const gid = (input.match(/[#&?]gid=(\d+)/) || [])[1];
    return `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=csv${gid ? `&gid=${gid}` : ""}`;
  }
  const m = input.match(/\/spreadsheets\/d\/([\w-]+)/);
  const id = m ? m[1] : /^[\w-]{20,}$/.test(input) ? input : null;
  if (!id) return input;
  const gid = (input.match(/[#&?]gid=(\d+)/) || [])[1];
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv${gid ? `&gid=${gid}` : ""}`;
}

// Header aliases: normalized header text -> field name.
const ALIASES = {
  date: ["date", "flightdate", "departuredate", "day", "when"],
  flight: ["flight", "flightnumber", "flightno", "flightnum", "number", "fltno"],
  airline: ["airline", "carrier", "operator", "airlinename"],
  from: ["from", "origin", "departure", "dep", "depart", "departureairport", "fromairport", "originairport", "source", "departurecode", "depcode", "origincode", "fromcode", "departureairportcode"],
  to: ["to", "destination", "dest", "arrival", "arr", "arrive", "arrivalairport", "toairport", "destinationairport", "arrivalcode", "arrcode", "destinationcode", "destcode", "tocode", "arrivalairportcode"],
  aircraft: ["aircraft", "plane", "aircrafttype", "type", "equipment", "airplane"],
  maker: ["manufacturer", "make", "airlinemanufacturer", "aircraftmanufacturer", "planemanufacturer"],
  model: ["model", "airlinemodel", "aircraftmodel", "planemodel"],
  reg: ["registration", "reg", "tail", "tailnumber"],
  seat: ["seat", "seatnumber"],
  cls: ["class", "cabin", "seatclass", "fareclass"],
  depTime: ["departuretime", "deptime", "departs", "departtime", "takeofftime", "std", "localdeparturetime"],
  arrTime: ["arrivaltime", "arrtime", "arrives", "landingtime", "sta", "localarrivaltime"],
  duration: ["duration", "flighttime", "time", "flightduration", "length"],
  notes: ["notes", "note", "comments", "comment", "memo"],
  fromLat: ["fromlat", "originlat", "deplat", "departurelat"],
  fromLon: ["fromlon", "fromlng", "originlon", "originlng", "deplon", "deplng", "departurelon"],
  toLat: ["tolat", "destlat", "destinationlat", "arrlat", "arrivallat"],
  toLon: ["tolon", "tolng", "destlon", "destlng", "destinationlon", "arrlon", "arrlng", "arrivallon"],
};
const LOOKUP = {};
for (const [field, names] of Object.entries(ALIASES)) for (const n of names) LOOKUP[n] = field;

const norm = (h) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

function extractCode(s) {
  s = (s || "").trim();
  const paren = s.match(/\(([A-Za-z]{3,4})\)/);
  if (paren) return paren[1].toUpperCase();
  if (/^[A-Za-z]{3,4}$/.test(s)) return s.toUpperCase();
  const any = s.match(/\b([A-Z]{3})\b/);
  return any ? any[1] : s.toUpperCase();
}

function parseDate(s) {
  s = (s || "").trim();
  if (!s) return null;
  // Google Sheets gviz sometimes returns Date(2024,2,14)
  const g = s.match(/^Date\((\d+),(\d+),(\d+)/);
  if (g) return new Date(+g[1], +g[2], +g[3]);
  // Treat bare YYYY-MM-DD as a local date, not UTC midnight.
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

// "6:45 PM", "18:45", "6:45pm", "1845", "7:10 AM +1" → { h, m, plusDays }, or null.
// Times are local at the airport.
export function parseClock(s) {
  s = (s || "").trim().toLowerCase();
  if (!s) return null;
  const plus = s.match(/\+\s*(\d)/);
  const m = s.match(/^(\d{1,2})(?::?(\d{2}))?(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (!m) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  if (m[3]) { if (h === 12) h = 0; if (m[3][0] === "p") h += 12; }
  if (h > 23 || min > 59 || (!m[2] && !m[3])) return null;
  return { h, m: min, plusDays: plus ? +plus[1] : 0 };
}

export function haversineKm(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export async function loadFlights(csvUrl) {
  const res = await fetch(csvUrl, { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not fetch the sheet (HTTP ${res.status}).`);
  const text = await res.text();
  if (/^\s*<(!doctype|html)/i.test(text))
    throw new Error("The sheet link returned a web page, not data. Check that it is shared as “Anyone with the link can view” or published to the web.");

  const rows = parseCSV(text);
  if (rows.length < 2) throw new Error("The sheet has no flight rows.");
  const header = rows[0];
  // "Departure Time (local)" counts as "Departure time".
  const fields = header.map((h) => LOOKUP[norm(h)] || LOOKUP[norm(h).replace(/local$/, "")] || null);
  if (!fields.includes("from") || !fields.includes("to"))
    throw new Error(`Couldn't find origin/destination columns. Found: ${header.join(", ")}. Name them “From” and “To”.`);

  const raw = rows.slice(1).map((r, i) => {
    const rec = { extra: {} };
    header.forEach((h, j) => {
      const v = (r[j] || "").trim();
      if (fields[j]) rec[fields[j]] = v;
      else if (v && h.trim()) rec.extra[h.trim()] = v;
      else if (v) rec.notes = rec.notes ? `${rec.notes} · ${v}` : v; // unlabeled column = notes
    });
    rec.row = i + 2;
    return rec;
  }).filter((r) => r.from && r.to);

  const codes = new Set();
  for (const r of raw) { codes.add(extractCode(r.from)); codes.add(extractCode(r.to)); }
  const airports = await resolveAirports([...codes], parseCSV);

  const warnings = [];
  const flights = raw.map((r) => {
    const end = (val, lat, lon) => {
      const code = extractCode(val);
      const a = airports[code];
      if (lat && lon && !isNaN(+lat) && !isNaN(+lon))
        return { code, name: a?.name || val, city: a?.city || val, lat: +lat, lon: +lon };
      return a ? { ...a, code } : { code, name: val, city: val, lat: null, lon: null };
    };
    const from = end(r.from, r.fromLat, r.fromLon);
    const to = end(r.to, r.toLat, r.toLon);
    const located = from.lat != null && to.lat != null;
    if (!located) warnings.push(`Row ${r.row}: unknown airport ${from.lat == null ? from.code : to.code}`);
    const date = parseDate(r.date);
    return {
      date,
      dateText: r.date || "",
      flight: r.flight || "",
      airline: r.airline || "",
      from, to, located,
      aircraft: r.aircraft || [r.maker, r.model].filter(Boolean).join(" "),
      reg: r.reg || "",
      seat: r.seat || "",
      cls: r.cls || "",
      duration: r.duration || "",
      depTime: parseClock(r.depTime),
      arrTime: parseClock(r.arrTime),
      notes: r.notes || "",
      extra: r.extra,
      distanceKm: located ? haversineKm(from, to) : null,
    };
  });

  flights.sort((a, b) => (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity));
  flights.forEach((f, i) => (f.id = i));
  return { flights, warnings };
}
