// Fills gaps in a history.json from a backfill (Home Assistant statistics).
// Usage: node scripts/merge-history.mjs <live-history.json> <backfill.json> <out.json>
// Per hour: keep the live row if it was well sampled (n >= 5); otherwise use the backfill row;
// hours only one side has are kept. The live file's "last" marker (used for rain deltas) is preserved.
import { readFileSync, writeFileSync } from "node:fs";

const [livePath, backPath, outPath] = process.argv.slice(2);
if (!livePath || !backPath || !outPath) { console.error("Usage: merge-history.mjs live backfill out"); process.exit(1); }
const live = JSON.parse(readFileSync(livePath, "utf8"));
const back = JSON.parse(readFileSync(backPath, "utf8"));
if (JSON.stringify(live.cols) !== JSON.stringify(back.cols)) { console.error("Column layout differs"); process.exit(1); }

const byHour = new Map(live.rows.map((r) => [r[0], r]));
const lastHour = Math.max(...live.rows.map((r) => r[0]));
let filled = 0, replaced = 0;
for (const b of back.rows) {
  if (b[0] >= lastHour) continue; // the current hour is still being built from live readings
  const cur = byHour.get(b[0]);
  if (!cur) { byHour.set(b[0], b); filled++; }
  else if ((cur[9] || 1) < 5 && b[1] != null) { byHour.set(b[0], b); replaced++; }
}
const out = { ...live, rows: [...byHour.values()].sort((a, b) => a[0] - b[0]), updated: new Date().toISOString() };
writeFileSync(outPath, JSON.stringify(out) + "\n");
console.log(`live ${live.rows.length} rows -> ${out.rows.length} rows (${filled} hours added, ${replaced} thin hours replaced)`);
