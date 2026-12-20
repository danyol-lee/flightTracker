// Historical weather at an airport, from Open-Meteo (free, no key).
// Recent dates come from its forecast API, older ones from its archive.

const HOURLY = "weather_code,cloud_cover,temperature_2m,precipitation,wind_speed_10m";
const cache = new Map();
const day = (d) => d.toISOString().slice(0, 10);

// Hourly weather around `date` at lat/lon. Resolves to null if unavailable.
export function loadWeather(lat, lon, date) {
  const start = day(new Date(date.getTime() - 86400e3)), end = day(new Date(date.getTime() + 86400e3));
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${start}`;
  if (!cache.has(key)) {
    const ageDays = (Date.now() - date.getTime()) / 86400e3;
    const base = ageDays > 80 ? "https://archive-api.open-meteo.com/v1/archive" : "https://api.open-meteo.com/v1/forecast";
    const url = `${base}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=${start}&end_date=${end}` +
      `&hourly=${HOURLY}&timezone=auto&timeformat=unixtime`;
    cache.set(key, fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.hourly?.time?.length ? j : null))
      .catch(() => null));
  }
  return cache.get(key);
}

// The hour nearest `date` from a loadWeather() result.
export function weatherAt(data, date) {
  if (!data) return null;
  const h = data.hourly, t = date.getTime() / 1000;
  let best = 0;
  h.time.forEach((x, i) => { if (Math.abs(x - t) < Math.abs(h.time[best] - t)) best = i; });
  if (h.weather_code[best] == null) return null;
  const code = h.weather_code[best];
  return {
    code,
    ...describe(code),
    cover: (h.cloud_cover[best] ?? 0) / 100,
    temp: h.temperature_2m[best],
    precip: h.precipitation[best] ?? 0,
    wind: h.wind_speed_10m[best],
  };
}

// WMO weather codes → words and an effect kind for the globe.
export function describe(code) {
  const T = {
    0: ["clear skies", "clear"], 1: ["mostly clear", "clear"], 2: ["partly cloudy", "cloudy"], 3: ["overcast", "cloudy"],
    45: ["fog", "fog"], 48: ["freezing fog", "fog"],
    51: ["light drizzle", "drizzle"], 53: ["drizzle", "drizzle"], 55: ["heavy drizzle", "drizzle"],
    56: ["freezing drizzle", "drizzle"], 57: ["freezing drizzle", "drizzle"],
    61: ["light rain", "rain"], 63: ["rain", "rain"], 65: ["heavy rain", "rain"],
    66: ["freezing rain", "rain"], 67: ["freezing rain", "rain"],
    71: ["light snow", "snow"], 73: ["snow", "snow"], 75: ["heavy snow", "snow"], 77: ["snow grains", "snow"],
    80: ["rain showers", "rain"], 81: ["rain showers", "rain"], 82: ["violent rain showers", "rain"],
    85: ["snow showers", "snow"], 86: ["heavy snow showers", "snow"],
    95: ["thunderstorms", "storm"], 96: ["thunderstorms with hail", "storm"], 99: ["thunderstorms with hail", "storm"],
  };
  const [text, kind] = T[code] || ["unknown weather", "clear"];
  const heavy = [55, 65, 67, 75, 82, 86, 96, 99].includes(code);
  const light = [51, 56, 61, 71, 80, 85].includes(code);
  return { text, kind, intensity: heavy ? 1 : light ? 0.35 : 0.65 };
}
