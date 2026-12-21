import { CONFIG } from "../config.js";
import { loadFlights, sheetToCsvUrl } from "./data.js";
import { Globe } from "./globe.js";
import { buildFacts } from "./facts.js";
import { flightTimeline, utcOffset, routePoint, sunElevation, skyLook, lightName, fmtClock } from "./sky.js";
import { loadWeather, weatherAt } from "./weather.js";

const $ = (s) => document.querySelector(s);
const STORE_KEY = "flightlog.sheetUrl";
// Browser storage can be missing or throw (private mode, sandboxed frames).
const store = {
  get() { try { return localStorage.getItem(STORE_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(STORE_KEY, v); } catch { /* not saved */ } },
};
const FACT_SECONDS = 5;
const state = { flights: [], visible: [], selected: null };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const KM_TO_MI = 0.621371;
const fmtDist = (km) => km == null ? "—" :
  CONFIG.units === "km" ? `${Math.round(km).toLocaleString()} km` : `${Math.round(km * KM_TO_MI).toLocaleString()} mi`;
const fmtDate = (f, opts = { month: "short", day: "numeric", year: "numeric" }) =>
  f.date ? f.date.toLocaleDateString(undefined, opts) : f.dateText || "Undated";

const globe = new Globe($("#globe"), $("#labels"));
globe.init();

function showStatus(msg) {
  const el = $("#status");
  el.innerHTML = msg;
  el.hidden = !msg;
}

async function load() {
  const saved = store.get();
  const url = sheetToCsvUrl(saved ?? CONFIG.sheetUrl);
  const isConfigSheet = url && url === sheetToCsvUrl(CONFIG.sheetUrl);
  showStatus("");
  try {
    let result, source;
    try {
      result = await loadFlights(url || CONFIG.sampleCsv);
      source = url ? "Live from your Google Sheet" : "Sample data · use “Connect sheet” for yours";
    } catch (e) {
      // The live sheet is unreachable here: fall back to the bundled copy of it.
      if (!isConfigSheet || !CONFIG.snapshotCsv) throw e;
      console.warn("Live sheet unavailable, using the bundled snapshot:", e);
      result = await loadFlights(CONFIG.snapshotCsv);
      source = "From a saved copy of your Google Sheet";
    }
    const { flights, warnings } = result;
    $("#source").textContent = source;
    if (warnings.length)
      showStatus(`Some flights can't be drawn:<br>${warnings.slice(0, 5).map(esc).join("<br>")}${warnings.length > 5 ? `<br>…and ${warnings.length - 5} more` : ""}`);
    setFlights(flights);
  } catch (e) {
    console.error(e);
    showStatus(`<b>Couldn't load your sheet.</b><br>${esc(e.message === "Failed to fetch" ? "The sheet couldn't be reached. Make sure it's shared as “Anyone with the link can view”." : e.message)}<br>Showing sample data instead.`);
    $("#source").textContent = "Sample data";
    setFlights((await loadFlights(CONFIG.sampleCsv)).flights);
  }
}

function setFlights(flights) {
  state.flights = flights;
  globe.setFlights(flights);
  renderStats();
  applyFilter();
  select(null);
}

function renderStats() {
  const fl = state.flights;
  const total = fl.filter((f) => f.located).reduce((s, f) => s + f.distanceKm, 0);
  const airports = new Set(fl.flatMap((f) => [f.from.code, f.to.code]));
  $("#stats").innerHTML =
    `<b>${fl.length}</b> flights · <b>${esc(fmtDist(total))}</b> · <b>${airports.size}</b> airports · <b>${(total / 40075).toFixed(1)}×</b> around Earth`;
  const sub = document.querySelector("#splash .sub");
  if (sub) sub.textContent = `${fl.length} flights · ${fmtDist(total)} flown · ${airports.size} airports`;
}

// ---- Flight list (left sidebar) ----

function applyFilter() {
  const q = $("#search").value.trim().toLowerCase();
  state.visible = !q ? state.flights : state.flights.filter((f) =>
    [f.from.code, f.to.code, f.from.city, f.to.city, f.airline, f.flight, f.aircraft, f.cls, f.notes, f.reg,
      f.date?.getFullYear(), f.dateText, ...Object.values(f.extra)]
      .some((v) => v != null && String(v).toLowerCase().includes(q)));
  renderList();
}

function renderList() {
  const list = $("#list");
  if (!state.visible.length) { list.innerHTML = `<li class="empty">No flights match.</li>`; return; }
  let year = null, html = "";
  for (const f of state.visible) {
    const y = f.date ? f.date.getFullYear() : "Undated";
    if (y !== year) { year = y; html += `<li class="year" role="presentation">${y}</li>`; }
    html += `<li class="flight${f.located ? "" : " unlocated"}${state.selected === f ? " active" : ""}" data-id="${f.id}" tabindex="0" role="option">
      <span class="route">${esc(f.from.code)}<i>→</i>${esc(f.to.code)}</span>
      <span class="date">${esc(fmtDate(f, { month: "short", day: "numeric" }))}</span>
      <span class="meta">${esc([f.airline, f.flight].filter(Boolean).join(" · ") || f.aircraft || "")}</span>
      <span class="dist">${f.located ? esc(fmtDist(f.distanceKm)) : "?"}</span>
    </li>`;
  }
  list.innerHTML = html;
}

$("#list").addEventListener("click", (e) => {
  const li = e.target.closest(".flight");
  if (li) select(state.flights[+li.dataset.id]);
});
$("#list").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(".flight")) select(state.flights[+e.target.dataset.id]);
});
$("#search").addEventListener("input", applyFilter);
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = state.visible[0]; if (first) select(first); }
  if (e.key === "Escape") e.target.blur();
});

