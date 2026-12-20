// Fun facts about a single flight, from the route geometry, your own log
// history and a little aircraft trivia.

const D2R = Math.PI / 180;

// News, songs and aircraft details gathered by scripts/enrich.py. Loaded once;
// flights picked before it arrives just skip those facts.
let ENRICH = null;
fetch("data/enrich.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => (ENRICH = j))
  .catch(() => {});

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const firstSentence = (s, max = 170) => {
  const m = s.match(/^.{40,}?[.!?](?=\s+[A-Z]|$)/);
  let out = m ? m[0] : s;
  if (out.length > max) out = out.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
  return out;
};
const WIDEBODY = /A33|A34|A35|A38|747|767|777|787/i;
const ENGINE_MAKERS = {
  "ROLLS-ROYC": "Rolls-Royce", "CFM INTL": "CFM International", "IAE": "IAE", "GE": "General Electric",
  "GENERAL ELECTRIC": "General Electric", "P&W": "Pratt & Whitney", "PRATT & WHITNEY": "Pratt & Whitney",
};
const tidyEngine = (maker, model) => {
  const mk = ENGINE_MAKERS[(maker || "").toUpperCase()] || maker || "";
  const md = (model || "").replace(/\s*SER(IES)?\.?$/i, "").replace(/^RB-211$/i, "RB211-family");
  return [mk, md].filter(Boolean).join(" ");
};
const sameCompany = (a, b) => {
  const k = (x) => (x || "").toLowerCase().replace(/\b(inc|corp|co|corporation|company|airlines?|air lines|airways|system|ab|as)\b|[^a-z]/g, "");
  return k(a) && k(b) && (k(a).includes(k(b)) || k(b).includes(k(a)));
};

// Facts from the day itself: the #1 song, headlines, what people were reading.
function dayFacts(f) {
  const day = f.date && ENRICH?.days?.[isoDay(f.date)];
  if (!day) return { song: null, news: [], mostRead: null };
  const song = day.song &&
    `#1 on the Billboard Hot 100 that week: “${day.song.title}” by ${day.song.artist}.`;
  const news = (day.news || []).slice(0, 2).map((n) => `In the news that day: ${firstSentence(n)}`);
  const reads = (day.mostRead || []).slice(0, 3);
  const mostRead = reads.length &&
    `Most-read on Wikipedia that day: ${reads.length > 1 ? reads.slice(0, -1).join(", ") + " and " + reads.at(-1) : reads[0]}.`;
  return { song, news, mostRead };
}

// Facts about the airframe itself, from its registration.
function aircraftFacts(f, all) {
  const out = [];
  const reg = (f.reg || "").toUpperCase().trim();
  const a = reg && ENRICH?.aircraft?.[reg];
  const type = (f.aircraft || a?.model || "").trim();
  if (a && f.date) {
    const since = a.airworthy ? new Date(a.airworthy) : a.built ? new Date(+a.built, 6, 1) : null;
    if (since && !isNaN(since)) {
      const days = (f.date - since) / 864e5;
      const years = days / 365.25;
      const when = since.toLocaleDateString(undefined, { month: "short", year: "numeric" });
      if (days < 0) out.push(`This plane's current registration dates from ${when}, after your flight.`);
      else if (years < 1) {
        const months = Math.max(1, Math.round(days / 30.4));
        out.push(`Practically brand new: this plane entered service in ${when}, just ${months} month${months > 1 ? "s" : ""} before your flight.`);
      } else {
        out.push(`This plane was about ${Math.round(years)} years old on your flight. It entered service in ${when}.`);
      }
      if (days > 20) {
        const perDay = WIDEBODY.test(type) ? 1.6 : 4.5;
        const est = days * perDay;
        const round = est < 1000 ? Math.round(est / 50) * 50 : est < 10000 ? Math.round(est / 500) * 500 : Math.round(est / 1000) * 1000;
        out.push(`Rough estimate: it had flown about ${round.toLocaleString()} flights by then, at a typical ${perDay} a day for a ${WIDEBODY.test(type) ? "widebody" : "narrowbody"}.`);
      }
    }
    if (a.serial) out.push(`Built by ${a.maker ? a.maker.replace(/\s+S A S$/i, "").replace(/^(\w)(\w*)$/, (m, x, y) => x + y.toLowerCase()) : "its maker"} as serial number ${a.serial}.`);
    const engine = tidyEngine(a.engineMaker, a.engineModel);
    if (engine) out.push(`Powered by ${engine} engines.`);
    if (a.owner && f.airline && !sameCompany(a.owner, f.airline))
      out.push(`It's registered to ${a.owner}, not ${f.airline.trim()}: airlines often lease or borrow planes.`);
  }
  const repeats = reg ? all.filter((x) => (x.reg || "").toUpperCase().trim() === reg).length : 0;
  if (repeats > 1) out.push(`You've flown on this exact plane (${reg}) ${repeats} times.`);
  return out;
}
const EARTH_KM = 40075;

const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

function parseHours(s) {
  s = (s || "").toLowerCase();
  let m = s.match(/(\d+(?:\.\d+)?)\s*h(?:\D*(\d+)\s*m)?/);
  if (m) return +m[1] + (m[2] ? +m[2] / 60 : 0);
  m = s.match(/^(\d+):(\d{2})/);
  if (m) return +m[1] + +m[2] / 60;
  m = s.match(/(\d+)\s*m/);
  return m ? +m[1] / 60 : null;
}

// Sample the great-circle route between two airports.
function sampleRoute(a, b, n = 240) {
  const v = (lat, lon) => [Math.cos(lat * D2R) * Math.cos(lon * D2R), Math.cos(lat * D2R) * Math.sin(lon * D2R), Math.sin(lat * D2R)];
  const pa = v(a.lat, a.lon), pb = v(b.lat, b.lon);
  const ang = Math.acos(Math.min(1, Math.max(-1, pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2])));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ka = ang < 1e-6 ? 1 - t : Math.sin((1 - t) * ang) / Math.sin(ang);
    const kb = ang < 1e-6 ? t : Math.sin(t * ang) / Math.sin(ang);
    const x = ka * pa[0] + kb * pb[0], y = ka * pa[1] + kb * pb[1], z = ka * pa[2] + kb * pb[2];
    const r = Math.hypot(x, y, z);
    out.push({ lat: Math.asin(z / r) / D2R, lon: Math.atan2(y, x) / D2R });
  }
  return out;
}

