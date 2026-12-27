import { initLandscape } from "/landscape.js?v=2";
import { valueOn } from "/analysis.js?v=2";
import { initTimeline } from "/timeline.js?v=4";
import { initPanels, initTips, localToday, rangeSpark } from "/panels.js?v=2";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const BACKGROUND_STORAGE_KEY = "health:animated-background";
let dashboard;
let movementMetric = "steps";
let heartMode = "cloud";
let bluetoothDevice;
let bluetoothCharacteristic;
let bluetoothHeart = [];
let cloudHeartLatestAt;
let cloudHeartCheckedAt;
let renderedCloudHeartKey;
let heartRefreshInFlight = false;
const historyCache = new Map();
const insightsCache = new Map();
let insightsData;
let historyMetric = "steps";
let historyRange = "7d";
let historyRefreshTimer;
let historyRequestId = 0;

const last = values => values.filter(value => Number.isFinite(value)).at(-1);
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const format = (value, digits = 0) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

function setAnimatedBackground(enabled, persist = false) {
  const toggle = $("#backgroundToggle");
  document.documentElement.dataset.animatedBackground = enabled ? "on" : "off";
  toggle.setAttribute("aria-pressed", String(enabled));
  toggle.setAttribute("aria-label", `${enabled ? "Turn off" : "Turn on"} landscape`);
  toggle.title = enabled ? "Turn off the landscape" : "Turn on the landscape";
  toggle.textContent = enabled ? "Landscape on" : "Landscape off";
  landscape?.setEnabled(enabled);
  if (persist) {
    try { localStorage.setItem(BACKGROUND_STORAGE_KEY, enabled ? "on" : "off"); } catch {}
  }
}

let landscape;
let viewed = { live: true, isPast: false };
let animatedBackground = true;
try { animatedBackground = localStorage.getItem(BACKGROUND_STORAGE_KEY) !== "off"; } catch {}
setAnimatedBackground(animatedBackground);

function pathFor(values, width = 100, height = 40) {
  if (!values.length) return "";
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  return values.map((value, index) => `${index ? "L" : "M"}${(index / Math.max(values.length - 1, 1)) * width},${height - ((value - min) / span) * (height - 6) - 3}`).join(" ");
}

function sparkline(element, values, area = false) {
  if (!values.length) return element.innerHTML = '<span class="muted">Awaiting data</span>';
  const path = pathFor(values);
  element.innerHTML = `<svg viewBox="0 0 100 40" preserveAspectRatio="none">${area ? `<path class="area" d="${path} L100,40 L0,40 Z"/>` : ""}<path d="${path}"/></svg>`;
}

