import { CUMULATIVE, metricKind, standing, usualRange, withoutStrays } from "/analysis.js?v=4";
import { icon, paint, pixelate, PIXEL, styleOf } from "/art.js?v=2";
const DAY = 86400000;
const PRESETS = { "2W": 13, "1M": 30, "3M": 91, "1Y": 365 };
const MIN_SPAN = 7;
// Logged by hand every so often, so a gap of weeks is not missing data.
const SPARSE = new Set(["weight", "bodyFat", "bloodGlucose", "coreTemperature", "cardio"]);
const FACTS = ["steps", "sleepDuration", "restingHeart", "hrv", "spo2", "respiratory", "distance", "activeEnergy", "zoneMinutes", "temperature"];
// These get a button; the rest are in the menu beside them.
const FEATURED = ["workouts", "steps", "sleepDuration", "heart", "activeEnergy", "hrv", "respiratory"];
const SHORT = { sleepDuration: "Sleep", heart: "Heart rate", hrv: "HRV", respiratory: "Breathing" };
const VIEW_KEY = "health:graph-view";
const METRIC_KEYS = ["workouts", "steps", "heart", "restingHeart", "sleepDuration", "hrv", "activeEnergy", "totalCalories", "distance", "activeMinutes", "zoneMinutes", "sleepEfficiency", "deepSleep", "remSleep", "spo2", "respiratory", "temperature", "cardio", "weight", "bodyFat", "bloodGlucose", "coreTemperature", "floors", "altitude"];

const $ = selector => document.querySelector(selector);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const dayOf = date => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const keyOf = day => new Date(day * DAY).toISOString().slice(0, 10);
const label = (day, options) => new Date(day * DAY).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
const clock = time => new Date(time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const escape = text => String(text).replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);

function today() {
  const now = new Date();
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY);
}

function ticks(low, high, count = 4) {
  const rough = (high - low || 1) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find(factor => factor * power >= rough) * power;
  const values = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step * 1e-6; value += step) values.push(Number(value.toFixed(6)));
  return values;
}

/* A graph is artwork on a canvas with its axes and marks drawn over it. */
function layers(host) {
  const canvas = document.createElement("canvas"), front = document.createElement("div");
  canvas.className = "graph-art"; front.className = "graph-front";
  host.replaceChildren(canvas, front);
  return { canvas, front, key: "" };
}

