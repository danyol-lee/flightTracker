import { CONFIG } from "../config.js";
import { loadFlights, sheetToCsvUrl } from "./data.js";
import { Globe } from "./globe.js";
import { buildFacts } from "./facts.js";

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
}

// ---- Flight menu (top right) ----

const menu = $("#menu"), menuBtn = $("#menuBtn");
function openMenu(open) {
  menu.hidden = !open;
  menuBtn.setAttribute("aria-expanded", open);
  if (open) {
    $("#search").focus();
    $("#list .flight.active")?.scrollIntoView({ block: "nearest" });
  }
}
menuBtn.addEventListener("click", () => openMenu(menu.hidden));
document.addEventListener("pointerdown", (e) => {
  if (!menu.hidden && !e.target.closest("#picker")) openMenu(false);
});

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
  if (li) { select(state.flights[+li.dataset.id]); openMenu(false); }
});
$("#list").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(".flight")) { select(state.flights[+e.target.dataset.id]); openMenu(false); }
});
$("#search").addEventListener("input", applyFilter);
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = state.visible[0]; if (first) { select(first); openMenu(false); } }
  if (e.key === "Escape") openMenu(false);
});

function select(f) {
  state.selected = f;
  document.querySelectorAll(".flight").forEach((el) => el.classList.toggle("active", !!f && +el.dataset.id === f.id));
  $("#menuLabel").textContent = f
    ? `${f.from.code} → ${f.to.code} · ${fmtDate(f, { month: "short", day: "numeric", year: "numeric" })}`
    : `All ${state.flights.length} flights`;
  globe.select(f);
  startBubble(f);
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
  if (!f || !f.located) return;
  fx.facts = buildFacts(f, state.flights, { isLand: globe.isLand, fmtDist });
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

  const w = bubble.offsetWidth, h = bubble.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - w - 8, p.x - w / 2));
  const top = Math.max(8, p.y - h - 26);
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  bubble.style.setProperty("--tail", `${Math.max(14, Math.min(w - 14, p.x - left))}px`);
};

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
  else if (e.key === "Escape") { if (!menu.hidden) openMenu(false); else select(null); }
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