const REG_PREFIX = [
  ["N", "the United States"], ["C-", "Canada"], ["XA", "Mexico"], ["G-", "the United Kingdom"], ["EI", "Ireland"],
  ["F-", "France"], ["D-", "Germany"], ["PH", "the Netherlands"], ["OO", "Belgium"], ["HB", "Switzerland"],
  ["OE", "Austria"], ["EC", "Spain"], ["CS", "Portugal"], ["I-", "Italy"], ["LN", "Norway"], ["SE", "Sweden"],
  ["OY", "Denmark"], ["OH", "Finland"], ["TF", "Iceland"], ["TC", "Türkiye"], ["A6", "the UAE"], ["A7", "Qatar"],
  ["JA", "Japan"], ["HL", "South Korea"], ["9V", "Singapore"], ["VH", "Australia"], ["ZK", "New Zealand"],
  ["B-", "China, Hong Kong or Taiwan"], ["VT", "India"], ["PR", "Brazil"], ["PP", "Brazil"],
];

const AIRCRAFT = [
  [/A380/i, "The A380 is the largest passenger airliner ever built."],
  [/A350/i, "The A350's fuselage and wings are mostly carbon-fiber composite."],
  [/A330/i, "The A330 shares its wing and nearly the same cockpit with the four-engine A340."],
  [/A321.*(neo|NX)/i, "“neo” stands for New Engine Option: the A321neo burns noticeably less fuel than the original."],
  [/A321/i, "The A321 is the longest member of Airbus's A320 family."],
  [/A32[019]/i, "The A320 introduced digital fly-by-wire controls to airliners."],
  [/787/, "About half of the 787's structure by weight is composite, not aluminum."],
  [/777/, "The 777 was Boeing's first airliner designed entirely on computer."],
  [/767/, "The 767 was the first twinjet widely used to fly across the Atlantic."],
  [/757/, "Boeing stopped building the 757 in 2004, but it still flies long, thin routes."],
  [/747/, "The 747's hump was designed so the nose could open for cargo."],
  [/737.*MAX|737-[789]\b|MAX/i, "The 737 first flew in 1967. The MAX is its fourth generation."],
  [/737/, "The 737 first flew in 1967 and is still being built today."],
  [/E1[79]5|Embraer|ERJ/i, "Embraer, which builds the E-Jets, is based in Brazil."],
  [/CRJ/i, "The CRJ family grew out of a business jet, the Challenger."],
];