export function initTimeline({ specs, onDisconnected, onSelect = () => {} }) {
  const chart = $("#timelineChart"), overview = $("#timelineOverview"), tip = $("#timelineTip");
  const status = $("#timelineStatus"), dayPanel = $("#timelineDay"), dateInput = $("#timelineDate");
  const timelines = new Map(), moments = new Map();
  let metric = "workouts", items = [], view = [today() - PRESETS[innerWidth < 700 ? "2W" : "1M"], today()], selected = null, drawn = true, version = 0;
  try { drawn = localStorage.getItem(VIEW_KEY) !== "plain"; } catch {}
  let earliest = Infinity, started = false, requestId = 0, momentTimer, momentAbort, moment = null, hover = null, drag = null;

  const chartLayers = layers(chart), dayLayers = { heart: layers($("#timelineHeart")), steps: layers($("#timelineSteps")) };
  $("#timelineMetric").replaceChildren(new Option("More metrics", ""), ...METRIC_KEYS.filter(key => !FEATURED.includes(key)).map(key => new Option(specs[key].title, key)));
  $("#timelineMetrics").prepend(...FEATURED.map(key => {
    const button = document.createElement("button"); button.type = "button"; button.dataset.metric = button.dataset.tone = key;
    button.append(icon(key), SHORT[key] || specs[key].title); button.addEventListener("click", () => setMetric(key)); return button;
  }));

  const spec = () => specs[metric];
  const number = (value, digits) => Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const hours = value => { const minutes = Math.round(value * 60); return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };
  const show = (value, from = spec(), unit = true) => from === specs.sleepDuration ? hours(value) : `${number(value, from.digits)}${unit ? ` ${from.unit}` : ""}`;
  const domain = () => {
    const end = today();
    return [Math.min(earliest, end - 30), end];
  };

  async function getJson(url, signal) {
    const response = await fetch(url, { signal });
    const data = await response.json();
    if (data.needsConnection) onDisconnected();
    if (!response.ok) throw new Error(data.error || "Could not load history");
    return data;
  }

  function setView(from, to) {
    const [first, final] = domain();
    const span = clamp(Math.round(to - from), Math.min(MIN_SPAN, final - first), final - first);
    const start = clamp(Math.round(from), first, final - span);
    view = [start, start + span];
    draw();
  }

  function reveal(day) {
    const span = view[1] - view[0];
    if (day < view[0] || day > view[1]) setView(day - span / 2, day + span / 2);
    else draw();
  }

  // Too many days to draw one mark each: average them into weeks or 30-day blocks.
  function bin(list, size) {
    if (size === 1) return list;
    const groups = new Map();
    for (const item of list) {
      const start = Math.floor(item.day / size) * size;
      if (!groups.has(start)) groups.set(start, []);
      groups.get(start).push(item);
    }
    return [...groups].map(([start, group]) => ({
      day: start + (size - 1) / 2,
      start,
      count: group.length,
      value: group.reduce((sum, item) => sum + item.value, 0) / (metric === "workouts" ? 1 : group.length),
      ...(group.some(item => Number.isFinite(item.min)) ? { min: Math.min(...group.map(item => item.min ?? item.value)), max: Math.max(...group.map(item => item.max ?? item.value)) } : {})
    }));
  }
  const binSize = (span, width) => span > width * 2 ? 30 : span > width / 3 ? 7 : 1;

  function marks(list, size, x, y, base, step) {
    if (spec().kind === "bar") {
      const slot = step * size, width = Math.max(1, Math.min(6, Math.floor(slot / PIXEL) - (slot > PIXEL * 2 ? 1 : 0))) * PIXEL;
      return list.map(item => {
        const tall = Math.max(item.value > 0 ? 1 : 0, Math.round((base - y(item.value)) / PIXEL)) * PIXEL;
        return `<rect class="bar" x="${Math.round((x(item.day) - width / 2) / PIXEL) * PIXEL}" y="${base - tall}" width="${width}" height="${tall}"/>`;
      }).join("");
    }
    const maxGap = SPARSE.has(metric) ? 60 : size * 1.5 + 1;
    const runs = [];
    for (const item of list) {
      const run = runs.at(-1);
      if (run && item.day - run.at(-1).day <= maxGap) run.push(item);
      else runs.push([item]);
    }
    const line = (run, keys) => run.map(item => [x(item.day), ...keys.map(key => y(item[key] ?? item.value))].join()).join(" ");
    return runs.map(run => {
      if (run.length === 1) return `<path class="dot" data-dot="${line(run, ["value"])}"/>`;
      const band = Number.isFinite(run[0].min) ? `<path class="band" data-band="${line(run, ["max", "min"])}"/>` : "";
      return `${band}<path class="line" data-line="${line(run, ["value"])}"/>`;
    }).join("");
  }

  function scaleFor(list) {
    const values = list.flatMap(item => [item.value, item.min ?? item.value, item.max ?? item.value]);
    if (!values.length) return [0, 1];
    let low = Math.min(...values), high = Math.max(...values);
    if (spec().kind === "bar") return [0, high * 1.06 || 1];
    const pad = (high - low) * .1 || 1;
    return [low - pad, high + pad];
  }

  let plot;
  function drawChart() {
    const width = chart.clientWidth, height = Math.max(318, PIXEL * 76), left = 4, right = 52, top = 20, base = height - 28;
    if (!width) return;
    const [from, to] = view, step = (width - left - right) / (to - from + 1);
    const x = day => left + (day - from + .5) * step;
    const size = binSize(to - from, width);
    const list = bin(items.filter(item => item.day >= from && item.day <= to), size);
    const [low, high] = scaleFor(list);
    const y = value => top + (high - value) / (high - low) * (base - top);
    plot = { x, y, list, size, left, right, width, step, top, base };
    const grid = list.length ? ticks(low, high).map(value => `<line class="grid" x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}"/><text x="${width - right + 8}" y="${y(value) + 4}">${value.toLocaleString()}</text>`).join("") : "";
    const count = Math.max(2, Math.min(7, Math.floor(width / 120)));
    const options = to - from > 400 ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" };
    const labels = Array.from({ length: count }, (_, index) => {
      const day = Math.round(from + (to - from) * index / (count - 1));
      return `<text x="${index === 0 ? left : index === count - 1 ? width - right : x(day)}" y="${height - 6}" text-anchor="${index === 0 ? "start" : index === count - 1 ? "end" : "middle"}">${label(day, options)}</text>`;
    }).join("");
    const picked = selected !== null && selected >= from && selected <= to ? `<rect class="picked" x="${x(selected) - Math.max(step, 3) / 2}" y="${top}" width="${Math.max(step, 3)}" height="${base - top}"/>` : "";
    const cross = hover ? `<line class="cross" x1="${x(hover.day)}" x2="${x(hover.day)}" y1="${top}" y2="${base}"/>` : "";
    const art = drawn && list.length > 0, key = [art, metric, from, to, width, version, PIXEL].join();
    chart.classList.toggle("drawn", art);
    if (art && key !== chartLayers.key) {
      const sorted = list.map(item => item.value).sort((a, b) => a - b);
      paint(chartLayers.canvas, { width: width - right + 6, height, base, style: styleOf(metric), slot: step * size, gap: SPARSE.has(metric) ? 60 : size * 1.5 + 1, capAbove: metricKind(metric) === "heart" ? y(sorted[Math.floor(sorted.length * .8)]) : -1,
        items: list.map(item => ({ x: x(item.day), y: y(item.value), at: item.day, value: item.value, seed: Math.floor(item.day), ...(Number.isFinite(item.max) ? { far: y(item.max) } : {}) })) });
    }
    chartLayers.key = key; chart.style.minHeight = `${height}px`;
    chartLayers.front.innerHTML = `<svg width="${width}" height="${height}" aria-hidden="true"><defs><clipPath id="timelinePlot"><rect x="${left}" y="0" width="${width - left - right}" height="${height}"/></clipPath></defs>${grid}<g clip-path="url(#timelinePlot)">${picked}${art ? "" : marks(list, size, x, y, base, step)}${cross}</g>${labels}</svg>${list.length ? "" : `<p class="timeline-empty">${items.length ? "Nothing recorded in this stretch." : "No history recorded for this metric."}</p>`}`;
    pixelate(chartLayers.front);
    chart.setAttribute("aria-label", `${spec().title} from ${label(from, { dateStyle: "medium" })} to ${label(to, { dateStyle: "medium" })}. Arrow keys change the selected day.`);
    $("#timelineScale").textContent = size === 1 ? "Daily values" : `${size === 7 ? "Weekly" : "30-day"} ${metric === "workouts" ? "totals" : "averages"}, zoom in for days`;
  }

  let strip;
  function drawOverview() {
    const width = overview.clientWidth, height = 56;
    if (!width) return;
    const [first, final] = domain(), step = width / (final - first + 1);
    const x = day => (day - first + .5) * step;
    const size = binSize(final - first, width), list = bin(items, size);
    const [low, high] = scaleFor(list);
    const y = value => 6 + (high - value) / (high - low) * (height - 8);
    const start = (view[0] - first) * step, end = (view[1] - first + 1) * step;
    strip = { first, step, start, end };
    overview.innerHTML = `<svg width="${width}" height="${height}" aria-hidden="true">${marks(list, size, x, y, height - 2, step)}
      <rect class="shade" x="0" y="0" width="${start}" height="${height}"/><rect class="shade" x="${end}" y="0" width="${Math.max(0, width - end)}" height="${height}"/>
      <rect class="window" x="${start + .5}" y=".5" width="${Math.max(2, end - start - 1)}" height="${height - 1}"/>
      <rect class="grip" x="${clamp(start - 2, 0, width - 5)}" y="18" width="5" height="20"/><rect class="grip" x="${clamp(end - 3, 0, width - 5)}" y="18" width="5" height="20"/></svg>`;
    pixelate(overview);
    $("#timelineFirst").textContent = items.length ? label(first, { month: "short", day: "numeric", year: "numeric" }) : "";
    $("#timelineSpan").textContent = `${label(view[0], { month: "short", day: "numeric", year: "numeric" })} – ${label(view[1], { month: "short", day: "numeric", year: "numeric" })}`;
    const span = view[1] - view[0];
    document.querySelectorAll("[data-timeline-span]").forEach(button => {
      const preset = button.dataset.timelineSpan;
      button.classList.toggle("active", preset === "All" ? span === final - first : span === PRESETS[preset] && span !== final - first);
    });
    $("#timelineEarlier").disabled = view[0] <= first;
    $("#timelineLater").disabled = view[1] >= final;
  }

  function drawTable() {
    if (!$("#timelineTable").open) return;
    const rows = items.filter(item => item.day >= view[0] && item.day <= view[1]).reverse();
    $("#timelineRows").innerHTML = rows.map(item => `<tr><td>${label(item.day, { dateStyle: "medium" })}</td><td>${show(item.value)}${Number.isFinite(item.min) ? ` (${number(item.min, 0)}–${number(item.max, 0)})` : ""}</td></tr>`).join("");
  }

  /* The chosen day in words, and what is typical in the stretch on show. */
  function drawReadout() {
    if (selected === null) return;
    const date = keyOf(selected), item = items.find(entry => entry.day === selected), usual = metric === "workouts" ? null : usualRange(items, date);
    const state = item ? standing(metric, item.value, usual, selected === today()) : null, when = label(selected, { weekday: "long", month: "long", day: "numeric", ...(date.slice(0, 4) === keyOf(today()).slice(0, 4) ? {} : { year: "numeric" }) });
    const range = usual ? `${show(usual.low, spec(), false)} to ${show(usual.high, spec())}` : "";
    $("#timelineValue").textContent = item ? show(item.value) : metric === "workouts" ? "No workout" : "No reading";
    $("#timelineContext").textContent = `${when}${item?.note ? `: ${item.note}` : ""}. ${!usual ? "" : state === "above" || state === "below" ? `${state === "above" ? "Above" : "Below"} the usual ${range}.` : state === "pending" ? `So far; a full day is usually ${range}.` : item ? `Within the usual ${range}.` : `Usually ${range}.`}`;
    const inView = items.filter(entry => entry.day >= view[0] && entry.day <= view[1] && !(CUMULATIVE.has(metric) && entry.day === today()));
    const total = inView.reduce((sum, entry) => sum + entry.value, 0);
    $("#timelineAverage").textContent = !inView.length ? "" : metric === "workouts" ? `${hours(total / 60)} on ${inView.length} ${inView.length === 1 ? "day" : "days"} in view` : `${show(total / inView.length)} on average in view`;
  }

  function draw() { drawChart(); drawOverview(); drawTable(); drawReadout(); }

  function showTip(host, x, value, detail) {
    const strong = document.createElement("strong"), span = document.createElement("span");
    strong.textContent = value;
    span.textContent = detail;
    tip.replaceChildren(strong, span);
    tip.hidden = false;
    const box = host.getBoundingClientRect(), section = $("#timelineSection").getBoundingClientRect();
    tip.style.left = `${clamp(box.left - section.left + x - tip.offsetWidth / 2, 8, section.width - tip.offsetWidth - 8)}px`;
    tip.style.top = `${box.top - section.top - tip.offsetHeight + 8}px`;
  }

  const nearest = (list, target, at) => list.reduce((best, item) => !best || Math.abs(at(item) - target) < Math.abs(at(best) - target) ? item : best, null);
  const localX = (event, host) => event.clientX - host.getBoundingClientRect().left;
  const dayAt = px => clamp(Math.floor((px - plot.left) / plot.step) + view[0], view[0], view[1]);

  async function fetchItems(key) {
    if (!timelines.has(key)) {
      const pending = getJson(`/api/timeline?metric=${key}`).then(data => withoutStrays(data.items).map(item => ({ ...item, day: dayOf(item.date) })));
      timelines.set(key, pending);
      pending.catch(() => { if (timelines.get(key) === pending) timelines.delete(key); });
    }
    return (await timelines.get(key)).filter(item => item.day <= today());
  }

  async function loadTimeline() {
    const id = ++requestId, wanted = metric;
    chart.classList.add("loading");
    $("#timelineValue").dataset.tone = wanted;
    chart.dataset.kind = overview.dataset.kind = metricKind(wanted);
    document.querySelectorAll("#timelineMetrics [data-metric]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.metric === wanted)));
    $("#timelineMetric").value = FEATURED.includes(wanted) ? "" : wanted; $("#timelineMetric").classList.toggle("active", !FEATURED.includes(wanted));
    if (!timelines.has(wanted)) { items = []; version += 1; hover = null; draw(); $("#timelineValue").textContent = "Loading"; $("#timelineContext").textContent = $("#timelineAverage").textContent = ""; $(".timeline-chart .timeline-empty")?.remove(); }
    status.textContent = timelines.has(wanted) ? "" : `Loading all recorded ${specs[wanted].title.toLowerCase()}…`;
    try {
      const loaded = await fetchItems(wanted);
      if (id !== requestId) return;
      items = loaded; version += 1; earliest = Math.min(earliest, items[0]?.day ?? Infinity);
      const first = items[0];
      status.textContent = first ? `${items.length.toLocaleString()} recorded ${items.length === 1 ? "day" : "days"} since ${label(first.day, { dateStyle: "medium" })}` : "Nothing recorded yet";
      dateInput.min = keyOf(domain()[0]);
      dateInput.max = keyOf(today());
      hover = null;
      setView(...view);
      if (!opened) { opened = true; select(selected ?? today(), true); }
    } catch (error) {
      if (id !== requestId) return;
      items = []; version += 1;
      draw();
      status.textContent = error.message;
    } finally {
      if (id === requestId) chart.classList.remove("loading");
    }
  }

  let opened = false;
  function select(day, quiet = false) {
    selected = clamp(day, Math.min(day, domain()[0]), today());
    if (!quiet) onSelect(keyOf(selected));
    dateInput.value = keyOf(selected);
    $("#timelineDayTitle").textContent = label(selected, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    $("#timelineNext").disabled = selected >= today();
    $("#timelinePrevious").disabled = selected <= domain()[0];
    reveal(selected);
    // Wait for seeking to settle so skimming does not fetch every day passed over.
    clearTimeout(momentTimer);
    momentAbort?.abort();
    dayPanel.classList.add("loading");
    const key = keyOf(selected);
    momentTimer = setTimeout(() => loadMoment(key), moments.has(key) ? 0 : 280);
  }

  async function loadMoment(date) {
    const controller = momentAbort = new AbortController();
    const message = $("#timelineDayStatus");
    try {
      if (!moments.has(date)) {
        message.textContent = "Fetching this day…";
        const [year, month, day] = date.split("-").map(Number);
        const start = new Date(year, month - 1, day).getTime(), end = new Date(year, month - 1, day + 1).getTime();
        const data = await getJson(`/api/moment?date=${date}&start=${start}&end=${end}`, controller.signal);
        const loaded = { ...data, start, end };
        // Partial results and today can still change, so ask again next time.
        if (data.unavailable.length || dayOf(date) >= today() - 1) moment = loaded;
        else moments.set(date, loaded);
        if (controller.signal.aborted) return;
        moment = loaded;
      } else moment = moments.get(date);
      message.textContent = moment.unavailable.length ? `${moment.unavailable.length} signals could not be loaded for this day.` : "";
      renderMoment();
    } catch (error) {
      if (error.name === "AbortError") return;
      moment = null;
      renderMoment();
      message.textContent = error.message;
    }
    dayPanel.classList.remove("loading");
  }

  function renderMoment() {
    const facts = moment ? FACTS.filter(key => Number.isFinite(moment.daily[key])) : [];
    $("#timelineFacts").innerHTML = facts.map(key => `<div><dt>${specs[key].title}</dt><dd>${specs[key].signed && moment.daily[key] > 0 ? "+" : ""}${number(moment.daily[key], specs[key].digits)} <small>${specs[key].unit}</small></dd></div>`).join("");
    const events = moment ? [
      ...moment.series.sleep.map(item => ({ ...item, title: "Asleep" })),
      ...moment.series.exercise.map(item => ({ ...item, title: item.title === item.title.toUpperCase() ? item.title.replaceAll("_", " ").toLowerCase().replace(/^./, char => char.toUpperCase()) : item.title }))
    ].filter(item => Date.parse(item.start) < moment.end).sort((left, right) => Date.parse(left.start) - Date.parse(right.start)) : [];
    $("#timelineEvents").textContent = events.map(item => `${item.title} ${clock(item.start)}${item.end ? `–${clock(item.end)}` : ""}`).join(" · ");
    drawDayChart($("#timelineHeart"), "heart");
    drawDayChart($("#timelineSteps"), "steps");
  }

  function setMetric(key) { metric = key; if (started) loadTimeline(); }

  function drawDayChart(host, kind, at = null) {
    const layer = dayLayers[kind], width = host.clientWidth, height = Math.max(kind === "heart" ? 220 : 150, PIXEL * (kind === "heart" ? 54 : 38)), left = 4, right = 52, top = 12, base = height - 24;
    const list = moment?.series[kind] || [];
    if (!list.length || !width) {
      layer.canvas.width = 0; layer.canvas.style.height = "0"; layer.key = "";
      layer.front.innerHTML = `<p class="timeline-empty small">${kind === "heart" ? "No heart rate" : "No steps"} recorded this day.</p>`;
      return;
    }
    const { start, end } = moment;
    const x = time => left + clamp((time - start) / (end - start), 0, 1) * (width - left - right);
    const values = list.flatMap(item => [item.min ?? item.value, item.max ?? item.value]);
    const low = kind === "steps" ? 0 : Math.min(...values) - 6, high = Math.max(...values) + (kind === "steps" ? 0 : 6) || 1;
    const y = value => top + (high - value) / (high - low) * (base - top);
    const grid = ticks(low, high, kind === "heart" ? 4 : 2).map(value => `<line class="grid" x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}"/><text x="${width - right + 8}" y="${y(value) + 4}">${value.toLocaleString()}</text>`).join("");
    const hours = [0, 6, 12, 18, 24].map(hour => `<text x="${x(start + hour * 3600000)}" y="${height - 5}" text-anchor="${hour === 0 ? "start" : hour === 24 ? "end" : "middle"}">${hour === 0 || hour === 24 ? "12 AM" : hour === 12 ? "Noon" : `${hour % 12} ${hour < 12 ? "AM" : "PM"}`}</text>`).join("");
    let body;
    const key = [moment.date, moment.generatedAt, width, PIXEL].join();
    if (drawn && key !== layer.key) paint(layer.canvas, {
      width: width - right + 6, height, base, slot: (width - left - right) / 24, gap: 15 * 60000, capAbove: y(100), style: styleOf(kind),
      sky: kind === "heart" ? moment.series.sleep.map(item => [x(Date.parse(item.start)), x(Date.parse(item.end))]).filter(item => item[1] - item[0] > 2) : [],
      items: list.map((item, index) => { const time = Date.parse(item.time); return { x: x(time + (kind === "steps" ? 1800000 : 0)), y: y(item.value), at: time, value: item.value, seed: index, ...(Number.isFinite(item.max) ? { far: y(item.max) } : {}) }; })
    });
    layer.key = drawn ? key : ""; host.classList.toggle("drawn", drawn);
    if (drawn) body = "";
    else if (kind === "heart") {
      const sleep = moment.series.sleep.map(item => {
        const from = x(Date.parse(item.start)), to = x(Date.parse(item.end));
        return to - from < 1 ? "" : `<rect class="asleep" x="${from}" y="${top}" width="${to - from}" height="${base - top}"/>${to - from > 60 ? `<text x="${from + 7}" y="${top + 14}">Asleep</text>` : ""}`;
      }).join("");
      const runs = [];
      for (const item of list) {
        const run = runs.at(-1);
        if (run && Date.parse(item.time) - Date.parse(run.at(-1).time) <= 15 * 60000) run.push(item); else runs.push([item]);
      }
      const line = (run, keys) => run.map(item => [x(Date.parse(item.time)), ...keys.map(key => y(item[key] ?? item.value))].join()).join(" ");
      body = sleep + runs.map(run => run.length === 1 ? `<path class="dot" data-dot="${line(run, ["value"])}"/>` : `<path class="band" data-band="${line(run, ["max", "min"])}"/><path class="line" data-line="${line(run, ["value"])}"/>`).join("");
    } else {
      const wide = Math.max(1, Math.round((width - left - right) / ((end - start) / 3600000) / PIXEL) - 1) * PIXEL;
      body = list.map(item => { const tall = Math.max(1, Math.round((base - y(item.value)) / PIXEL)) * PIXEL; return `<rect class="bar" x="${Math.round(x(Date.parse(item.time)) / PIXEL) * PIXEL}" y="${base - tall}" width="${wide}" height="${tall}"/>`; }).join("");
    }
    const offset = kind === "steps" ? 1800000 : 0;
    const cross = at === null ? "" : `<line class="cross" x1="${x(at + offset)}" x2="${x(at + offset)}" y1="${top}" y2="${base}"/>`;
    layer.front.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="${kind === "heart" ? "Heart rate" : "Steps per hour"} on ${escape($("#timelineDayTitle").textContent)}">${grid}${body}${cross}${hours}</svg>`;
    pixelate(layer.front);
    host.scale = { start, end, left, right, width, offset, x };
  }

  for (const [host, kind] of [[$("#timelineHeart"), "heart"], [$("#timelineSteps"), "steps"]]) {
    host.addEventListener("pointermove", event => {
      const list = moment?.series[kind];
      if (!list?.length || !host.scale) return;
      const { start, end, left, right, width, offset, x } = host.scale;
      const time = start + (localX(event, host) - left) / (width - left - right) * (end - start);
      const item = nearest(list, time - offset, entry => Date.parse(entry.time));
      const at = Date.parse(item.time);
      drawDayChart(host, kind, at);
      showTip(host, x(at + offset), kind === "heart" ? `${number(item.value, 0)} bpm` : `${number(item.value, 0)} steps`,
        kind === "heart" ? `${clock(at)} · range ${number(item.min ?? item.value, 0)}–${number(item.max ?? item.value, 0)}` : `${clock(at)}–${clock(at + 3600000)}`);
    });
    host.addEventListener("pointerleave", () => { tip.hidden = true; drawDayChart(host, kind); });
  }

  chart.addEventListener("pointerdown", event => {
    if (event.button || !plot) return;
    drag = { x: event.clientX, view: [...view], moved: false };
    chart.setPointerCapture(event.pointerId);
  });
  chart.addEventListener("pointermove", event => {
    if (!plot) return;
    if (drag) {
      const delta = event.clientX - drag.x;
      if (Math.abs(delta) > 4) drag.moved = true;
      if (drag.moved) {
        hover = null;
        tip.hidden = true;
        chart.classList.add("dragging");
        const days = delta / plot.step;
        setView(drag.view[0] - days, drag.view[1] - days);
      }
      return;
    }
    const px = localX(event, chart);
    hover = nearest(plot.list, dayAt(px), item => item.day);
    if (!hover) return;
    drawChart();
    const range = hover.note ? ` · ${hover.note}` : Number.isFinite(hover.min) ? ` · range ${number(hover.min, 0)}–${number(hover.max, 0)}` : "";
    const when = plot.size === 1 ? label(hover.day, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
      : `${metric === "workouts" ? "Total for" : "Average of"} ${hover.count} ${hover.count === 1 ? "day" : "days"} from ${label(hover.start, { month: "short", day: "numeric", year: "numeric" })}`;
    showTip(chart, plot.x(hover.day), show(hover.value), when + range);
  });
  const endDrag = event => {
    if (!drag) return;
    const wasClick = !drag.moved && event.type === "pointerup";
    drag = null;
    chart.classList.remove("dragging");
    if (wasClick) select(dayAt(localX(event, chart)));
  };
  chart.addEventListener("pointerup", endDrag);
  chart.addEventListener("pointercancel", endDrag);
  chart.addEventListener("pointerleave", () => { hover = null; tip.hidden = true; drawChart(); });
  chart.addEventListener("wheel", event => {
    if (!plot) return;
    const zooming = event.ctrlKey || event.metaKey;
    if (!zooming && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    const span = view[1] - view[0];
    if (!zooming) {
      const days = Math.sign(event.deltaX) * Math.max(1, Math.abs(event.deltaX) / plot.step);
      return setView(view[0] + days, view[1] + days);
    }
    const anchor = dayAt(localX(event, chart)), factor = event.deltaY > 0 ? 1.25 : .8;
    const next = Math.max(MIN_SPAN, factor > 1 ? Math.ceil(span * factor) : Math.floor(span * factor));
    const from = anchor - (anchor - view[0]) / span * next;
    setView(from, from + next);
  }, { passive: false });
  chart.addEventListener("keydown", event => {
    const page = view[1] - view[0];
    const target = { ArrowLeft: selected - 1, ArrowRight: selected + 1, PageUp: selected - page, PageDown: selected + page, Home: domain()[0], End: today() }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  });

  overview.addEventListener("pointerdown", event => {
    if (event.button || !strip) return;
    const px = localX(event, overview);
    const grab = event.pointerType === "touch" ? 20 : 9;
    let mode = Math.abs(px - strip.start) < grab ? "start" : Math.abs(px - strip.end) < grab ? "end" : "move";
    if (mode === "move" && (px < strip.start || px > strip.end)) {
      const span = view[1] - view[0], center = strip.first + px / strip.step;
      setView(center - span / 2, center + span / 2);
    }
    overview.drag = { mode, x: event.clientX, view: [...view] };
    overview.setPointerCapture(event.pointerId);
  });
  overview.addEventListener("pointermove", event => {
    if (!strip) return;
    const active = overview.drag;
    if (!active) {
      const px = localX(event, overview);
      overview.style.cursor = Math.min(Math.abs(px - strip.start), Math.abs(px - strip.end)) < 9 ? "ew-resize" : "grab";
      return;
    }
    const days = (event.clientX - active.x) / strip.step;
    const [first, final] = domain();
    if (active.mode === "start") setView(clamp(active.view[0] + days, first, active.view[1] - MIN_SPAN), active.view[1]);
    else if (active.mode === "end") setView(active.view[0], clamp(active.view[1] + days, active.view[0] + MIN_SPAN, final));
    else setView(active.view[0] + days, active.view[1] + days);
  });
  for (const type of ["pointerup", "pointercancel"]) overview.addEventListener(type, () => { overview.drag = null; });

  $("#timelineMetric").addEventListener("change", event => { if (event.target.value) setMetric(event.target.value); else event.target.value = FEATURED.includes(metric) ? "" : metric; });
  const setDrawn = next => {
    drawn = next;
    document.querySelectorAll("[data-graph-view]").forEach(button => { const on = (button.dataset.graphView === "drawn") === drawn; button.classList.toggle("active", on); button.setAttribute("aria-pressed", String(on)); });
    if (started) { draw(); if (moment) renderMoment(); }
  };
  document.querySelectorAll("[data-graph-view]").forEach(button => button.addEventListener("click", () => {
    setDrawn(button.dataset.graphView === "drawn");
    try { localStorage.setItem(VIEW_KEY, drawn ? "drawn" : "plain"); } catch {}
  }));
  setDrawn(drawn);
  document.querySelectorAll("[data-timeline-span]").forEach(button => button.addEventListener("click", () => {
    const [first, final] = domain(), span = PRESETS[button.dataset.timelineSpan];
    if (!span) return setView(first, final);
    const anchor = selected !== null && selected >= view[0] && selected <= view[1] ? selected : view[1];
    const end = Math.min(final, Math.round(anchor + span / 2));
    setView(end - span, end);
  }));
  const page = direction => { const span = view[1] - view[0]; setView(view[0] + direction * span, view[1] + direction * span); };
  $("#timelineEarlier").addEventListener("click", () => page(-1));
  $("#timelineLater").addEventListener("click", () => page(1));
  $("#timelinePrevious").addEventListener("click", () => select(selected - 1));
  $("#timelineNext").addEventListener("click", () => select(selected + 1));
  $("#timelineLatest").addEventListener("click", () => select(today()));
  dateInput.addEventListener("change", () => {
    if (dateInput.value) select(dayOf(dateInput.value));
    else if (selected !== null) dateInput.value = keyOf(selected);
  });
  $("#timelineTable").addEventListener("toggle", drawTable);

  let lastWidth = 0;
  new ResizeObserver(() => {
    if (!started || chart.clientWidth === lastWidth) return;
    lastWidth = chart.clientWidth;
    draw();
    if (moment) renderMoment();
  }).observe(chart);

  addEventListener("pixelchange", () => {
    document.querySelectorAll("#timelineMetrics [data-metric] canvas").forEach(old => old.replaceWith(icon(old.parentElement.dataset.metric)));
    if (started) { draw(); if (moment) renderMoment(); }
  });

  // Reading the full history is expensive, so wait until the section is close.
  new IntersectionObserver((entries, observer) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    if (started) return;
    started = true;
    loadTimeline();
  }, { rootMargin: "300px" }).observe($("#timelineSection"));

  return {
    load: fetchItems,
    /* Opens a metric on the graph, as the tags in the landscape do. */
    show(key) {
      setMetric(key);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      $("#timelineSection").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    },
    /* The sundial chose a day; keep up without reporting it back. */
    follow(date) {
      const day = dayOf(date);
      if (day === selected) return;
      if (opened) select(day, true); else selected = day;
    },
    async open(date) {
      if (!started) { started = true; selected = dayOf(date); await loadTimeline(); }
      select(dayOf(date));
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      dayPanel.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      $("#timelineDayTitle").focus({ preventScroll: true });
    },
    refresh() {
      if (!started) return;
      timelines.clear();
      moments.clear();
      loadTimeline().then(() => { if (selected !== null) select(selected); });
    }
  };
}