function renderMovement() {
  const series = (dashboard?.series[movementMetric] || []).filter(item => Number.isFinite(item.value));
  const settings = {
    steps: { digits: 0, unit: "steps" },
    distance: { digits: 1, unit: "miles" },
    calories: { digits: 0, unit: "kcal" }
  }[movementMetric];
  const host = $("#movementChart"), width = host.clientWidth, height = 210;
  const today = localToday(), finished = series.filter(item => item.date !== today).map(item => item.value);
  $("#movementAverage").textContent = format(average(finished), settings.digits);
  $("#movementUnit").textContent = `${settings.unit} per finished day`;
  if (!series.length || !width) return;
  const max = Math.max(...series.map(item => item.value), 1), power = 10 ** Math.floor(Math.log10(max / 2));
  const step = [1, 2, 5, 10].find(factor => factor * power >= max / 3) * power;
  const top = 14, base = height - 24, right = 46, slot = (width - right) / series.length, high = max * 1.04;
  const y = value => top + (1 - value / high) * (base - top);
  let grid = "";
  for (let value = 0; value <= max; value += step) grid += `<line class="grid" x1="0" x2="${width - right}" y1="${y(value)}" y2="${y(value)}"/><text x="${width - right + 8}" y="${y(value) + 4}">${value.toLocaleString()}</text>`;
  const every = slot < 44 ? Math.ceil(44 / slot) : 1;
  const bars = series.map((item, index) => {
    const date = new Date(`${item.date}T12:00:00`), x = index * slot, isToday = item.date === today;
    const label = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `<g data-tip="${format(item.value, settings.digits)} ${settings.unit}|${date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}${isToday ? " so far" : ""}"><rect class="hit" x="${x}" y="${top}" width="${slot}" height="${base - top}"/><rect class="bar ${isToday ? "unfinished" : ""}" x="${x + slot * .14}" y="${y(item.value)}" width="${slot * .72}" height="${Math.max(1, base - y(item.value))}"/>${(series.length - 1 - index) % every === 0 ? `<text x="${x + slot / 2}" y="${height - 6}" text-anchor="middle">${isToday ? "Today" : label}</text>` : ""}</g>`;
  }).join("");
  host.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="${settings.unit} per day for ${series.length} days">${grid}${bars}</svg>`;
}

const insightMetricSpecs = {
  restingHeart: { title: "Resting heart", unit: "bpm", digits: 0, note: "All-day baseline" },
  hrv: { title: "HRV", unit: "ms", digits: 0, note: "Overnight variability" },
  cardio: { title: "Cardio fitness", unit: "VO₂", digits: 1, note: "ml/kg/min" },
  spo2: { title: "Blood oxygen", unit: "%", digits: 1, note: "Sleep average" },
  respiratory: { title: "Respiratory", unit: "/min", digits: 1, note: "Sleeping breaths" },
  totalCalories: { title: "Total energy", unit: "kcal", digits: 0, note: "Basal + active burn" },
  activeEnergy: { title: "Active energy", unit: "kcal", digits: 0, note: "Movement-only burn" },
  activeMinutes: { title: "Active time", unit: "min", digits: 0, note: "Light + moderate + vigorous" },
  zoneMinutes: { title: "Zone minutes", unit: "AZM", digits: 0, note: "Heart-rate intensity" },
  sleepDuration: { title: "Sleep duration", unit: "hours", digits: 1, note: "Nightly total" },
  sleepEfficiency: { title: "Sleep efficiency", unit: "%", digits: 0, note: "Time asleep in bed" },
  deepSleep: { title: "Deep sleep", unit: "min", digits: 0, note: "Restorative stage" },
  remSleep: { title: "REM sleep", unit: "min", digits: 0, note: "Dream stage" },
  temperature: { title: "Skin temperature", unit: "°C", digits: 2, note: "Deviation from baseline", signed: true },
  weight: { title: "Weight", unit: "lb", digits: 1, note: "Recorded measurement" },
  bodyFat: { title: "Body fat", unit: "%", digits: 1, note: "Recorded measurement" },
  bloodGlucose: { title: "Blood glucose", unit: "mg/dL", digits: 0, note: "Recorded measurement" },
  coreTemperature: { title: "Core temperature", unit: "°C", digits: 1, note: "Recorded measurement" },
  floors: { title: "Floors", unit: "floors", digits: 0, note: "Daily elevation" },
  altitude: { title: "Elevation gain", unit: "ft", digits: 0, note: "Daily vertical distance" }
};

const signalGroups = [
  { name: "Heart", tone: "heart", keys: ["restingHeart", "hrv", "cardio", "spo2", "respiratory"] },
  { name: "Sleep", tone: "sleep", keys: ["sleepDuration", "sleepEfficiency", "deepSleep", "remSleep", "temperature"] },
  { name: "Activity", tone: "activity", keys: ["activeMinutes", "zoneMinutes", "activeEnergy", "totalCalories", "floors", "altitude"] },
  { name: "Body", tone: "body", keys: ["weight", "bodyFat", "bloodGlucose", "coreTemperature"] }
];

function metricValue(spec, value) {
  if (!Number.isFinite(value)) return "--";
  const output = format(Math.abs(value), spec.digits);
  return spec.signed && value !== 0 ? `${value > 0 ? "+" : "−"}${output}` : output;
}

function metricTrend(values) {
  const size = Math.min(7, Math.floor(values.length / 2));
  if (size < 2) return null;
  const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
  const recent = mean(values.slice(-size)), prior = mean(values.slice(-size * 2, -size));
  if (!Number.isFinite(recent) || !Number.isFinite(prior)) return null;
  return { delta: recent - prior, prior, size };
}

function renderTrend(spec, values) {
  const trend = metricTrend(values);
  if (!trend || !trend.delta) return "";
  const direction = trend.delta > 0 ? "up" : "down";
  const arrow = trend.delta > 0 ? "▲" : "▼";
  const readable = spec.signed || Math.abs(trend.prior) < 1
    ? `${format(Math.abs(trend.delta), spec.digits)} ${spec.unit}`
    : `${format(Math.abs(trend.delta / trend.prior * 100), 1)}%`;
  return `<em class="signal-trend ${direction}" title="Last ${trend.size} readings vs the ${trend.size} before">${arrow} ${readable}</em>`;
}

function renderInsights(data) {
  insightsData = data;
  landscape.setInsights(data);
  const latestZones = data.heartZones?.at(-1)?.zones || [];
  if (latestZones.length) {
    const palette = { LIGHT: "#39c6f3", MODERATE: "#55d47b", VIGOROUS: "#ffb62e", PEAK: "#ec6c68" };
    heartZones = latestZones.filter(zone => Number.isFinite(zone.min) && palette[zone.type]).map(zone => ({
      key: zone.type.toLowerCase(),
      label: zone.type[0] + zone.type.slice(1).toLowerCase(),
      min: zone.min,
      color: palette[zone.type]
    })).sort((left, right) => left.min - right.min);
  }
  const available = new Set(Object.keys(insightMetricSpecs).filter(key => (data.series[key] || []).some(item => Number.isFinite(item.value))));
  panels.render(data);
  $("#signalStatus").textContent = `${available.size} of ${Object.keys(insightMetricSpecs).length} supported signals have synced data. Shading marks the usual range.`;
  $("#signalGrid").innerHTML = available.size ? signalGroups.filter(group => group.keys.some(key => available.has(key))).map(group => `
    <section class="signal-group ${group.tone}"><h3>${group.name}</h3><div class="signal-cards">${group.keys.filter(key => available.has(key)).map(key => {
      const spec = insightMetricSpecs[key], values = data.series[key].map(item => item.value).filter(Number.isFinite), current = panels.status(key);
      return `<article class="signal-card drilldown" data-detail="${key}" tabindex="0" role="button" aria-label="Open ${spec.title} history">
        <div class="signal-card-head"><i></i><span title="${spec.note}">${spec.title}</span></div>
        <div class="signal-value"><strong>${metricValue(spec, current.latest.value)}</strong><span>${spec.unit}</span>${renderTrend(spec, values)}</div>
        <div class="signal-spark">${rangeSpark(values.slice(-30), current.usual)}</div>
        <p class="${current.state === "above" || current.state === "below" ? "notable" : ""}"><b>${current.label}</b><span>${current.range}</span></p>
      </article>`;
    }).join("")}</div></section>`).join("") : '<div class="signal-loading">No additional synced signals are available yet.</div>';
}

async function loadInsights(days = 90, renderAtlas = true) {
  const cacheKey = String(days);
  try {
    let data = insightsCache.get(cacheKey);
    if (!data) {
      const response = await fetch(`/api/insights?days=${days}`);
      data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load deeper health signals");
      insightsCache.set(cacheKey, data);
    }
    if (renderAtlas) renderInsights(data);
    return data;
  } catch (error) {
    if (renderAtlas) {
      panels.unavailable();
      $("#signalStatus").textContent = "Deeper signals unavailable";
      $("#signalGrid").innerHTML = '<div class="signal-loading">Could not load deeper health signals.</div>';
      $("#connectionsGrid").innerHTML = '<div class="signal-loading">Connections need synced signal history.</div>';
    }
    throw error;
  }
}

function insightWindow(data, days) {
  const cutoff = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  return {
    ...data,
    days,
    series: Object.fromEntries(Object.entries(data.series).map(([key, items]) => [key, items.filter(item => (item.date || item.time?.slice(0, 10) || "") >= cutoff)]))
  };
}

function render(data) {
  dashboard = data;
  const { series, devices } = data;
  landscape.setSignedOut(false);
  landscape.setOffset(series.exercise?.[0]?.interval?.startUtcOffset);
  if (viewed.isPast) renderHeartCard(series.heart);
  else renderToday(data);
  const device = preferredDevice(devices);
  $("#deviceName").textContent = device.deviceVersion || "Fitbit Air";
  $("#batteryLevel").textContent = Number.isFinite(device.batteryLevel) ? `${device.batteryLevel}%` : "--%";
  $("#batteryBar").style.width = `${device.batteryLevel || 0}%`;
  $("#deviceSync").textContent = device.lastSyncTime ? `Synced ${relativeTime(device.lastSyncTime)}` : "Sync status unavailable";
  $("#watchTime").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  if (heartMode !== "bluetooth") {
    if (data.mode === "demo") $("#syncText").textContent = "Preview data";
    else updateCloudHeartStatus();
  }
  const publicViewer = data.publicDashboard && !data.viewerAuthenticated;
  $("#connectButton").textContent = publicViewer ? "Public view" : data.mode === "demo" ? "Connect Google" : "Disconnect";
  if (publicViewer) {
    $("#connectButton").removeAttribute("href");
    $("#connectButton").setAttribute("aria-disabled", "true");
  } else {
    $("#connectButton").href = data.mode === "demo" ? "/auth/login" : "/auth/logout";
    $("#connectButton").removeAttribute("aria-disabled");
  }
  if (data.unavailable?.length) {
    const first = data.unavailable[0];
    toast(`${data.unavailable.length} health signals unavailable: ${first.reason || first.message}`);
  }
  renderMovement();
}

function renderToday({ series }) {
  const steps = series.steps.map(item => item.value);
  const sleep = series.sleep.map(item => item.minutes);

  $("#dateLabel").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  $("#stepsValue").textContent = format(last(steps));
  $("#stepsProgress").style.width = `${Math.min(100, (last(steps) || 0) / 100)}%`;
  renderHeartCard(series.heart);

  const latestSleep = last(sleep);
  $("#sleepValue").textContent = latestSleep ? (latestSleep / 60).toFixed(1) : "--";
  renderStages(series.sleep.at(-1));

  for (const [name, key, unit, digits] of VITALS) {
    const values = series[key].map(item => item.value);
    if (!insightsData) sparkline($(`#${name}Chart`), values);
    $(`#${name}Value`).innerHTML = `${format(last(values), digits)} <small>${unit}</small>`;
  }
}

