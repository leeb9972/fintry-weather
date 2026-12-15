"use strict";

async function getSignal(url) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Feed unavailable");
  return response;
}

function signalStat(value, label) {
  return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';
}

async function loadAurora() {
  const panel = $("auroraBody");
  try {
    const data = await (await getSignal("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json")).json();
    const now = Date.now();
    const next = data.map((row) => ({ ...row, time: Date.parse(row.time_tag + "Z") }))
      .filter(({ time, kp, observed }) => Number.isFinite(kp) && time + 3 * HOUR > now &&
        time < now + DAY && observed !== "observed");
    if (!next.length) throw new Error("No current forecast");
    const peak = next.reduce((a, b) => a.kp >= b.kp ? a : b);
    const elevated = peak.kp >= 5 || /^G[1-5]$/.test(peak.noaa_scale);
    panel.innerHTML = '<div class="alert ' + (elevated ? 'amber' : '') + '"><strong>' +
      (elevated ? 'Geomagnetic storm signal' : 'Below geomagnetic storm threshold') +
      '</strong>Peak Kp ' + peak.kp.toFixed(1) + ' · ' + fmtTime(peak.time) + ' (UK time)</div>' +
      '<p class="signal-note">Kp measures global activity. Seeing an aurora from Fintry also depends on darkness, cloud and the position of the auroral oval.</p>';
  } catch {
    panel.textContent = "NOAA outlook unavailable. Check the source links for current activity.";
  }
}

async function loadMarine() {
  const panel = $("marineBody");
  try {
    const url = "https://marine-api.open-meteo.com/v1/marine?latitude=56.53&longitude=-2.43" +
      "&current=wave_height,wave_period,wave_direction&hourly=wave_height&forecast_hours=24&timeformat=unixtime";
    const { current, hourly } = await (await getSignal(url)).json();
    if (!Number.isFinite(current?.wave_height) || !Number.isFinite(current.time) ||
        Math.abs(Date.now() - current.time * 1000) > 2 * HOUR) throw new Error("No current waves");
    const heights = hourly.wave_height.filter(Number.isFinite);
    panel.innerHTML = '<div class="signal-stats">' +
      signalStat(current.wave_height.toFixed(1) + " m", "Significant wave height") +
      signalStat(Number.isFinite(current.wave_period) ? current.wave_period.toFixed(1) + " s" : "—", "Wave period") +
      signalStat(Number.isFinite(current.wave_direction) ? compass(current.wave_direction) : "—", "Coming from") +
      signalStat(heights.length ? Math.max(...heights).toFixed(1) + " m" : "—", "24-hour peak") +
      '</div><p class="signal-note">Offshore model · ' + fmtTime(current.time * 1000) + ' (UK time)</p>';
  } catch {
    panel.textContent = "Offshore wave forecast unavailable.";
  }
}

async function loadAir() {
  const panel = $("airBody");
  try {
    const url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=56.482&longitude=-2.918" +
      "&current=european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&timeformat=unixtime";
    const { current } = await (await getSignal(url)).json();
    if (!Number.isFinite(current?.european_aqi) || !Number.isFinite(current.time) ||
        Math.abs(Date.now() - current.time * 1000) > 3 * HOUR) throw new Error("No current air quality");
    const aqi = current.european_aqi;
    const bands = [[20, "Good", ""], [40, "Fair", ""], [60, "Moderate", "amber"],
      [80, "Poor", "amber"], [100, "Very poor", "red"], [Infinity, "Extremely poor", "red"]];
    const [, label, tone] = bands.find(([max]) => aqi <= max);
    const ug = (v) => Number.isFinite(v) ? v.toFixed(1) + " µg/m³" : "—";
    panel.innerHTML = '<div class="alert ' + tone + '"><strong>' + label + '</strong>European AQI ' +
      Math.round(aqi) + '</div><div class="signal-stats" style="margin-top:8px">' +
      signalStat(ug(current.pm2_5), "PM2.5") + signalStat(ug(current.pm10), "PM10") +
      signalStat(ug(current.nitrogen_dioxide), "Nitrogen dioxide") + signalStat(ug(current.ozone), "Ozone") +
      '</div><p class="signal-note">Regional model estimate for ' + fmtTime(current.time * 1000) +
      ' (UK time), not a reading from the station.</p>';
  } catch {
    panel.textContent = "Air quality model unavailable.";
  }
}

async function loadOfficialWarnings() {
  const panel = $("officialWarnings");
  try {
    const response = await getSignal("met-office-warnings.xml");
    const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
    const checked = Date.parse(xml.documentElement.getAttribute("data-fetched-at"));
    if (!Number.isFinite(checked) || Date.now() - checked > 2 * HOUR) throw new Error("Stale feed");
    const root = xml.documentElement;
    if (!["rss", "feed"].includes(root.localName)) throw new Error("Invalid feed");
    const entries = [...xml.getElementsByTagNameNS("*", root.localName === "rss" ? "item" : "entry")];
    panel.replaceChildren();
    if (!entries.length) {
      panel.textContent = "Met Office feed lists no warnings for Central, Tayside & Fife.";
      return;
    }
    const heading = document.createElement("strong");
    heading.textContent = "Met Office · Central, Tayside & Fife";
    const list = document.createElement("ul");
    for (const entry of entries) {
      const title = entry.getElementsByTagNameNS("*", "title")[0]?.textContent;
      const link = [...entry.getElementsByTagNameNS("*", "link")].find((node) => !node.hasAttribute("rel") || node.getAttribute("rel") === "alternate");
      if (!title || !link) continue;
      const url = new URL(link.getAttribute("href") || link.textContent.trim(), "https://weather.metoffice.gov.uk/");
      if (url.protocol !== "https:" || !["weather.metoffice.gov.uk", "www.metoffice.gov.uk"].includes(url.hostname)) continue;
      const item = document.createElement("li");
      const a = document.createElement("a");
      a.href = url.href;
      a.textContent = title;
      item.append(a);
      list.append(item);
    }
    if (!list.childElementCount) throw new Error("No readable warning links");
    panel.append(heading, list);
  } catch {
    panel.textContent = "Regional feed unavailable. Check the official Met Office warnings page.";
  }
}

function initWavePixels() {
  const canvas = $("wavePixels");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const colours = ["#695bff", "#377dff", "#20ddcf", "#86f5ce"];
  let previousFrame = -1;
  let frameId;
  function draw(now) {
    if (!motion.matches) frameId = requestAnimationFrame(draw);
    if (!motion.matches && now - previousFrame < 55 && previousFrame >= 0) return;
    previousFrame = now;
    const phase = motion.matches ? 0 : now / 1300;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    colours.forEach((colour, row) => {
      ctx.fillStyle = colour;
      for (let x = 0; x < canvas.width; x += 6) {
        const y = 52 + row * 16 + 20 * Math.sin(x / 61 + phase + row / 2) + 10 * Math.sin(x / 29 - phase);
        ctx.globalAlpha = x / canvas.width * (0.42 + row / 7);
        ctx.fillRect(x, Math.round(y / 6) * 6, 4, 4);
      }
    });
    ctx.globalAlpha = 1;
  }
  motion.addEventListener("change", () => {
    cancelAnimationFrame(frameId);
    draw(performance.now());
  });
  draw(performance.now());
}

initWavePixels();
loadAurora();
loadMarine();
loadAir();
loadOfficialWarnings();
setInterval(() => {
  if (document.hidden) return;
  loadAurora();
  loadMarine();
  loadAir();
  loadOfficialWarnings();
}, 15 * 60 * 1000);