function seatFact(seat, aircraft) {
  const m = (seat || "").toUpperCase().match(/^(\d+)\s*([A-K])$/);
  if (!m) return null;
  const [, row, letter] = m;
  const narrow = /A32|A31|737|757|MAX|E1\d\d|CRJ/i.test(aircraft || "");
  const wide = /A33|A34|A35|A38|747|767|777|787/i.test(aircraft || "");
  let where = null;
  if (letter === "A" || (narrow && letter === "F") || (wide && (letter === "K" || letter === "L"))) where = "a window seat";
  else if (narrow && (letter === "C" || letter === "D")) where = "an aisle seat";
  else if (narrow && (letter === "B" || letter === "E")) where = "a middle seat. Hope you got the armrest";
  const front = +row <= 3 ? " Right up front." : "";
  return where ? `Seat ${row}${letter} was ${where}.${front}` : front ? `Seat ${row}${letter}.${front}` : null;
}

export function buildFacts(f, all, { isLand, fmtDist }) {
  const facts = [];
  const push = (t) => t && facts.push(t);
  const km = f.distanceKm;

  if (f.notes) push(`“${f.notes}”`);
  const day = dayFacts(f);
  const plane = aircraftFacts(f, all);
  push(day.song);
  push(day.news[0]);
  push(plane.shift());

  // Distance.
  const pct = (km / EARTH_KM) * 100;
  push(`${fmtDist(km)} point to point, about ${pct < 1 ? pct.toFixed(1) : Math.round(pct)}% of the way around the Earth.`);

  push(day.news[1]);
  push(plane.shift());

  // Time and speed.
  const hrs = parseHours(f.duration);
  if (hrs && hrs > 0.3) {
    const kmh = km / hrs;
    push(`Averaged about ${fmtDist(kmh)}/h gate to gate, including taxiing.`);
  } else {
    const est = km / 820 + 0.5;
    push(`At a typical cruise speed, that's about ${Math.floor(est)}h ${String(Math.round((est % 1) * 60)).padStart(2, "0")}m in the air.`);
  }

  // Route geometry.
  const pts = sampleRoute(f.from, f.to);
  let dLon = Math.abs(f.to.lon - f.from.lon);
  if (dLon > 180) dLon = 360 - dLon;
  const zones = Math.round(dLon / 15);
  if (zones >= 2) push(`Spans about ${zones} time zones' worth of longitude.`);

  const maxLat = Math.max(...pts.map((p) => p.lat)), minLat = Math.min(...pts.map((p) => p.lat));
  const endMax = Math.max(f.from.lat, f.to.lat), endMin = Math.min(f.from.lat, f.to.lat);
  if (maxLat - endMax > 3)
    push(`The shortest path bends north to ${Math.round(maxLat)}°N. That's why it curves on a flat map.`);
  else if (endMin - minLat > 3)
    push(`The shortest path dips south to ${Math.round(Math.abs(minLat))}°${minLat < 0 ? "S" : "N"} on its way.`);

  const crosses = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (Math.sign(a.lat) !== Math.sign(b.lat)) crosses.push("the equator");
    if (Math.abs(a.lon - b.lon) > 180) crosses.push("the International Date Line");
    else if (Math.sign(a.lon) !== Math.sign(b.lon) && Math.abs(a.lon) < 90) crosses.push("the Prime Meridian");
    if ((a.lat - 66.56) * (b.lat - 66.56) < 0) crosses.push("the Arctic Circle");
  }
  const uniq = [...new Set(crosses)];
  if (uniq.length) push(`Crosses ${uniq.join(" and ")}.`);

  if (isLand) {
    const water = pts.filter((p) => !isLand(p.lat, p.lon)).length / pts.length;
    if (water > 0.6) push(`About ${Math.round(water * 100)}% of the route is over open water.`);
    else if (water < 0.15) push(`Almost all land below: only about ${Math.round(water * 100)}% of the route is over water.`);
    else push(`Roughly ${Math.round((1 - water) * 100)}% land and ${Math.round(water * 100)}% water below.`);
  }

  push(day.mostRead);
  plane.forEach(push);

  // Your own history (log order is newest first; walk it oldest first).
  const chrono = [...all].filter((x) => x.date).sort((a, b) => a.date - b.date);
  const idx = chrono.indexOf(f);
  if (idx >= 0) {
    push(`Your ${ordinal(idx + 1)} flight in the log.`);
    const year = f.date.getFullYear();
    const yearN = chrono.slice(0, idx + 1).filter((x) => x.date.getFullYear() === year).length;
    if (yearN > 1) push(`Your ${ordinal(yearN)} flight of ${year}.`);
    if (!chrono.slice(0, idx).some((x) => x.to.code === f.to.code || x.from.code === f.to.code))
      push(`Your first time at ${f.to.code} in the log${f.to.city ? ` (${f.to.city})` : ""}.`);
    if (f.airline) {
      const n = chrono.slice(0, idx + 1).filter((x) => x.airline.trim() === f.airline.trim()).length;
      if (n > 1) push(`Your ${ordinal(n)} flight with ${f.airline.trim()}.`);
    }
  }
  const pair = all.filter((x) => [x.from.code, x.to.code].sort().join() === [f.from.code, f.to.code].sort().join()).length;
  if (pair > 1) push(`You've flown between ${f.from.code} and ${f.to.code} ${pair} times.`);

  if (f.date) {
    const day = f.date.toLocaleDateString(undefined, { weekday: "long" });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((today - f.date) / 864e5);
    const when = diff === 0 ? "That's today!" : diff > 0 ? `${diff.toLocaleString()} days ago.` : `In ${(-diff).toLocaleString()} days.`;
    push(`Flown on a ${day}. ${when}`);
  }

  // Aircraft, registration, seat.
  const trivia = AIRCRAFT.find(([re]) => re.test(f.aircraft || ""));
  if (trivia) push(trivia[1]);
  if (f.reg) {
    const reg = f.reg.toUpperCase().trim();
    const hit = REG_PREFIX.find(([p]) => reg.startsWith(p));
    push(`Tail number ${reg}${hit ? `. The ${hit[0].replace("-", "")} prefix means it's registered in ${hit[1]}` : ""}.`);
  }
  push(seatFact(f.seat, f.aircraft));
  if (/\//.test(f.flight)) push(`Sold under more than one flight number (${f.flight.trim()}): a codeshare.`);
  const callsign = Object.entries(f.extra || {}).find(([k]) => /call\s*sign/i.test(k));
  if (callsign) push(`On the radio, air traffic control called it ${callsign[1]}.`);

  return facts;
}