const VITALS = [["hrv","hrv","ms",0],["spo2","spo2","%",1],["resp","respiratory","/min",1]];

function renderStages(night) {
  const stages = !night ? [] : [[night.deep,"#805c55"],[night.rem,"#fff1eb"],[night.light,"#cf7868"],[night.awake,"rgba(255,255,255,.45)"]].filter(([value]) => value);
  $("#sleepBar").innerHTML = stages.map(([value, color]) => `<span style="width:${value / Math.max(night.minutes, 1) * 100}%;background:${color}"></span>`).join("");
}

// The sundial moved: the sections beside the landscape show the day it points at.
function showView(next) {
  const before = viewed;
  viewed = next;
  if (next.live && before.live) return;
  if (next.live) {
    if (dashboard) renderToday(dashboard);
    panels.showDay(null);
    return;
  }
  if (heartMode !== "bluetooth") {
    const latest = next.heart.at(-1), minutes = Math.round((latest?.[0] || 0) * 60);
    $("#heartValue").textContent = latest ? format(latest[1]) : "--";
    $("#heartFreshness").textContent = latest ? `At ${new Date(Date.UTC(2020, 0, 1, 0, minutes)).toLocaleTimeString([], { timeZone: "UTC", hour: "numeric", minute: "2-digit" })}` : next.state === "loading" ? "Loading" : next.state === "failed" ? "This day couldn't be loaded" : "No reading by this time";
    $("#heartFreshness").title = "";
    sparkline($("#heartSpark"), next.heart.map(item => item[1]).slice(-120), true);
  }
  if (!before.live && next.date === before.date && next.day === before.day && next.state === before.state) return;
  if (!next.isPast) {
    if (dashboard && before.isPast) renderToday(dashboard);
    panels.showDay(null);
    return;
  }
  const value = key => next.day?.daily[key] ?? valueOn(insightsData?.series[key], next.date);
  const steps = value("steps"), slept = value("sleepDuration");
  $("#dateLabel").textContent = new Date(`${next.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  $("#stepsValue").textContent = steps === null ? "--" : format(steps);
  $("#stepsProgress").style.width = `${Math.min(100, (steps || 0) / 100)}%`;
  $("#sleepValue").textContent = slept === null ? "--" : slept.toFixed(1);
  renderStages(dashboard?.series.sleep.find(night => night.date === next.date));
  for (const [name, key, unit, digits] of VITALS) $(`#${name}Value`).innerHTML = `${value(key) === null ? "--" : format(value(key), digits)} <small>${unit}</small>`;
  panels.showDay({ date: next.date, daily: next.day?.daily, loading: next.state === "loading" });
}

function renderHeartCard(items) {
  if (heartMode === "bluetooth") return;
  const sortedItems = [...items].sort((left, right) => Date.parse(left.time) - Date.parse(right.time));
  const heart = sortedItems.map(item => item.value).filter(Number.isFinite);
  const latestItem = sortedItems.at(-1);
  const nextKey = latestItem ? `${latestItem.time}:${latestItem.value}` : null;
  if (viewed.live) {
    $("#heartValue").textContent = heart.length ? format(last(heart)) : "--";
    sparkline($("#heartSpark"), heart.slice(-120), true);
  }
  cloudHeartLatestAt = latestItem?.time;
  landscape?.setHeart(items);
  updateCloudHeartStatus();
  if (viewed.live && renderedCloudHeartKey && nextKey && renderedCloudHeartKey !== nextKey) {
    const card = $("#heartValue").closest(".metric-card");
    card.classList.remove("data-arrived");
    requestAnimationFrame(() => card.classList.add("data-arrived"));
    setTimeout(() => card.classList.remove("data-arrived"), 900);
  }
  renderedCloudHeartKey = nextKey;
}

function updateCloudHeartStatus() {
  if (heartMode !== "cloud") return;
  if (!cloudHeartLatestAt) {
    if (viewed.live) $("#heartFreshness").textContent = "Awaiting synced data";
    return;
  }
  const clock = new Date(cloudHeartLatestAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const age = relativeTime(cloudHeartLatestAt);
  $("#syncText").textContent = `Google feed · newest BPM ${age}`;
  if (!viewed.live) return;
  $("#heartFreshness").textContent = `Raw sample · ${clock} · ${age}`;
  $("#heartFreshness").title = cloudHeartCheckedAt ? `Google last checked ${relativeTime(cloudHeartCheckedAt)}` : "";
}

function parseHeartRate(event) {
  const value = event.target.value;
  const flags = value.getUint8(0);
  return flags & 0x01 ? value.getUint16(1, true) : value.getUint8(1);
}

function renderBluetoothHeart(bpm) {
  bluetoothHeart.push({ value: bpm, time: new Date().toISOString() });
  bluetoothHeart = bluetoothHeart.slice(-120);
  const values = bluetoothHeart.map(item => item.value);
  $("#heartValue").textContent = format(bpm);
  sparkline($("#heartSpark"), values, true);
  $("#heartFreshness").textContent = "Bluetooth · live now";
  $("#syncText").textContent = "Receiving live heart rate";
}

function setBluetoothState(connected) {
  heartMode = connected ? "bluetooth" : "cloud";
  const button = $("#bluetoothButton");
  button.classList.toggle("active", connected);
  button.textContent = connected ? "Stop Bluetooth" : "Bluetooth live";
  button.setAttribute("aria-pressed", String(connected));
  if (!connected && dashboard) {
    renderHeartCard(dashboard.series.heart);
    if (dashboard.mode === "demo") $("#syncText").textContent = "Preview data";
  }
}

function handleBluetoothDisconnect() {
  bluetoothCharacteristic = undefined;
  bluetoothDevice = undefined;
  setBluetoothState(false);
  toast("Bluetooth disconnected; using Google sync.");
}

async function disconnectBluetooth() {
  try {
    if (bluetoothCharacteristic) await bluetoothCharacteristic.stopNotifications();
  } catch (error) {
    console.warn(error.message);
  }
  if (bluetoothDevice?.gatt?.connected) bluetoothDevice.gatt.disconnect();
  else handleBluetoothDisconnect();
}

async function connectBluetooth() {
  if (heartMode === "bluetooth") return disconnectBluetooth();
  if (!navigator.bluetooth) {
    toast("Bluetooth mode requires Chrome or Edge on localhost/HTTPS.");
    return;
  }

  const button = $("#bluetoothButton");
  button.disabled = true;
  button.textContent = "Select Fitbit…";
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
    device.addEventListener("gattserverdisconnected", handleBluetoothDisconnect, { once: true });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService("heart_rate");
    const characteristic = await service.getCharacteristic("heart_rate_measurement");
    await characteristic.startNotifications();
    characteristic.addEventListener("characteristicvaluechanged", event => renderBluetoothHeart(parseHeartRate(event)));
    bluetoothDevice = device;
    bluetoothCharacteristic = characteristic;
    bluetoothHeart = [];
    setBluetoothState(true);
    $("#heartFreshness").textContent = "Bluetooth · waiting for BPM";
    toast(`Connected to ${device.name || "heart-rate sensor"}.`);
  } catch (error) {
    setBluetoothState(false);
    if (error.name === "NotFoundError") toast("No Bluetooth device selected. To pair one, turn on Share Heart Rate in the Google Health phone app.");
    else toast(`Bluetooth connection failed: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function relativeTime(value) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

function preferredDevice(devices) {
  return [...devices].sort((left, right) => deviceScore(right) - deviceScore(left))[0] || {};
}

function deviceScore(device) {
  const name = device.deviceVersion || device.displayName || "";
  let score = 0;
  if (/fitbit air/i.test(name)) score += 100;
  if (/mobiletrack/i.test(name)) score -= 100;
  if (device.deviceType === "TRACKER") score += 20;
  if (Number.isFinite(device.batteryLevel)) score += 20;
  if (device.lastSyncTime) score += Math.max(0, 10 - (Date.now() - Date.parse(device.lastSyncTime)) / 86400000);
  return score;
}

function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  setTimeout(() => $("#toast").classList.remove("show"), 3500);
}

const historySpecs = {
  heart: { title: "Heart rate", subtitle: "Daily resting range and average", unit: "bpm", digits: 0, kind: "line", series: "heart", value: item => item.value },
  sleep: { title: "Sleep", subtitle: "Nightly sleep duration", unit: "hours", digits: 1, kind: "bar", series: "sleep", value: item => item.minutes / 60 },
  steps: { title: "Steps", subtitle: "Daily movement volume", unit: "steps", digits: 0, kind: "bar", series: "steps", value: item => item.value },
  distance: { title: "Distance", subtitle: "Daily walking and running distance", unit: "miles", digits: 1, kind: "bar", series: "distance", value: item => item.value },
  calories: { title: "Active energy", subtitle: "Daily active energy burned", unit: "kcal", digits: 0, kind: "bar", series: "calories", value: item => item.value },
  hrv: { title: "Heart-rate variability", subtitle: "Daily overnight HRV", unit: "ms", digits: 0, kind: "line", series: "hrv", value: item => item.value },
  spo2: { title: "Oxygen saturation", subtitle: "Daily oxygen saturation average", unit: "%", digits: 1, kind: "line", series: "spo2", value: item => item.value },
  respiratory: { title: "Respiratory rate", subtitle: "Daily breathing-rate average", unit: "/min", digits: 1, kind: "line", series: "respiratory", value: item => item.value },
  restingHeart: { title: "Resting heart rate", subtitle: "Daily all-day resting baseline", unit: "bpm", digits: 0, kind: "line", series: "restingHeart", value: item => item.value },
  cardio: { title: "Cardio fitness", subtitle: "Daily VO₂ max estimate", unit: "ml/kg/min", digits: 1, kind: "line", series: "cardio", value: item => item.value },
  totalCalories: { title: "Total energy", subtitle: "Basal and active energy burned", unit: "kcal", digits: 0, kind: "bar", series: "totalCalories", value: item => item.value },
  activeEnergy: { title: "Active energy", subtitle: "Energy burned through activity", unit: "kcal", digits: 0, kind: "bar", series: "activeEnergy", value: item => item.value },
  activeMinutes: { title: "Active time", subtitle: "Light, moderate, and vigorous minutes", unit: "min", digits: 0, kind: "bar", series: "activeMinutes", value: item => item.value },
  zoneMinutes: { title: "Active Zone Minutes", subtitle: "Heart-rate-weighted activity intensity", unit: "AZM", digits: 0, kind: "bar", series: "zoneMinutes", value: item => item.value },
  sleepDuration: { title: "Sleep duration", subtitle: "Nightly time asleep", unit: "hours", digits: 1, kind: "bar", series: "sleepDuration", value: item => item.value },
  sleepEfficiency: { title: "Sleep efficiency", subtitle: "Share of the sleep period spent asleep", unit: "%", digits: 0, kind: "line", series: "sleepEfficiency", value: item => item.value },
  deepSleep: { title: "Deep sleep", subtitle: "Nightly deep-sleep minutes", unit: "min", digits: 0, kind: "bar", series: "deepSleep", value: item => item.value },
  remSleep: { title: "REM sleep", subtitle: "Nightly REM-sleep minutes", unit: "min", digits: 0, kind: "bar", series: "remSleep", value: item => item.value },
  temperature: { title: "Skin temperature", subtitle: "Nightly deviation from the 30-day baseline", unit: "°C", digits: 2, signed: true, kind: "line", series: "temperature", value: item => item.value },
  weight: { title: "Weight", subtitle: "Recorded body weight", unit: "lb", digits: 1, kind: "line", series: "weight", value: item => item.value },
  bodyFat: { title: "Body fat", subtitle: "Recorded body-fat percentage", unit: "%", digits: 1, kind: "line", series: "bodyFat", value: item => item.value },
  bloodGlucose: { title: "Blood glucose", subtitle: "Recorded glucose measurements", unit: "mg/dL", digits: 0, kind: "line", series: "bloodGlucose", value: item => item.value },
  coreTemperature: { title: "Core temperature", subtitle: "Recorded core-temperature measurements", unit: "°C", digits: 1, kind: "line", series: "coreTemperature", value: item => item.value },
  floors: { title: "Floors", subtitle: "Daily floors climbed", unit: "floors", digits: 0, kind: "bar", series: "floors", value: item => item.value },
  altitude: { title: "Elevation gain", subtitle: "Daily vertical distance", unit: "ft", digits: 0, kind: "bar", series: "altitude", value: item => item.value }
};

const insightMetricKeys = new Set(Object.keys(insightMetricSpecs));

const historyRangeLabels = {
  "1h": "LAST HOUR",
  "6h": "LAST 6 HOURS",
  "24h": "LAST 24 HOURS",
  "73h": "LAST 73 HOURS",
  "7d": "7 DAY HISTORY",
  "30d": "30 DAY HISTORY",
  "90d": "90 DAY HISTORY"
};

let heartZones = [
  { key: "light", label: "Light", min: 30, color: "#39c6f3" },
  { key: "moderate", label: "Moderate", min: 110, color: "#55d47b" },
  { key: "vigorous", label: "Vigorous", min: 135, color: "#ffb62e" },
  { key: "peak", label: "Peak", min: 166, color: "#ec6c68" }
];

const granularHeartRanges = new Set(["1h", "6h", "24h", "73h", "7d", "30d"]);
const liveHeartRanges = new Set(["1h", "6h", "24h"]);

function isGranularHeartHistory(range = historyRange) {
  return historyMetric === "heart" && granularHeartRanges.has(range);
}

function isLiveHeartHistory(range = historyRange) {
  return historyMetric === "heart" && liveHeartRanges.has(range);
}

function historyDate(item) {
  return item.date || item.time?.slice(0, 10) || "";
}

function heartZone(value) {
  return [...heartZones].reverse().find(zone => value >= zone.min) || heartZones[0];
}

function renderHeartChart(items, data) {
  const width = 820, height = 350;
  const left = 18, right = 64, top = 20, bottom = 48;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const lows = items.map(item => item.min ?? item.value).filter(Number.isFinite);
  const highs = items.map(item => item.max ?? item.value).filter(Number.isFinite);
  const dataMin = Math.min(...lows), dataMax = Math.max(...highs);
  const yMin = Math.min(30, Math.floor((dataMin - 8) / 10) * 10);
  const yMax = Math.max(190, Math.ceil((dataMax + 10) / 10) * 10);
  const yFor = value => top + (yMax - value) / Math.max(yMax - yMin, 1) * plotHeight;

  const rangeMs = {
    "1h": 3600000,
    "6h": 6 * 3600000,
    "24h": 24 * 3600000,
    "73h": 73 * 3600000,
    "7d": 7 * 86400000,
    "30d": 30 * 86400000,
    "90d": 90 * 86400000
  }[historyRange];
  const endTime = Date.parse(data.generatedAt) || Date.now();
  const startTime = endTime - rangeMs;
  const itemTime = item => Date.parse(item.time || `${item.date}T12:00:00`);
  const xForTime = time => left + Math.max(0, Math.min(1, (time - startTime) / Math.max(endTime - startTime, 1))) * plotWidth;
  const points = items.map(item => ({ item, time: itemTime(item), x: xForTime(itemTime(item)), y: yFor(item.value) }));

  const zoneLines = heartZones.map(zone => zone.min).filter(value => value >= yMin && value <= yMax).map(value => {
    const zone = heartZone(value);
    const y = yFor(value);
    return `<line class="zone-line zone-${zone.key}" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/>`;
  }).join("");

  const yLabels = [yMax, 166, 135, 110, yMin].filter((value, index, all) => value >= yMin && value <= yMax && all.indexOf(value) === index)
    .map(value => `<text class="axis-label" x="${width - 10}" y="${yFor(value) + 4}" text-anchor="end">${value}</text>`).join("");

  const whiskers = points.map(({ item, x }) => `<line class="heart-whisker" x1="${x}" y1="${yFor(item.max ?? item.value)}" x2="${x}" y2="${yFor(item.min ?? item.value)}"/>`).join("");
  const expectedGap = {
    "1h": 60000,
    "6h": 300000,
    "24h": 900000,
    "73h": 1800000,
    "7d": 3600000,
    "30d": 10800000,
    "90d": 86400000
  }[historyRange];
  const segments = points.slice(1).map((point, index) => {
    const previous = points[index];
    if (!Number.isFinite(point.time) || !Number.isFinite(previous.time) || point.time - previous.time > expectedGap * 2.5) return "";
    const zone = heartZone((point.item.value + previous.item.value) / 2);
    return `<line class="heart-trace zone-${zone.key}" x1="${previous.x}" y1="${previous.y}" x2="${point.x}" y2="${point.y}"/>`;
  }).join("");

  const labelCount = { "1h": 4, "6h": 4, "24h": 6, "73h": 7, "7d": 7, "30d": 6, "90d": 3 }[historyRange];
  const xLabels = Array.from({ length: labelCount }, (_, index) => {
    const ratio = index / Math.max(labelCount - 1, 1);
    const time = startTime + ratio * (endTime - startTime);
    const x = left + ratio * plotWidth;
    const date = new Date(time);
    const label = historyRange === "1h"
      ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : ["6h", "24h"].includes(historyRange)
        ? date.toLocaleTimeString(undefined, { hour: "numeric" })
        : historyRange === "73h"
          ? date.toLocaleString(undefined, { weekday: "short", hour: "numeric" })
          : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `<line class="time-tick" x1="${x}" y1="${height - bottom + 8}" x2="${x}" y2="${height - bottom + 15}"/><text x="${x}" y="${height - 10}" text-anchor="${index === 0 ? "start" : index === labelCount - 1 ? "end" : "middle"}">${label}</text>`;
  }).join("");

  const hitTargets = points.map(({ item, x, y }) => {
    const label = new Date(item.time || `${item.date}T12:00:00`).toLocaleString();
    return `<circle class="heart-hit" cx="${x}" cy="${y}" r="8"><title>${label}: ${format(item.value)} bpm average, ${format(item.min ?? item.value)}–${format(item.max ?? item.value)} bpm</title></circle>`;
  }).join("");

  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Heart rate, ${historyRangeLabels[historyRange].toLowerCase()} chart">${zoneLines}${yLabels}${whiskers}${segments}${hitTargets}${xLabels}</svg>`;
}

function renderHistory(data) {
  const spec = historySpecs[historyMetric];
  $("#historyStats").classList.toggle("heart", historyMetric === "heart");
  const allItems = (data.series[spec.series] || []).filter(item => Number.isFinite(spec.value(item)));
  const allValues = allItems.map(spec.value);
  const title = $("#historyTitle");
  title.textContent = spec.title;
  $("#historySubtitle").textContent = isGranularHeartHistory() ? "Time-windowed BPM average and range" : spec.subtitle;
  $("#historyEyebrow").textContent = historyRangeLabels[historyRange];
  $("#historyNote").textContent = data.unavailable?.some(item => item.metric === spec.series)
    ? "Google Health did not grant this signal for the selected period."
    : isGranularHeartHistory()
      ? "BPM buckets: 1m for 1h, 5m for 6h, 15m for 24h, 30m for 73h, 1h for 7d, and 3h for 30d. Freshness still depends on Fitbit sync."
      : "Daily aggregates from Google Health; today may still be incomplete until the next Fitbit sync.";
  if (!allValues.length) {
    $("#historyStats").innerHTML = "";
    $("#historyChart").innerHTML = `<span class="history-empty">No ${isGranularHeartHistory() ? "synced BPM buckets" : "daily history"} are available for this period yet.</span>`;
    $("#historyLegend").hidden = true;
    return;
  }

  const current = allValues.at(-1);
  const rangeLows = allItems.map(item => item.min).filter(Number.isFinite);
  const rangeHighs = allItems.map(item => item.max).filter(Number.isFinite);
  const low = rangeLows.length ? Math.min(...rangeLows) : Math.min(...allValues);
  const high = rangeHighs.length ? Math.max(...rangeHighs) : Math.max(...allValues);
  if (historyMetric === "heart") {
    $("#historyStats").innerHTML = `<div class="history-heart-summary"><div><strong>${format(low)}–${format(high)} <small>bpm</small></strong><p>Range for ${historyRangeLabels[historyRange].toLowerCase()}</p></div><dl><div><dt>Average</dt><dd>${format(average(allValues))} bpm</dd></div><div><dt>Latest</dt><dd>${format(current)} bpm</dd></div></dl></div>`;
  } else {
    const stats = [["Latest", current], ["Average", average(allValues)], ["Low", low], ["High", high]];
    $("#historyStats").innerHTML = stats.map(([label, value]) => `<div class="history-stat"><span>${label}</span><strong>${format(value, spec.digits)} <small>${spec.unit}</small></strong></div>`).join("");
  }

  const items = allItems.length > 480
    ? allItems.filter((_, index) => index === allItems.length - 1 || index % Math.ceil(allItems.length / 480) === 0)
    : allItems;
  const values = items.map(spec.value);
  if (historyMetric === "heart") {
    $("#historyChart").innerHTML = renderHeartChart(items, data);
    $("#historyLegend").innerHTML = heartZones.map(zone => `<span><i class="${zone.key}"></i>${zone.label}</span>`).join("");
    $("#historyLegend").hidden = false;
    return;
  }
  $("#historyLegend").hidden = true;
  const width = 820, height = 330, pad = 30;
  const heartRange = historyMetric === "heart" ? items.flatMap(item => [item.min, item.max]).filter(Number.isFinite) : [];
  const domainValues = spec.kind === "bar" ? [0, ...values] : [...values, ...heartRange];
  const domainMin = Math.min(...domainValues), domainMax = Math.max(...domainValues), domainSpan = domainMax - domainMin || 1;
  const xFor = index => pad + index / Math.max(values.length - 1, 1) * (width - pad * 2);
  const yFor = value => pad + (domainMax - value) / domainSpan * (height - pad * 2);
  const points = values.map((value, index) => [xFor(index), yFor(value)]);
  const labels = [0, Math.floor((items.length - 1) / 2), items.length - 1].filter((value, index, all) => all.indexOf(value) === index);
  const labelSvg = labels.map(index => {
    const [x] = points[index];
    const pointTime = isGranularHeartHistory() ? new Date(items[index].time) : new Date(`${historyDate(items[index])}T12:00:00`);
    const value = isGranularHeartHistory()
      ? pointTime.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : pointTime.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `<text x="${x}" y="322" text-anchor="${index === 0 ? "start" : index === items.length - 1 ? "end" : "middle"}">${value}</text>`;
  }).join("");

  let marks;
  if (spec.kind === "bar") {
    const barWidth = Math.max(2, (width - pad * 2) / values.length * .68);
    const baseline = height - pad;
    marks = points.map(([x, y]) => `<rect class="bar" x="${x - barWidth / 2}" y="${y}" width="${barWidth}" height="${Math.max(2, baseline - y)}"/>`).join("");
  } else {
    const line = points.map(([x, y], index) => `${index ? "L" : "M"}${x},${y}`).join(" ");
    let range = "";
    if (historyMetric === "heart" && items.some(item => Number.isFinite(item.min) && Number.isFinite(item.max))) {
      const upper = items.map((item, index) => `${index ? "L" : "M"}${points[index][0]},${yFor(item.max ?? item.value)}`).join(" ");
      const lower = [...items].reverse().map((item, reverseIndex) => {
        const index = items.length - reverseIndex - 1;
        return `L${points[index][0]},${yFor(item.min ?? item.value)}`;
      }).join(" ");
      range = `<path class="range" d="${upper} ${lower} Z"/>`;
    }
    const [lastX, lastY] = points.at(-1);
    marks = `${range}<path class="line" d="${line}"/><circle class="dot" cx="${lastX}" cy="${lastY}" r="4"/>`;
  }
  $("#historyChart").innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${spec.title}, ${historyRangeLabels[historyRange].toLowerCase()} chart">${marks}${labelSvg}</svg>`;
}

async function loadHistory(silent = false) {
  const requestId = ++historyRequestId;
  const requestedRange = historyRange;
  const granularHeart = isGranularHeartHistory(requestedRange);
  const liveHeart = isLiveHeartHistory(requestedRange);
  clearTimeout(historyRefreshTimer);
  const cacheKey = `${historyMetric}:${requestedRange}`;
  if (!silent) {
    $("#historyChart").innerHTML = `<span class="history-loading">Loading ${granularHeart ? "BPM buckets" : "daily history"}…</span>`;
    $("#historyLegend").hidden = true;
  }
  try {
    let data = liveHeart || insightMetricKeys.has(historyMetric) ? null : historyCache.get(cacheKey);
    if (!data) {
      if (insightMetricKeys.has(historyMetric)) {
        data = insightWindow(await loadInsights(90, false), Number.parseInt(requestedRange, 10));
      } else {
        const response = await fetch(granularHeart
          ? `/api/heart-history?range=${encodeURIComponent(requestedRange)}`
          : `/api/history?days=${Number.parseInt(requestedRange, 10)}`);
        data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load health history");
        historyCache.set(cacheKey, data);
      }
    }
    if (requestId !== historyRequestId) return;
    renderHistory(data);
  } catch (error) {
    if (requestId !== historyRequestId) return;
    const message = document.createElement("span");
    message.className = "history-empty";
    message.textContent = error.message;
    $("#historyChart").replaceChildren(message);
    $("#historyStats").innerHTML = "";
    $("#historyLegend").hidden = true;
  } finally {
    if (requestId === historyRequestId && liveHeart && $("#historyDialog").open) {
      historyRefreshTimer = setTimeout(() => loadHistory(true), 15000);
    }
  }
}

function openHistory(metric) {
  historyMetric = metric === "movement" ? movementMetric : metric;
  historyRange = historyMetric === "heart" ? "1h" : "7d";
  $$('[data-history-range]').forEach(button => {
    button.hidden = button.hasAttribute("data-heart-only") && historyMetric !== "heart";
    button.classList.toggle("active", button.dataset.historyRange === historyRange);
  });
  const dialog = $("#historyDialog");
  if (!dialog.open) dialog.showModal();
  loadHistory();
}

function showConnectionNeeded() {
  landscape?.setSignedOut(true);
  const button = $("#connectButton");
  button.textContent = "Connect Google";
  button.href = "/auth/login";
  button.removeAttribute("aria-disabled");
  if (heartMode !== "bluetooth") $("#syncText").textContent = "Google sign-in needed";
  if (!dashboard) $("#readinessLabel").textContent = "Waiting for data";
}

async function loadDashboard() {
  $("#refreshButton").classList.add("spinning");
  try {
    const response = await fetch("/api/dashboard");
    const data = await response.json();
    if (data.needsConnection) showConnectionNeeded();
    if (!response.ok) throw new Error(data.error || "Could not load health data");
    render(data);
  } catch (error) { toast(error.message); }
  finally { $("#refreshButton").classList.remove("spinning"); }
}

async function loadHeartRate() {
  if (!dashboard || dashboard.mode !== "live" || heartMode === "bluetooth" || heartRefreshInFlight) return;
  heartRefreshInFlight = true;
  try {
    const response = await fetch("/api/heart-rate");
    const data = await response.json();
    if (data.needsConnection) showConnectionNeeded();
    if (!response.ok) throw new Error(data.error || "Could not refresh heart rate");
    cloudHeartCheckedAt = data.generatedAt;
    dashboard.series.heart = data.heart;
    renderHeartCard(data.heart);
  } catch (error) {
    console.warn(error.message);
  } finally {
    heartRefreshInFlight = false;
  }
}

$$('[data-series]').forEach(button => button.addEventListener("click", () => {
  $$('[data-series]').forEach(item => item.classList.toggle("active", item === button));
  movementMetric = button.dataset.series;
  renderMovement();
}));
$$('[data-detail]').forEach(element => {
  element.addEventListener("click", event => {
    if (event.target.closest("button, a")) return;
    openHistory(element.dataset.detail);
  });
  element.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target.closest("button, a")) return;
    event.preventDefault();
    openHistory(element.dataset.detail);
  });
});
$$('[data-history-range]').forEach(button => button.addEventListener("click", () => {
  historyRange = button.dataset.historyRange;
  $$('[data-history-range]').forEach(item => item.classList.toggle("active", item === button));
  loadHistory();
}));
function closeHistory() {
  clearTimeout(historyRefreshTimer);
  $("#historyDialog").close();
}