function select(f) {
  state.selected = f;
  document.querySelectorAll(".flight").forEach((el) => el.classList.toggle("active", !!f && +el.dataset.id === f.id));
  $("#list .flight.active")?.scrollIntoView({ block: "nearest" });
  globe.select(f);
  startBubble(f);
  startAtmosphere(f);
}

function step(dir) {
  const list = state.visible.length ? state.visible : state.flights;
  if (!list.length) return;
  const i = list.indexOf(state.selected);
  select(list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length]);
}
$("#prevBtn").addEventListener("click", () => step(-1));
$("#nextBtn").addEventListener("click", () => step(1));

// ---- Fun-facts bubble that follows the plane ----

const bubble = $("#bubble");
const fx = { facts: [], i: 0, shownAt: 0, emitted: false };

function startBubble(f) {
  bubble.hidden = true;
  fx.facts = [];
  fx.flight = null;
  if (!f || !f.located) return;
  fx.facts = buildFacts(f, state.flights, { isLand: globe.isLand, fmtDist });
  fx.flight = f;
  fx.base = fx.facts.length; // time and weather facts get appended after these
  fx.i = 0;
  fx.emitted = false;
  bubble.querySelector(".b-head").textContent =
    [`${f.from.code} → ${f.to.code}`, f.flight.trim(), f.aircraft].filter(Boolean).join(" · ");
  showFact();
}

function showFact() {
  if (!fx.facts.length) return;
  bubble.querySelector(".b-fact").textContent = fx.facts[fx.i];
  bubble.querySelector(".b-count").textContent = `fact ${fx.i + 1}/${fx.facts.length}`;
  fx.shownAt = performance.now();
  bubble.classList.remove("pop");
  void bubble.offsetWidth; // restart the animation
  bubble.classList.add("pop");
}

function nextFact() {
  if (!fx.facts.length) return;
  fx.i = (fx.i + 1) % fx.facts.length;
  showFact();
}
bubble.addEventListener("click", nextFact);

globe.onFrame = () => {
  updateAtmosphere();
  if (!fx.facts.length) return;
  const p = globe.planeOnScreen();
  if (!p) { bubble.hidden = true; return; }
  if (bubble.hidden) {
    bubble.hidden = false;
    if (!fx.emitted) {
      fx.emitted = true;
      fx.shownAt = performance.now();
      bubble.classList.remove("emit");
      void bubble.offsetWidth;
      bubble.classList.add("emit");
    }
  }
  if (performance.now() - fx.shownAt > FACT_SECONDS * 1000) nextFact();

  // planeOnScreen() is relative to the globe, which sits right of the sidebar.
  const box = globe.el.getBoundingClientRect();
  const x = box.left + p.x, y = box.top + p.y;
  const w = bubble.offsetWidth, h = bubble.offsetHeight;
  const left = Math.max(box.left + 8, Math.min(box.right - w - 8, x - w / 2));
  // On narrow screens the controls span the top of the globe: stay below them.
  const minTop = innerWidth <= 700 ? $("#controls").getBoundingClientRect().bottom + 8 : box.top + 8;
  const top = Math.max(minTop, y - h - 26);
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  bubble.style.setProperty("--tail", `${Math.max(14, Math.min(w - 14, x - left))}px`);
};

// ---- Sky and weather for the flight's phase ----
//
// While a flight plays, the space behind the globe becomes the sky as seen
// from the plane: the sun's real height at that place and moment sets the
// colours, and the weather at takeoff and landing tints it and adds clouds,
// rain, snow, fog or lightning over each airport. Above the clouds (cruise)
// the sky is clear.

const sky = $("#sky"), phaseEl = $("#phase");
const scrub = $("#scrub"), scrubber = $("#scrubber");
const playBtn = $("#playBtn");
let scrubbing = false; // pointer is down on the slider
let paused = false;
const atmo = { flight: null, tl: null, tz: {}, wDep: null, wArr: null, lastQ: null };

