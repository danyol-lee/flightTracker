// Welcome splash: holds for a few seconds, then flies through a bank of
// block clouds into the globe. Click or press any key to skip ahead.
import { CONFIG } from "../config.js";

// About 7 s in all. The fly-through timings in style.css (#splash.flying)
// are matched to FLY_MS.
const HOLD_MS = 4900;   // how long the welcome card stays up
const FLY_MS = 2100;    // the cloud fly-through at the end
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const el = document.getElementById("splash");
if (el) {
  if (CONFIG.welcome) el.querySelector("h2").textContent = CONFIG.welcome;

  // Clouds for the fly-through, scattered around the centre so they rush
  // past the edges of the screen as we "fly" into them.
  const layer = el.querySelector(".fly");
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    const r = 6 + Math.random() * 30; // distance from centre, in vmin
    const c = document.createElement("div");
    c.className = "cloud";
    c.style.cssText = `--x:${(Math.cos(a) * r).toFixed(1)}vmin;--y:${(Math.sin(a) * r * 0.7).toFixed(1)}vmin;` +
      `--s:${(0.7 + Math.random() * 0.9).toFixed(2)};--d:${Math.round(Math.random() * 600)}ms`;
    layer.appendChild(c);
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.classList.add("flying");
    setTimeout(() => el.remove(), reduceMotion ? 450 : FLY_MS + 100);
  };
  const timer = setTimeout(finish, HOLD_MS);
  el.addEventListener("click", finish);
  addEventListener("keydown", finish, { once: true });
}