$("#historyClose").addEventListener("click", closeHistory);
$("#historyDialog").addEventListener("click", event => {
  if (event.target === $("#historyDialog")) closeHistory();
});
$("#historyDialog").addEventListener("close", () => clearTimeout(historyRefreshTimer));
$("#refreshButton").addEventListener("click", async () => {
  historyCache.clear();
  insightsCache.clear();
  timeline.refresh();
  panels.refresh();
  landscape.load();
  await loadDashboard();
  await loadHeartRate();
  await loadInsights().catch(() => {});
});
$("#bluetoothButton").addEventListener("click", connectBluetooth);
$("#backgroundToggle").addEventListener("click", () => {
  animatedBackground = !animatedBackground;
  setAnimatedBackground(animatedBackground, true);
});
$("#signalGrid").addEventListener("click", event => {
  const card = event.target.closest("[data-detail]");
  if (card) openHistory(card.dataset.detail);
});
$("#signalGrid").addEventListener("keydown", event => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest("[data-detail]");
  if (!card) return;
  event.preventDefault();
  openHistory(card.dataset.detail);
});

const timeline = initTimeline({ specs: historySpecs, onDisconnected: showConnectionNeeded });
const panels = initPanels({ specs: historySpecs, timeline });
initTips();
landscape = initLandscape({ say: panels.say, onView: showView });
landscape.setEnabled(animatedBackground);
new ResizeObserver(() => { if (dashboard) renderMovement(); }).observe($("#movementChart"));

const query = new URLSearchParams(location.search);
if (query.get("setup") === "required") toast("Add Google OAuth credentials to .env, then restart the app.");
if (query.get("auth") === "failed") toast("Google connection failed. Check the OAuth client and redirect URI.");
loadDashboard().then(async () => {
  landscape.load();
  await loadHeartRate();
  loadInsights().catch(() => {});
  const detail = query.get("detail");
  if (historySpecs[detail]) openHistory(detail);
});
setInterval(loadHeartRate, 10000);
setInterval(updateCloudHeartStatus, 1000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) loadHeartRate();
});