const TAKEOFF = 0.12, LANDING = 0.88;

function startAtmosphere(f) {
  atmo.flight = f && f.located ? f : null;
  atmo.wDep = atmo.wArr = null;
  atmo.tz = {};
  atmo.lastQ = null;
  if (!atmo.flight) {
    atmo.tl = null;
    sky.hidden = phaseEl.hidden = scrub.hidden = true;
    globe.setBackdrop(false);
    return;
  }
  // First pass guesses each airport's time zone from its longitude; the
  // weather lookup returns the real zone, and the times are redone with it.
  const rough = (atmo.tl = flightTimeline(f));
  globe.setBackdrop(true);
  sky.hidden = phaseEl.hidden = scrub.hidden = false;
  scrubbing = false;
  setPaused(false);
  setScrub(0);
  scrubLabels(f);

  Promise.all([loadWeather(f.from.lat, f.from.lon, rough.dep), loadWeather(f.to.lat, f.to.lon, rough.arr)]).then(([d, a]) => {
    if (atmo.flight !== f) return; // another flight was picked meanwhile
    atmo.tz = { from: d?.timezone, to: a?.timezone };
    const tl = (atmo.tl = flightTimeline(f, atmo.tz));
    scrubLabels(f);
    atmo.wDep = weatherAt(d, tl.dep);
    atmo.wArr = weatherAt(a, tl.arr);
    const site = (ap, w) => w && { lat: ap.lat, lon: ap.lon, cover: w.cover, kind: w.kind, intensity: w.intensity };
    globe.setWeather([site(f.from, atmo.wDep), site(f.to, atmo.wArr)].filter(Boolean));
    addTimeFacts(f);
    atmo.lastQ = null;
  });
  addTimeFacts(f);
}

// ---- Scrubber: drag to move the plane along the flight ----

function setScrub(p) {
  scrubber.value = Math.round(p * 1000);
  scrubber.style.setProperty("--fill", `${p * 100}%`);
}

function scrubLabels(f) {
  const { tl, tz } = atmo;
  const end = (d, zone, ap, known) =>
    `${known ? "" : "~"}${fmtClock(d, utcOffset(d.getTime(), zone, ap.lon))} ${ap.code}`;
  scrub.querySelector(".dep").textContent = end(tl.dep, tz.from, f.from, tl.known.dep);
  scrub.querySelector(".arr").textContent = end(tl.arr, tz.to, f.to, tl.known.arr);
}

// Playback speed, remembered between visits.
const speedSel = $("#speed");
const SPEEDS = ["0.5", "1", "2"];
const savedSpeed = localStorage.getItem("flightSpeed");
if (SPEEDS.includes(savedSpeed)) speedSel.value = savedSpeed;
globe.setSpeed(+speedSel.value);
speedSel.addEventListener("change", () => {
  globe.setSpeed(+speedSel.value);
  localStorage.setItem("flightSpeed", speedSel.value);
});

// Clicking or dragging the slider pauses the flight at that spot; the
// play button carries on from wherever it is.
function setPaused(on) {
  paused = on;
  playBtn.textContent = on ? "▶" : "II";
  playBtn.title = on ? "Play" : "Pause";
  playBtn.setAttribute("aria-label", on ? "Play flight" : "Pause flight");
}

function pauseAt(p) {
  setPaused(true);
  setScrub(p);
  globe.seek(p, true);
  atmo.lastQ = null;
}

// pointerdown catches a click on the handle itself, which fires no "input".
scrubber.addEventListener("pointerdown", () => { scrubbing = true; pauseAt(scrubber.value / 1000); });
scrubber.addEventListener("input", () => pauseAt(scrubber.value / 1000));
addEventListener("pointerup", () => { scrubbing = false; });
playBtn.addEventListener("click", () => {
  const p = globe.flightProgress() ?? 0;
  if (paused) {
    setPaused(false);
    globe.seek(p >= 1 ? 0 : p, false); // at the end, play from the start
  } else pauseAt(p);
});

