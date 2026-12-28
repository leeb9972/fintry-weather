// Fetches rain-in-the-next-hour and road conditions from Xweather and writes xweather.json.
// Run by the deploy workflow; the keys come from repository secrets and never reach the site.
// Each fetch costs 2 accesses, so a live copy younger than 9 minutes is reused instead.
// Without keys (or if both requests fail) nothing is written and the site hides the cards.
import { writeFileSync } from "node:fs";

const PLACE = "56.482,-2.918"; // Fintry, Dundee
const LIVE = "https://leeb9972.github.io/fintry-weather/xweather.json";
const { XWEATHER_CLIENT_ID: id, XWEATHER_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) { console.log("No Xweather keys set; skipping."); process.exit(0); }

const save = (data) => writeFileSync("xweather.json", JSON.stringify(data) + "\n");

try {
  const r = await fetch(LIVE, { signal: AbortSignal.timeout(10000) });
  const old = r.ok ? await r.json() : null;
  if (old && Date.now() - Date.parse(old.fetched) < 9 * 60e3) {
    save(old);
    console.log("Reusing Xweather data from " + old.fetched);
    process.exit(0);
  }
} catch { /* no usable live copy */ }

async function get(path) {
  const url = new URL("https://data.api.xweather.com/" + path);
  url.searchParams.set("client_id", id);
  url.searchParams.set("client_secret", secret);
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const body = await r.json();
  if (body.error) console.log(`${path.split("?")[0]}: ${body.error.code}`);
  const first = [].concat(body.response || [])[0];
  if (!body.success || !first?.periods?.length) throw new Error(`no data (HTTP ${r.status})`);
  return first;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const out = { fetched: new Date().toISOString() };

try {
  const c = await get(`conditions/${PLACE}?filter=minutelyprecip`);
  out.rain = c.periods.map((p) => [p.timestamp, num(p.precipRateMM)]).filter(([t, mm]) => t && mm != null);
} catch (e) { console.log("Rain nowcast: " + e.message); }

try {
  // Without noroadcheck the point must be within 100 m of a road; with it, the nearest road within 20 km.
  const road = await get(`roadweather/${PLACE}?filter=noroadcheck`);
  out.road = {
    name: String(road.road?.name || "").slice(0, 60),
    periods: road.periods.map((p) => [p.timestamp, p.summaryIndex]).filter(([t, i]) => t && [0, 1, 2].includes(i)),
  };
} catch (e) { console.log("Road conditions: " + e.message); }

if (out.rain?.length || out.road?.periods.length) {
  save(out);
  console.log(`Wrote xweather.json (rain: ${out.rain?.length ?? 0}, road: ${out.road?.periods.length ?? 0})`);
}
