// When and where the plane is during a flight, where the sun is from there,
// and what the sky looks like as a result.

const D2R = Math.PI / 180;
const HOUR = 3600e3;

// Departure and arrival times for a flight, as real moments (Date, UTC).
// Uses the "Departure time" / "Arrival time" columns from the sheet, which are
// local at each airport; tz gives each airport's IANA time zone (from the
// weather lookup) to convert them. Missing times are estimated: a late-morning
// departure by the sun at the origin, and a typical cruise speed.
export function flightTimeline(f, tz = {}) {
  const d = f.date;
  const hours = (f.distanceKm || 0) / 820 + 0.5; // typical gate-to-gate time
  const at = (clock, zone, lon) => d && clock &&
    zonedToUtc(d.getFullYear(), d.getMonth(), d.getDate() + clock.plusDays, clock.h, clock.m, zone, lon);
  let dep = at(f.depTime, tz.from, f.from.lon);
  let arr = at(f.arrTime, tz.to, f.to.lon);
  if (dep && arr) {
    // Arrival is on the departure date unless marked +1; an overnight flight
    // with no +1 lands the next day.
    while (arr <= dep) arr = new Date(arr.getTime() + 24 * HOUR);
  } else if (dep) arr = new Date(dep.getTime() + hours * HOUR);
  else if (arr) dep = new Date(arr.getTime() - hours * HOUR);
  const known = { dep: !!f.depTime, arr: !!f.arrTime };
  if (!dep) {
    const base = d || new Date();
    const solarElevenUtc = 11 - f.from.lon / 15; // 11:00 by the sun at the origin
    dep = new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()) + solarElevenUtc * HOUR);
    arr = new Date(dep.getTime() + hours * HOUR);
  }
  return { dep, arr, known, estimated: !known.dep && !known.arr };
}

// Offset of time zone `tz` from UTC at moment t (ms), in seconds. Without a
// zone, a rough one from longitude.
export function utcOffset(t, tz, lon = 0) {
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      }).formatToParts(new Date(t));
      const g = (k) => +parts.find((p) => p.type === k).value;
      return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(t / 1000) * 1000) / 1000;
    } catch { /* unknown zone: fall through */ }
  }
  return Math.round(lon / 15) * 3600;
}

// Local wall-clock time at an airport → the real moment.
function zonedToUtc(y, mo, d, h, mi, tz, lon) {
  const wall = Date.UTC(y, mo, d, h, mi);
  let t = wall - utcOffset(wall, tz, lon) * 1000;
  t = wall - utcOffset(t, tz, lon) * 1000; // second pass settles daylight-saving edges
  return new Date(t);
}

// Point along the great circle from a to b, t in 0..1.
export function routePoint(a, b, t) {
  const v = (p) => {
    const la = p.lat * D2R, lo = p.lon * D2R;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  };
  const A = v(a), B = v(b);
  const ang = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  if (ang < 1e-6) return { lat: a.lat, lon: a.lon };
  const s = Math.sin(ang), wa = Math.sin((1 - t) * ang) / s, wb = Math.sin(t * ang) / s;
  const P = A.map((x, i) => x * wa + B[i] * wb);
  return { lat: Math.asin(P[2]) / D2R, lon: Math.atan2(P[1], P[0]) / D2R };
}

// Sun elevation above the horizon in degrees (low-precision solar position,
// good to a fraction of a degree, which is plenty for sky colours).
export function sunElevation(date, lat, lon) {
  const d = date.getTime() / 86400e3 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * D2R;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 0.00000036 * d) * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lon) * D2R - ra;
  const la = lat * D2R;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) / D2R;
}

// Sky bands from the top of the screen down to the horizon, by sun elevation.
const KEYS = [
  { el: -18, stars: 1, bands: ["#03050d", "#050916", "#081025", "#0b1630", "#0f1d3a", "#14254a"] },
  { el: -9, stars: 0.6, bands: ["#070c22", "#0d1838", "#16244e", "#243566", "#3a4677", "#56557f"] },
  { el: -3, stars: 0.15, bands: ["#132555", "#26407a", "#4a5c96", "#8a6f9e", "#d98a7a", "#f4a259"] },
  { el: 3, stars: 0, bands: ["#2b5aa8", "#3f73bf", "#6893cf", "#a9b6cf", "#f2c48a", "#ffb062"] },
  { el: 14, stars: 0, bands: ["#1d4f9e", "#2b64b8", "#3f7ccd", "#5c97de", "#86b5ec", "#b6d4f6"] },
];

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// weather: { cover 0..1, dim 0..1 (rain/storm darkening), fog 0..1, flash bool }
export function skyLook(elevation, weather = {}) {
  const el = Math.round(elevation); // whole degrees: the sky steps, like the rest of the world
  let i = 0;
  while (i < KEYS.length - 1 && el > KEYS[i + 1].el) i++;
  const a = KEYS[i], b = KEYS[Math.min(i + 1, KEYS.length - 1)];
  const t = a === b ? 0 : Math.max(0, Math.min(1, (el - a.el) / (b.el - a.el)));
  const cover = weather.cover || 0, dim = weather.dim || 0, fog = weather.fog || 0;
  const bands = a.bands.map((h, k) => {
    let c = mix(hex(h), hex(b.bands[k]), t);
    const grey = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) * (1 - dim * 0.45);
    c = mix(c, [grey, grey, grey * 1.04], cover * 0.7);              // overcast washes colour out
    if (fog) c = mix(c, [176, 184, 194].map((x) => x * (el > 0 ? 1 : 0.35)), fog * (0.3 + 0.12 * k));
    if (weather.flash) c = mix(c, [235, 238, 255], 0.55);
    return toHex(c);
  });
  const stars = (a.stars + (b.stars - a.stars) * t) * (1 - cover);
  return { bands, stars };
}

// Plain-words name for the light at this elevation; rising tells sunrise from sunset.
export function lightName(elevation, rising) {
  if (elevation < -12) return "Night";
  if (elevation < -4) return rising ? "Before dawn" : "Dusk";
  if (elevation < 1) return rising ? "Sunrise" : "Sunset";
  if (elevation < 10) return "Golden hour";
  return "Daylight";
}

export function fmtClock(date, offsetSeconds) {
  const d = new Date(date.getTime() + offsetSeconds * 1000);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0"), ap = h < 12 ? "am" : "pm";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}