// Facts about when the flight left and what the weather was, once known.
function addTimeFacts(f) {
  if (fx.flight !== f) return;
  fx.facts.length = fx.base; // replace the time/weather facts added earlier
  const { tl, tz, wDep, wArr } = atmo;
  const clock = (d, zone, ap) => `${fmtClock(d, utcOffset(d.getTime(), zone, ap.lon))} local time`;
  const light = (d, ap) => {
    const el = sunElevation(d, ap.lat, ap.lon);
    return lightName(el, sunElevation(new Date(d.getTime() + 600e3), ap.lat, ap.lon) > el).toLowerCase();
  };
  const dep = clock(tl.dep, tz.from, f.from), arr = clock(tl.arr, tz.to, f.to);
  if (tl.estimated)
    fx.facts.push(`No departure time in the sheet, so this assumes about ${dep} from ${f.from.code}: ${light(tl.dep, f.from)}.`);
  else {
    fx.facts.push(`${tl.known.dep ? "Left" : "Left around"} ${f.from.code} at ${dep} (${light(tl.dep, f.from)}).`);
    fx.facts.push(`${tl.known.arr ? "Landed" : "Landed around"} at ${f.to.code} at ${arr} (${light(tl.arr, f.to)}).`);
  }
  const wx = (w, verb, ap) => w &&
    `${verb} ${ap.code}: ${w.text}, ${Math.round(w.temp)}°C, ${Math.round(w.cover * 100)}% cloud cover${w.wind >= 30 ? `, wind ${Math.round(w.wind)} km/h` : ""}.`;
  const a = wx(wDep, "Weather leaving", f.from), b = wx(wArr, "Weather arriving at", f.to);
  if (a) fx.facts.push(a);
  if (b) fx.facts.push(b);
  if (fx.i >= fx.facts.length) fx.i = 0;
  bubble.querySelector(".b-count").textContent = `fact ${fx.i + 1}/${fx.facts.length}`;
}

// Runs every frame but only does work when the world ticks (12 Hz).
function updateAtmosphere() {
  const f = atmo.flight;
  if (!f) return;
  const p = globe.flightProgress();
  if (p == null || (globe.q === atmo.lastQ && !globe.flash)) return;
  atmo.lastQ = globe.q;
  if (!scrubbing) setScrub(p);

  const { tl, wDep, wArr } = atmo;
  const now = new Date(tl.dep.getTime() + p * (tl.arr - tl.dep));
  const at = routePoint(f.from, f.to, p);
  const el = sunElevation(now, at.lat, at.lon);
  const rising = sunElevation(new Date(now.getTime() + 600e3), at.lat, at.lon) > el;

  // Near the ground the local weather colours the sky; at cruise we're above it.
  const phase = p < TAKEOFF ? "takeoff" : p > LANDING ? "landing" : "cruise";
  const w = phase === "takeoff" ? wDep : phase === "landing" ? wArr : null;
  const ground = phase === "takeoff" ? 1 - p / TAKEOFF : phase === "landing" ? (p - LANDING) / (1 - LANDING) : 0;
  const look = skyLook(el, w ? {
    cover: w.cover * ground,
    dim: (["rain", "storm", "snow", "drizzle"].includes(w.kind) ? w.intensity : 0) * ground,
    fog: w.kind === "fog" ? ground : 0,
    flash: globe.flash,
  } : { flash: false });

  sky.style.background = `linear-gradient(${look.bands.map((c, i) => `${c} ${(i * 100) / 6}% ${((i + 1) * 100) / 6}%`).join(", ")})`;
  globe.setStars(look.stars);

  const ap = phase === "landing" ? f.to : f.from;
  const zone = phase === "landing" ? atmo.tz.to : atmo.tz.from;
  // A time is a guess unless the sheet gave the one for this end of the trip.
  const guess = tl.estimated || (phase === "landing" ? !tl.known.arr : phase === "takeoff" ? !tl.known.dep : false);
  const parts = [
    phase === "takeoff" ? `Takeoff · ${f.from.code}` : phase === "landing" ? `Landing · ${f.to.code}` : "Cruising",
    phase === "cruise" ? null : `${guess ? "~" : ""}${fmtClock(now, utcOffset(now.getTime(), zone, ap.lon))} at ${ap.code}`,
    lightName(el, rising),
    w ? w.text : phase === "cruise" ? "above the clouds" : null,
  ];
  phaseEl.textContent = parts.filter(Boolean).join(" · ") + (tl.estimated ? " (time estimated)" : "");
}

// ---- Other controls ----

$("#overviewBtn").addEventListener("click", () => select(null));

const scales = [1, 2, 3, 4];
$("#pixelBtn").addEventListener("click", () => {
  const next = scales[(scales.indexOf(globe.pixelScale) + 1) % scales.length];
  globe.setPixelScale(next);
  $("#pixelBtn").textContent = `Pixels: ${next}×`;
});

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input") || $("#sheetDialog").open) return;
  if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "j") { e.preventDefault(); step(1); }
  else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "k") { e.preventDefault(); step(-1); }
  else if (e.key === " " && state.selected) { e.preventDefault(); nextFact(); }
  else if (e.key === "Escape") select(null);
});

const dialog = $("#sheetDialog");
$("#sheetBtn").addEventListener("click", () => {
  $("#sheetInput").value = store.get() ?? CONFIG.sheetUrl;
  dialog.showModal();
});
dialog.addEventListener("close", () => {
  if (dialog.returnValue === "save") { store.set($("#sheetInput").value.trim()); load(); }
  else if (dialog.returnValue === "sample") { store.set(""); load(); }
});

load();
