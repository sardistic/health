import { nightQuality, usualRange, valueOn, readiness, shiftDate } from "/analysis.js?v=4";
import { flames, setPixel, sprite } from "/art.js?v=2";
import { almanac, daylight, meridian, phaseName } from "/sky.js?v=3";

/* Sard's day as one pixel landscape. The horizon runs midnight to midnight, the
   light follows the current time, and every element is driven by one metric.
   Scrolling moves the camera up and backwards over a ground plane, so the
   opening view recedes in perspective while the metrics pass over it.
   Scrolling up from the top travels the other way in time: first back through the
   hours, with the sun and moon where they really were, then faster and faster
   across the days, each one coming forward out of the ranges behind. */

const HOUR = 3600000, DAY = 24 * HOUR;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const hash = (x, y = 0) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(value => value / 16 - .47);
const TILE = 512;

/* Sky and light by sun elevation (sine), night to midday. */
const SKY = [
  [-1, [7, 11, 32], [24, 33, 66], .3], [-.3, [12, 17, 46], [36, 42, 80], .34], [-.12, [32, 34, 80], [120, 78, 108], .46],
  [.02, [62, 74, 132], [244, 150, 104], .7], [.18, [62, 118, 180], [240, 206, 166], .88], [.45, [42, 116, 186], [186, 222, 230], 1], [1, [34, 106, 182], [172, 218, 234], 1]
];
function skyAt(elevation) {
  let index = 1;
  while (index < SKY.length - 1 && elevation > SKY[index][0]) index += 1;
  const a = SKY[index - 1], b = SKY[index], t = clamp((elevation - a[0]) / (b[0] - a[0]), 0, 1);
  return { top: mix(a[1], b[1], t), low: mix(a[2], b[2], t), light: lerp(a[3], b[3], t) };
}
const clockTexts = [];
const clockText = hour => {
  const minutes = ((Math.floor(hour * 60 + .001) % 1440) + 1440) % 1440;
  return clockTexts[minutes] ||= new Date(Date.UTC(2020, 0, 1, 0, minutes)).toLocaleTimeString(undefined, { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
};
const hoursText = hours => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };
const whole = value => Math.round(value).toLocaleString();
const titleCase = text => text === text.toUpperCase() ? text.replaceAll("_", " ").toLowerCase().replace(/^./, char => char.toUpperCase()) : text;

/* The cabin is built at the size asked for, so its pixels stay as large as everything else's. */
const cabins = new Map();
function cabin(lit, size) {
  const wide = Math.max(7, Math.round(15 * size / 2) * 2 + 1), key = `${wide}${lit}`;
  if (!cabins.has(key)) {
    const part = share => Math.max(1, Math.round(wide * share)), wall = part(.6), roof = part(.4), door = part(.2), high = part(.4), pane = part(.26), tall = part(.2);
    const top = roof + part(.14), art = sprite(wide + 4, roof + wall, put => {
      if (wide > 17) put("#8d8478", part(.78), 0, part(.12), roof);
      for (let y = 0; y < roof; y += 1) { const half = Math.round(wide * .22 + (wide / 2 + 1 - wide * .22) * y / (roof - 1 || 1)); put(y ? "#6d4a3a" : "#cfd8d2", (wide + 3) / 2 - half, y, half * 2 + 1); }
      put("#8a5f45", 2, roof, wide, wall); for (let y = 2; y < wall; y += 3) put("#6f4a37", 2, roof + y, wide);
      put("#3a2a22", 2 + part(.62), roof + wall - high, door, high); put(lit ? "#ffe39a" : "#a8743c", 2 + part(.18), top, pane, tall);
    });
    art.pane = { x: 2 + part(.18), y: top, w: pane, h: tall }; cabins.set(key, art);
  }
  return cabins.get(key);
}
/* A 24-hour dial: noon at the top, morning on the left, evening on the right, the way a shadow turns in the north. */
const DIAL = 29;
/* Sine of the altitude at which the sun's upper edge meets the horizon. */
const SUNRISE = -.01454;
function paintDial(c, { hour, sky, nowHour, whole }) {
  const middle = DIAL >> 1, angle = at => at / 24 * Math.PI * 2 + Math.PI, hx = Math.sin(angle(hour)), hy = -Math.cos(angle(hour));
  const image = c.createImageData(DIAL, DIAL);
  for (let y = 0; y < DIAL; y += 1) for (let x = 0; x < DIAL; x += 1) {
    const dx = x - middle, dy = y - middle, r = Math.hypot(dx, dy);
    if (r > 14.4) continue;
    const at = 12 + Math.atan2(dx, -dy) / Math.PI * 12, nearest = Math.round(at), off = Math.abs(at - nearest) / 12 * Math.PI * r;
    /* The pale stone runs exactly from sunrise to sunset, so its share of the face is the day's share of 24 hours.
       A dusky band follows until the sun is six degrees down, when lights are needed, and the rest is night. */
    const height = sky.sun(at), day = height > SUNRISE ? 1 : 0;
    let color = (day ? [232, 218, 178] : height > -.1045 ? [150, 104, 112] : [48, 56, 98]).map(part => part + (hash(x, y) - .5) * 9);
    if (nearest % 3 === 0 && off < .6 && r > (nearest % 6 ? 10.6 : 8.6) && r < 12.6) color = day > .5 ? [84, 70, 48] : [226, 232, 246];
    if (r > 12.9) color = (dx + dy < 0 ? [176, 166, 140] : [92, 84, 68]).map(part => part * (day ? 1 : .62));
    const along = dx * hx + dy * hy, across = Math.abs(dx * hy - dy * hx);
    if (!whole && along > 0 && along < 11 && across < lerp(1.7, .6, along / 11)) color = day ? [16, 20, 24] : [8, 10, 22];
    if (along <= 0 && along > -3 && across < 1) color = [246, 190, 74];
    image.data.set([...color, 255], (y * DIAL + x) * 4);
  }
  c.putImageData(image, 0, 0);
  const spot = at => [Math.round(middle + Math.sin(angle(at)) * 11.4), Math.round(middle - Math.cos(angle(at)) * 11.4)];
  if (nowHour !== null) { const [x, y] = spot(nowHour); c.fillStyle = "#ff7a2c"; c.fillRect(x - 1, y - 1, 3, 3); }
  /* The moon stands where it is in the sky beside the sun: together when new, opposite when full. Both dim while below the horizon. */
  const put = (cx, cy, radius, color) => { for (let y = -radius; y <= radius; y += 1) for (let x = -radius; x <= radius; x += 1) if (x * x + y * y <= radius * radius + 1) { const tone = color(x, y); if (tone) { c.fillStyle = tone; c.fillRect(cx + x, cy + y, 1, 1); } } };
  const face = sky.face(hour), lit = litSide(face, 2), up = sky.moon(hour) > SUNRISE, [mx, my] = spot(whole ? sky.moonTop : hour - sky.trail(hour));
  put(mx, my, 3, () => "#1a2240"); put(mx, my, 2, (x, y) => lit(x, y) ? up ? "#f4f6ea" : "#a3abc4" : up ? "#4a5478" : "#39415f");
  const [sx, sy] = spot(hour), shining = sky.sun(hour) > SUNRISE;
  put(sx, sy, 3, () => shining ? "#7a4a10" : "#241c1a"); put(sx, sy, 2, () => shining ? "#ffd34f" : "#96683a");
}
/* Which pixels of a moon this size are lit, for its phase and the way its bright side faces. */
function litSide({ lit, facing }, radius) {
  const turn = facing * Math.PI / 180, bx = -Math.sin(turn), by = -Math.cos(turn), edge = 1 - 2 * lit;
  return (x, y) => { const along = x * bx + y * by, across = x * by - y * bx; return lit > .985 || lit > .015 && along > edge * Math.sqrt(Math.max(0, (radius + .5) ** 2 - across * across)); };
}

export function initLandscape({ onView = () => {} }) {
  const stage = document.querySelector("#landStage"), canvas = document.querySelector("#scene"), strip = document.querySelector("#sceneStrip");
  const labelHost = document.querySelector("#sceneLabels"), land = document.querySelector("#land");
  const view = canvas.getContext("2d", { alpha: false }), stripView = strip.getContext("2d");
  const ground = document.createElement("canvas"), unlit = document.createElement("canvas"), base = document.createElement("canvas"), ctx = base.getContext("2d", { alpha: false, willReadFrequently: true });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let W = 0, H = 0, unit = 4, enabled = true, onScreen = true, dirty = true, frame = 0, lastPaint = 0;
  let painting = null, plate = null, tiles = [], stream = null, trail = null, tufts = [], water = [];
  let insights = null, latest = null, offset = null, signedOut = false, scene = null;
  /* `seek` is the wall-clock time chosen on the sundial, in milliseconds as if UTC; null follows the present. */
  let seek = null, first = null, dialBox = null;
  /* `full` shows everything recorded that day rather than only what came before the chosen hour.
     While travelling, `pos` is the moment being passed, in days of wall-clock time; `gap` is how long before and after midnight one range takes to give way to the next. */
  let full = false, pos = null, aim = 0, speed = 0, stepped = 0, pushed = 0, held = false, gap = 0, streak = 0, streakAt = 0;
  /* `span` spreads the whole day's light across the screen, each column at its own hour; `scrub` is a drag on the timeline. */
  let span = 0, spanUntil = 0, spanned = 0, scrub = null;
  const arrived = new Map();
  /* Workout minutes by date, for the forest. */
  let training = null, trainingAsked = false;
  const days = new Map(), pending = new Map(), failed = new Set();
  /* Earlier days stand behind as ranges, from half-hour heart rate in 14-day blocks. */
  const RANGES = 30, blocks = new Map(), profiles = new Map();

  const art = new Image();
  art.decoding = "async";
  art.addEventListener("load", () => { painting = art; preparePlate(); dirty = true; });

  /* ---- Time and data ---- */

  const dateOf = wall => new Date(wall).toISOString().slice(0, 10), midnight = date => Date.parse(`${date}T00:00:00Z`), dayNo = date => midnight(date) / DAY, dateNo = number => dateOf(number * DAY);
  const browserZone = when => -when.getTimezoneOffset() * 60000;
  const zone = () => offset ?? browserZone(new Date());
  /* When the viewer shares Sard's clock, the browser knows which past days were on daylight time. */
  const startOf = date => midnight(date) - (offset === null || offset === browserZone(new Date()) ? browserZone(new Date(`${date}T12:00:00`)) : offset);
  const present = () => Date.now() + zone();
  const clock = () => { const wall = seek ?? present(); return { date: dateOf(wall), hour: wall % DAY / HOUR }; };
  /* The sky over Sard's time zone on a date, at the hours of Sard's clock. */
  const skies = new Map();
  function skyOf(date) {
    const start = startOf(date), base = meridian(zone()), key = `${start}|${base}`;
    if (!skies.has(key)) { if (skies.size > 150) skies.clear(); skies.set(key, almanac(start, base)); }
    return skies.get(key);
  }
  /* The light at an hour: the sun's, and at night the moon's by its height and phase. */
  function lightAt(date, hour) {
    const sky = skyOf(date), sun = sky.sun(hour), up = sky.moon(hour), dark = smooth((-.05 - sun) / .15);
    const moon = dark && up > 0 ? dark * Math.sqrt(sky.face(hour).glow) * smooth(up / .45) : 0;
    /* With the whole day spread out, whatever has no hour of its own is lit as by day. */
    const height = lerp(sun, .3, span), now = skyAt(height), glow = moon * (1 - span);
    return { height, moon: glow, top: mix(now.top, [30, 48, 98], glow * .6), low: mix(now.low, [62, 82, 134], glow * .6), light: now.light + glow * .13 - dark * (1 - span) * (1 - moon) * .04 };
  }
  async function moment(date, start) {
    const response = await fetch(`/api/moment?date=${date}&start=${start}&end=${start + DAY}`);
    if (!response.ok) throw new Error("Could not load the day");
    const data = await response.json(), at = time => (Date.parse(time) - start) / HOUR;
    return {
      date, daily: data.daily, partial: data.unavailable.length > 0,
      heart: data.series.heart.map(item => [at(item.time), item.value]).sort((a, b) => a[0] - b[0]),
      steps: data.series.steps.map(item => [Math.round(at(item.time)), item.value]).filter(item => item[0] >= 0 && item[0] < 24),
      sleep: data.series.sleep.map(item => [clamp(at(item.start), 0, 24), clamp(at(item.end), 0, 24)]).filter(item => item[1] > item[0]),
      moves: data.series.exercise.map(item => ({ from: at(item.start), to: at(item.end || item.start), title: titleCase(item.title) })).filter(item => item.from < 24 && item.to > 0)
    };
  }
  function fetchDay(date) {
    if (!pending.has(date)) pending.set(date, moment(date, startOf(date))
      .then(day => { if (!days.has(date)) arrived.set(date, performance.now()); days.set(date, day); failed.delete(date); }, () => { failed.add(date); })
      .finally(() => { pending.delete(date); refresh(); }));
    return pending.get(date);
  }
  const want = date => days.has(date) && !days.get(date).partial ? null : fetchDay(date);
  function wantRanges(date) {
    const from = startOf(shiftDate(date, -RANGES)), to = startOf(date) + DAY, now = Date.now();
    for (let block = Math.floor(from / (14 * DAY)); block <= Math.floor(Math.min(to, now) / (14 * DAY)); block += 1) {
      const known = blocks.get(block);
      if (known && (known.until > now)) continue;
      blocks.set(block, { ...known, until: now + 60000 });
      fetch(`/api/ridges?block=${block}`).then(response => { if (!response.ok) throw new Error(); return response.json(); })
        .then(({ start, step, values }) => { blocks.set(block, { start, step, values, until: start + 16 * DAY < now ? Infinity : Date.now() + 20 * 60000 }); profiles.clear(); refresh(); }, () => {});
    }
  }
  /* One day's half-hour heart rate as [hour, value], from whichever blocks hold it. */
  function halfHours(date) {
    const from = startOf(date), out = [];
    for (let block = Math.floor(from / (14 * DAY)); block <= Math.floor((from + DAY - 1) / (14 * DAY)); block += 1) {
      const part = blocks.get(block);
      if (!part?.values) continue;
      for (let index = Math.max(0, Math.ceil((from - part.start) / part.step)); index < part.values.length; index += 1) {
        const at = part.start + index * part.step - from;
        if (at >= DAY) break;
        if (part.values[index] !== null) out.push([(at + part.step / 2) / HOUR, part.values[index]]);
      }
    }
    return out;
  }
  /* A past day's outline across the screen, rounded off like an old range. */
  function profile(date) {
    const key = `${date}|${W}`;
    if (!profiles.has(key)) {
      const raw = columns(halfHours(date), 0, 24), reach = Math.max(2, Math.round(W / 60)), soft = new Float32Array(W).fill(NaN);
      for (let x = 0; x < W; x += 1) {
        if (raw[x] !== raw[x]) continue;
        let sum = 0, weight = 0;
        for (let k = -reach; k <= reach; k += 1) { const value = raw[x + k]; if (value === value && value !== undefined) { const w = reach + 1 - Math.abs(k); sum += value * w; weight += w; } }
        soft[x] = sum / weight;
      }
      /* The first and last quarter hour have no middle to sample; carry the outline to the edge. */
      for (const [edge, step] of [[0, 1], [W - 1, -1]]) { let x = edge; while (soft[x] !== soft[x] && Math.abs(x - edge) < W / 40) x += step; for (let fill = edge; fill !== x && soft[x] === soft[x]; fill += step) soft[fill] = soft[x]; }
      if (profiles.size > 400) profiles.clear();
      profiles.set(key, soft);
    }
    return profiles.get(key);
  }
  /* A day's outline in full detail, for a range close enough to see it. */
  function outline(date) {
    const day = days.get(date), key = `${date}|${W}|${day ? "day" : "half"}`;
    if (!profiles.has(key)) profiles.set(key, columns(day ? day.heart : halfHours(date), 0, 24));
    return profiles.get(key);
  }
  /* Every day's figures for what stays in view at speed: the insights cover 90 days, and the days themselves load only when resting on one. */
  const history = {};
  let historyAsked = false;
  async function loadHistory() {
    if (historyAsked) return;
    historyAsked = true;
    const loads = ["activeEnergy", "sleepDuration", "sleepEfficiency", "deepSleep", "remSleep"].map(async key => {
      const response = await fetch(`/api/timeline?metric=${key}`);
      if (!response.ok) throw new Error();
      history[key] = (await response.json()).items;
    });
    if ((await Promise.allSettled(loads)).some(result => result.status === "rejected")) historyAsked = false;
    refresh();
  }
  async function loadTraining() {
    if (trainingAsked) return;
    trainingAsked = true;
    try {
      const response = await fetch("/api/timeline?metric=workouts");
      if (!response.ok) throw new Error();
      training = new Map((await response.json()).items.map(item => [item.date, item.value])); refresh();
    } catch { trainingAsked = false; }
  }
  /* Minutes of workouts in the 30 days up to a date; null until known. */
  function trained(date) {
    if (!training) return null;
    let sum = 0;
    for (let back = 0; back < 30; back += 1) sum += training.get(shiftDate(date, -back)) || 0;
    return sum;
  }
  async function load() {
    loadTraining();
    wantRanges(clock().date);
    const date = dateOf(present());
    await Promise.all([fetchDay(date), want(shiftDate(date, -1))]);
  }

  const middle = items => { const values = (items || []).map(item => item.value).filter(Number.isFinite).sort((a, b) => a - b); return values.length < 7 ? null : values[values.length >> 1]; };
  /* Everything the scene draws, as plain numbers. */
  function describe() {
    const { date, hour } = clock(), day = days.get(date) || null, past = date !== dateOf(present()), daily = day?.daily || {}, series = insights?.series || {};
    const usual = key => usualRange(series[key], date);
    const value = key => Number.isFinite(daily[key]) ? daily[key] : valueOn(series[key], date) ?? valueOn(history[key], date);
    const place = key => { const range = usual(key), now = value(key); return range && now !== null ? clamp((now - range.low) / (range.high - range.low || 1), -.5, 1.5) : .5; };
    /* Away from the present, the scene holds only what had happened by the chosen time, unless the whole day was asked for. */
    const away = seek !== null, entire = away && full, until = entire ? past ? 24 : present() % DAY / HOUR : hour;
    const heart = (day ? day.heart : halfHours(date)).filter(item => item[0] <= until);
    if (latest) {
      const at = (latest.time - startOf(date)) / HOUR;
      if (at >= 0 && at <= until + .05 && at > (heart.at(-1)?.[0] ?? 0)) heart.push([at, latest.value]);
    }
    /* One scale for every day, so fires can be compared. */
    const typicalEnergy = middle(history.activeEnergy || series.activeEnergy), energy = value("activeEnergy");
    const whole = !away || entire || until > 23.95, steps = day?.steps || [], sleep = (day?.sleep || []).filter(item => item[0] < until);
    const shown = whole ? steps : steps.filter(item => item[0] + 1 <= until + .02), night = (day?.sleep || []).filter(item => item[1] < 24);
    return {
      date, hour, until, heart, day, away, full: entire, isPast: past, state: day ? "ready" : pending.has(date) || !failed.has(date) ? "loading" : "failed",
      sleep: sleep.map(item => [item[0], Math.min(item[1], until)]), steps: shown, moves: (day?.moves || []).filter(item => item.from <= until),
      asleep: away && sleep.some(item => item[1] > until), slept: away && night.some(item => item[1] > until) ? null : value("sleepDuration"),
      stepTotal: whole || !day ? value("steps") : shown.reduce((sum, item) => sum + item[1], 0), resting: value("restingHeart"), hrv: value("hrv"), breathing: value("respiratory"), energy,
      trained: trained(date), ripple: place("hrv"), fire: energy === null ? 0 : clamp(typicalEnergy ? energy / typicalEnergy : .6, .15, 2.4),
      quality: nightQuality({ hours: value("sleepDuration"), efficiency: value("sleepEfficiency"), deep: value("deepSleep"), rem: value("remSleep") }),
      ready: insights ? readiness(series, date) : null
    };
  }

  /* ---- Artwork ---- */

  function resize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    unit = Math.max(2, Math.round(height / 236)); setPixel(unit);
    dial.style.width = dial.style.height = `${DIAL * unit}px`;
    const nextW = Math.ceil(width / unit), nextH = Math.ceil(height / unit);
    if (nextW === W && nextH === H) return;
    W = nextW; H = nextH;
    for (const target of [canvas, strip, base]) { target.width = W; target.height = H; }
    for (const target of [canvas, strip]) { target.style.width = `${W * unit}px`; target.style.height = `${H * unit}px`; }
    if (painting) preparePlate();
    measureDial();
    dirty = true;
  }
  function measureDial() {
    const box = dialHost.getBoundingClientRect(), from = stage.getBoundingClientRect();
    dialBox = box.width ? { x: box.left - from.left, y: box.top - from.top, w: box.width, h: box.height } : null;
  }

  function preparePlate() {
    if (!W) return;
    const ground = Math.round(H * .36) + 6;
    const width = Math.max(Math.round(ground / .335 * 1672 / 941), W), height = Math.round(width * 941 / 1672);
    if (plate?.width === width) return;
    const sheet = document.createElement("canvas");
    sheet.width = width; sheet.height = height;
    const sheetCtx = sheet.getContext("2d", { willReadFrequently: true });
    sheetCtx.imageSmoothingQuality = "high";
    sheetCtx.drawImage(painting, 0, 0, width, height);
    plate = { width, height, data: sheetCtx.getImageData(0, 0, width, height).data };
    /* The ground beyond the painting is splatted from its own grass, water, and path, so it never tiles visibly. */
    let seed = 1;
    const random = () => hash(seed += 1, 7);
    const splat = (size, spots, w, h, extra) => {
      const out = new Uint8ClampedArray(size * size * 3), across = Math.ceil(size / (w - 2)), down = Math.ceil(size / (h - 2)), fill = across * down;
      for (let stamp = 0; stamp < fill + extra; stamp += 1) {
        const spot = spots[Math.floor(random() * spots.length)];
        const sx = Math.floor((spot[0] + random() * spot[2]) * width), sy = Math.min(height - h, Math.floor((spot[1] + random() * spot[3]) * height));
        const tx = stamp < fill ? stamp % across * (w - 2) : Math.floor(random() * size), ty = stamp < fill ? Math.floor(stamp / across) * (h - 2) : Math.floor(random() * size);
        for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
          const reach = ((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2;
          if (stamp >= fill && reach > .45 + (BAYER[(y & 3) * 4 + (x & 3)] + .5) * .55) continue;
          const from = ((sy + y) * width + Math.min(width - 1, sx + x)) * 4, to = (((ty + y) % size) * size + (tx + x) % size) * 3;
          for (let c = 0; c < 3; c += 1) out[to + c] = plate.data[from + c];
        }
      }
      return out;
    };
    const tile = splat(TILE, [[.37, .82, .15, .1], [.45, .72, .1, .08], [.88, .84, .06, .1]], 28, 18, 2600);
    stream = splat(128, [[.13, .76, .05, .04], [.03, .9, .06, .02], [.16, .83, .04, .03]], 16, 8, 500);
    trail = splat(128, [[.665, .86, .02, .1], [.68, .8, .015, .05], [.655, .93, .03, .03]], 14, 8, 500);
    /* Upright clumps cut from the painting's foreground keep nearby ground from looking flat. */
    tufts = Array.from({ length: 10 }, (_, index) => {
      const w = 40, h = 30, clump = document.createElement("canvas"); clump.width = w; clump.height = h;
      const c = clump.getContext("2d"), cut = c.createImageData(w, h);
      const sx = Math.floor((index % 2 ? .87 + random() * .03 : .36 + random() * .13) * width), sy = Math.floor(height * (.84 + random() * .03));
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        const from = (Math.min(height - 1, sy + y) * width + Math.min(width - 1, sx + x)) * 4, to = (y * w + x) * 4;
        const reach = ((x - w / 2) / (w / 2)) ** 2 + ((y - h * .56) / (h * .56)) ** 2;
        for (let part = 0; part < 3; part += 1) cut.data[to + part] = plate.data[from + part];
        cut.data[to + 3] = reach + hash(x + index * 50, y >> 2) * .55 > 1 ? 0 : 255;
      }
      c.putImageData(cut, 0, 0); return clump;
    });
    tiles = [tile];
    for (let level = 1; level < 4; level += 1) {
      const last = tiles[level - 1], size = TILE >> level, next = new Uint8ClampedArray(size * size * 3);
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) for (let c = 0; c < 3; c += 1) {
        const at = (yy, xx) => last[(yy * size * 2 + xx) * 3 + c];
        next[(y * size + x) * 3 + c] = (at(y * 2, x * 2) + at(y * 2 + 1, x * 2) + at(y * 2, x * 2 + 1) + at(y * 2 + 1, x * 2 + 1)) / 4;
      }
      tiles.push(next);
    }
  }

  /* ---- Camera ---- */

  function camera() {
    const travelled = clamp(-land.getBoundingClientRect().top, 0, land.offsetHeight - stage.clientHeight) / unit;
    const tilt = smooth(travelled / (H * .95));
    const horizon = Math.round(lerp(H * .64, H * .2, tilt)), eye = horizon - 6;
    const reach0 = H - (Math.round(H * .64) - 6), reach = H - eye;
    return { travelled, tilt, horizon, eye, reach0, reach, back: travelled * reach0 / reach };
  }
  /* Moves a point on the opening ground to where the camera sees it now. */
  function project(cam, x, row) {
    const depth = cam.reach0 * cam.reach0 / row + cam.back, now = cam.reach0 * cam.reach / depth;
    return { x: W / 2 + (x - W / 2) * cam.reach0 / row * now / cam.reach, y: cam.eye + now, scale: now * cam.reach0 / (cam.reach * row) };
  }
  const ridgeRise = (cam, bpm) => Math.max(3, (clamp(bpm, 45, 170) - 45) / 85 * cam.horizon * .46 + cam.horizon * .035);

  /* ---- The still parts: sky, ridges, ground ---- */

  function columns(points, from, to) {
    const out = new Float32Array(W).fill(NaN);
    if (points.length < 2) return out;
    let index = 0;
    for (let x = 0; x < W; x += 1) {
      const hour = (x + .5) / W * 24;
      if (hour < Math.max(from, points[0][0] - .2) || hour > to) continue;
      while (index < points.length - 2 && points[index + 1][0] < hour) index += 1;
      const a = points[index], b = points[index + 1];
      if (b[0] - a[0] > 1.5 && hour > a[0] + .2 && hour < b[0] - .2) continue;
      out[x] = lerp(a[1], b[1], clamp((hour - a[0]) / (b[0] - a[0] || 1), 0, 1));
    }
    return out;
  }

  /* Which day's range the camera is at. Each stands still for most of its day and gives way around midnight; at speed they run together. */
  const rush = () => smooth((Math.abs(speed) - .5) / 1.3);
  /* Faster than about three days a second, the ridges melt into slow-moving outlines, so nothing flickers. */
  const melt = () => pos === null || reduced.matches ? 0 : smooth((Math.abs(speed) - 2.4) / 2.4);
  const flowing = [];
  function cameraDay() {
    const next = Math.round(pos), through = gap < .0005 ? pos < next ? 0 : 1 : clamp((pos - next + gap) / (2 * gap), 0, 1);
    return next - 1 + lerp(smooth(through), through, rush());
  }
  const drift = () => pos === null ? 0 : clamp(dayNo(scene.date) - cameraDay(), -.5, .5);
  /* Range number `k` counts days back from the scene's own; its depth is how far off it stands right now. */
  function layers(cam, own) {
    const { horizon } = cam, blur = melt(), off = drift() * (1 - blur), out = [];
    for (let k = off < 0 ? -1 : 0; k <= RANGES; k += 1) {
      const depth = k - off, date = shiftDate(scene.date, -k), near = clamp(1 - depth, 0, 1) * (1 - blur);
      let line = k ? depth >= 1 ? profile(date) : outline(date) : own;
      if (k > 0 || scene.full) {
        const since = arrived.get(date), known = since === undefined || reduced.matches ? 1 : clamp((performance.now() - since) / 700, 0, 1), sharp = depth <= 0 ? known : near * known;
        if (depth < 1 && known < 1) unfolding = true;
        if (depth < 1 && sharp < 1) { const soft = profile(date); line = line.map((value, x) => value !== value ? soft[x] : soft[x] !== soft[x] ? value : lerp(soft[x], value, sharp)); }
      }
      if (blur > .01 && k >= 0) {
        const flow = flowing[k]?.length === W ? flowing[k] : flowing[k] = Float32Array.from(line);
        for (let x = 0; x < W; x += 1) if (line[x] === line[x]) flow[x] = flow[x] === flow[x] ? lerp(flow[x], line[x], .07) : line[x];
        line = line.map((value, x) => value === value ? lerp(value, flow[x], blur) : blur > .5 ? flow[x] : value);
      } else flowing[k] = null;
      const sunk = Math.max(0, -depth), back = Math.max(0, depth);
      if (sunk >= 1) continue;
      /* Leaning turns the way ahead: far ranges drift with it, and a ridge being crossed slides off the other side.
         The front ridge never moves at rest, because its place is its hour. */
      const crossing = 1 - scene.presence, shift = Math.round(steer * W * (sunk ? -.45 * sunk : .06 * (1 - Math.pow(.88, back)) + .2 * Math.min(1, back) * crossing));
      if (shift) { const straight = line; line = straight.map((_, x) => straight[clamp(x - shift, 0, W - 1)]); }
      out.push({
        line, near, date, shift, scene: k === 0,
        lift: horizon * (.4 * (1 - Math.pow(.885, back)) - .95 * sunk), size: back < 1 ? lerp(1, .86, back) + sunk * .2 : .86 * Math.pow(.955, back - 1),
        far: Math.pow(Math.max(0, back - 1) / RANGES, .55), solid: back < 1 ? lerp(1, .94, back) : .94 * (1 - smooth((back - 8) / (RANGES - 7)) * .9)
      });
    }
    return out;
  }
  let unfolding = false;

  function paintBase(cam) {
    const { horizon, tilt } = cam, rows = Math.min(H, horizon + 4), image = ctx.createImageData(W, rows), px = image.data;
    const now = lightAt(scene.date, scene.hour), { height, light } = now, sky = skyOf(scene.date), presence = scene.presence = smooth(1 - 2 * Math.abs(drift())) * (1 - melt());
    const tint = mix([.74, .88, 1.16], [1, 1, 1], smooth((light - .3) / .6)), warm = Math.max(0, 1 - Math.abs(height - .04) / .2);
    tint[0] += warm * .1; tint[2] -= warm * .12;
    const put = (at, r, g, b) => { px[at] = r; px[at + 1] = g; px[at + 2] = b; px[at + 3] = 255; };
    unfolding = false;
    const ranges = layers(cam, columns(scene.heart, 0, scene.heart.at(-1)?.[0] ?? 0));
    const skyline = new Float32Array(W).fill(horizon), asleep = new Float32Array(W), tops = new Float32Array(W).fill(NaN);
    for (const range of ranges) { range.crests = range.scene ? tops : new Float32Array(W).fill(NaN); range.limit = new Float32Array(W); }
    for (const [from, to] of scene.sleep) for (let x = Math.floor(from / 24 * W); x < to / 24 * W; x += 1) if (x < W) asleep[x] = 1;
    const soft = asleep.map((_, x) => { let sum = 0; for (let k = -8; k <= 8; k += 1) sum += asleep[clamp(x + k, 0, W - 1)]; return sum / 17 * presence * (1 - span); });
    /* How dark each hour is beside the light of the scene as a whole. */
    const night = [.47, .45, .61], fall = value => { const day = smooth((value - .3) / .6); return night.map(part => lerp(part, 1, day)); }, whole = fall(light), glow = new Float32Array(W).fill(1); scene.columns = null;
    if (span > .01) scene.columns = new Float32Array(W);
    /* Nearest range is deepest; each one further back is paler, as air fills the gap. */
    const dark = [lerp(19, 38, light), lerp(33, 78, light), lerp(76, 134, light)], pale = [lerp(66, 150, light), lerp(88, 188, light), lerp(146, 222, light)];
    for (const range of ranges) { range.blue = mix(dark, pale, range.far); range.foot = mix(range.blue, pale, .55); }

    for (let x = 0; x < W; x += 1) {
      const hour = (x + .5) / W * 24;
      /* The whole sky wears the current light; each hour keeps a little of its own. */
      const own = skyAt(sky.sun(hour)), keep = (hour <= scene.hour ? .26 : .06) * (1 - span) + span;
      let top = mix(now.top, own.top, keep), low = mix(now.low, own.low, keep);
      top = mix(top, [5, 8, 26], soft[x] * .78); low = mix(low, [18, 26, 58], soft[x] * .7);
      const reach = lerp(light, own.light, span), local = reach * (1 - soft[x] * .3), part = span > .01 ? fall(reach).map((value, c) => value / whole[c]) : null;
      if (part) { scene.columns[x] = reach; glow[x] = reach / light; }
      let covered = rows;
      /* Front to back, each range filling only what shows above the ones before it. */
      for (const range of ranges) {
        const bpm = range.line[x], near = range.near;
        if (bpm !== bpm) continue;
        const crest = Math.round(horizon - range.lift - ridgeRise(cam, bpm) * range.size); range.crests[x] = crest; range.limit[x] = covered;
        if (crest >= covered) continue;
        const { solid } = range, blue = part ? range.blue.map((value, c) => value * part[c]) : range.blue, foot = part ? range.foot.map((value, c) => value * part[c]) : range.foot, air = mix(top, low, clamp(Math.pow(Math.max(0, crest) / horizon, 1.2), 0, 1));
        const before = x > 1 ? range.crests[x - 2] : crest, falling = near > 0 && before === before && crest - before > 1;
        const peak = bpm > 100 ? Math.max(2, Math.round((bpm - 100) / 85 * horizon * .46 * .6) + 2) : 1, snow = peak + (hash(x, 3) * 2 | 0);
        for (let y = Math.max(0, crest); y < covered; y += 1) {
          const at = (y * W + x) * 4, grain = BAYER[(y & 3) * 4 + (x & 3)];
          let r = 0, g = 0, b = 0;
          if (near < 1) {
            /* Mist gathers at the foot of each range, which is what separates it from the next. */
            const down = clamp(Math.round(((y - crest) / (horizon * .22) + grain * .16) * 8) / 8, 0, 1), lit = y === crest ? 1.14 : 1;
            r = lerp(air[0], lerp(blue[0], foot[0], down), solid) * lit; g = lerp(air[1], lerp(blue[1], foot[1], down), solid) * lit; b = lerp(air[2], lerp(blue[2], foot[2], down), solid) * lit;
          }
          if (near > 0) {
            /* Close up it is rock, with snow on the fast hours. */
            const facing = falling && y - crest < 13 + hash(x, 8) * 5; let rock;
            if (y - crest < snow) rock = (peak > 1 ? [240, 246, 240] : [166, 196, 198]).map((part, c) => part * Math.max(local, .5) * tint[c] * (facing ? .82 : 1));
            else { const deep = clamp(Math.round(((y - crest) / 60 + grain * .3) * 7) / 7, 0, 1); rock = mix([78, 110, 130], [50, 88, 84], deep).map((part, c) => part * local * tint[c] * (facing ? .84 : 1) + low[c] * .13); }
            r = lerp(r, rock[0], near); g = lerp(g, rock[1], near); b = lerp(b, rock[2], near);
          }
          put(at, r, g, b);
        }
        covered = Math.max(0, crest);
      }
      for (let y = 0; y < covered; y += 1) {
        const band = clamp(Math.round((Math.pow(y / horizon, 1.2) + BAYER[(y & 3) * 4 + (x & 3)] * .075) * 14) / 14, 0, 1);
        put((y * W + x) * 4, lerp(top[0], low[0], band), lerp(top[1], low[1], band), lerp(top[2], low[2], band));
      }
      skyline[x] = Math.min(covered, horizon);
    }
    for (const range of ranges) if (range.near > 0) plant(px, cam, range, light, tint, now.low, glow);
    /* Stars belong to sleep: dense where Sard slept, few elsewhere, and fewer still under a bright moon. */
    for (let n = 0; n < W * 1.5; n += 1) {
      const x = Math.floor(hash(n, 1) * W), y = Math.floor(hash(n, 2) * horizon * .82), at = (y * W + x) * 4;
      const shows = Math.max(asleep[x] * presence * (1 - span), (span > .5 ? sky.sun((x + .5) / W * 24) : height) < -.12 && hash(n, 4) < lerp(.13, .03, now.moon) ? 1 : 0);
      if (shows < .05 || y >= skyline[x] - 2) continue;
      const bright = (.5 + hash(n, 5) * .5) * shows; put(at, ...mix([px[at], px[at + 1], px[at + 2]], [232, 238, 255], bright));
      if (asleep[x] && span < .5 && hash(n, 6) > .93) for (const side of [-1, 1]) if (x + side >= 0 && x + side < W) { const next = at + side * 4; put(next, ...mix([px[next], px[next + 1], px[next + 2]], [232, 238, 255], .45 * presence)); }
    }

    ctx.putImageData(image, 0, 0);
    for (const move of scene.moves) { move.x = Math.floor((move.from + move.to) / 48 * W); const crest = tops[clamp(move.x, 0, W - 1)]; move.y = crest === crest ? crest : horizon - 3; }
    /* It darkens on the way down, so text and graphs stay readable at any hour. */
    const deep = smooth((cam.travelled - H * .3) / (H * .8)), bright = smooth((light - .25) / .6), shade = (1 - .5 * tilt * bright) * (1 - .22 * deep * bright) * (1 + .5 * deep * (1 - bright));
    const key = [cam.travelled, W, H, plate?.width].join(), fine = pos === null ? 200 : 40, wash = [key, Math.round(light * fine), Math.round(clamp(height, -.2, .3) * fine), Math.round(now.moon * fine / 4), scene.columns ? `${Math.round(span * 20)}${scene.date}` : 0].join();
    if (key !== groundKey) { groundKey = key; washKey = ""; paintGround(cam); }
    if (wash !== washKey) { washKey = wash; lightGround(cam, { light, tint, shade, haze: mix(now.low, [96, 120, 132], .25) }); }
    ctx.drawImage(ground, 0, 0);
    scene.tops = tops; scene.light = light; scene.shade = shade; scene.lit = now;
    /* The sun and moon rise and set behind the ranges, at their average height. */
    let sum = 0; for (let x = 0; x < W; x += 1) sum += skyline[x]; scene.skyline = skyline; scene.level = Math.min(horizon, sum / W);
  }

  /* A forest climbs each near ridge: thick and dark at the foot, thinning and paling up to its treeline.
     The treeline is the last 30 days of workouts, and it reaches higher at the hours of that day's own. */
  function plant(px, cam, range, light, tint, low, glow) {
    const minutes = trained(range.date);
    if (!minutes) return;
    const { horizon, tilt } = cam, scale = clamp(H / 240, .8, 1.4) * lerp(1, .5, tilt), reach = Math.max(3, Math.round(W / 40)), foot = horizon - range.lift;
    /* 640 minutes in 30 days is the often-advised 150 a week. */
    const cover = .16 + .56 * clamp(minutes / 640, 0, 1), moves = range.scene ? scene.moves : days.get(range.date)?.moves || [];
    const line = new Float32Array(W);
    for (let x = 0; x < W; x += 1) {
      let sum = 0, count = 0, climb = 0;
      for (let k = -reach; k <= reach; k += 2) { const crest = range.crests[x + k]; if (crest === crest && crest !== undefined) { sum += foot - crest; count += 1; } }
      const hour = (x - range.shift + .5) / W * 24;
      for (const move of moves) climb = Math.max(climb, 1 - smooth(Math.max(move.from - hour, hour - move.to, 0) / 1.1));
      line[x] = count ? sum / count * lerp(cover, Math.max(cover, 1.05), climb) : 0;
    }
    const step = Math.max(2, Math.round(3 * scale)), highest = Math.max(...line);
    for (let row = Math.ceil(highest / step); row >= 0; row -= 1) for (let slot = Math.floor(-Math.max(0, range.shift) / step); slot * step + range.shift < W; slot += 1) {
      const x = Math.round(slot * step + hash(slot, row + 40) * step) + range.shift, up = row * step + Math.round(hash(row, slot + 7) * step), share = line[x] ? up / line[x] : 2;
      if (share >= 1 || hash(slot + 3, row + 90) > Math.pow(1 - share, .55) * 1.05) continue;
      const tall = Math.max(3, Math.round((9 - 5 * share) * scale * (.8 + hash(row, slot) * .4))), base = Math.round(foot - up);
      /* Never past the crest: these grow on the mountain, not on top of it. */
      if (!(base - tall > range.crests[x])) continue;
      const pale = Math.round(share * 5) / 5, body = mix([20, 58, 44], [86, 122, 116], pale), sunny = mix([52, 104, 62], [128, 160, 142], pale);
      for (let y = 0; y < tall; y += 1) {
        const half = y === tall - 1 ? 0 : Math.round(y / tall * tall * .34 - (y % 3 === 0 && y ? .5 : 0));
        for (let side = -half; side <= half; side += 1) {
          const col = x + side, py = base - tall + y;
          if (col < 0 || col >= W || py < 0 || py >= range.limit[col] || !(py > range.crests[col])) continue;
          const at = (py * W + col) * 4, color = side < 0 || !half && y < tall - 1 ? sunny : body;
          for (let c = 0; c < 3; c += 1) px[at + c] = lerp(px[at + c], (color[c] * light * tint[c] + low[c] * .08) * glow[col], range.near);
        }
      }
    }
    if (range.scene) scene.treeline = line;
  }

  /* The ground stays put while time passes, so it is painted once per place, and each light is laid over that. */
  let groundKey = "", washKey = "";
  function paintGround(cam) {
    const { horizon, eye, reach, reach0, back } = cam;
    unlit.width = W; unlit.height = H;
    const ctx = unlit.getContext("2d"), image = ctx.createImageData(W, H), px = image.data;
    const put = (at, r, g, b) => { px[at] = r; px[at + 1] = g; px[at + 2] = b; px[at + 3] = 255; };
    water = [];
    const middle = W / 2;
    const focus = plate ? clamp(plate.width * (W < 200 ? .4 : .5), Math.min(middle, plate.width / 2), Math.max(plate.width / 2, plate.width - middle)) : 0;
    const riverStart = plate ? plate.width * .09 - focus : -W * .4, pathStart = plate ? plate.width * .672 - focus : W * .17;
    const bend = (from, near, length, swing) => from + (near > 0 ? Math.sin(near / length) * swing * Math.min(1, near / 50) : 0);
    for (let y = horizon; y < H; y += 1) {
      const row = y - eye, k = reach / row, depth = reach0 * k - back, onPlate = plate && depth >= reach0;
      const row0 = reach0 * reach0 / depth;
      const level = k < 1.6 ? 0 : k < 3 ? 1 : k < 6 ? 2 : 3, size = TILE >> level, tile = tiles[level];
      const v = ((Math.floor(-depth) >> level) & (size - 1)) * size, near = reach0 - depth;
      const river = bend(riverStart, near, 88, 58), riverHalf = 40 + Math.sin(near / 37) * 8;
      const path = bend(pathStart, near, 71, -46), pathHalf = 17 + Math.sin(near / 23) * 3;
      const py = plate ? clamp(Math.round(plate.height - 1 - (reach0 - row0)), 0, plate.height - 1) : 0;
      for (let x = 0; x < W; x += 1) {
        if (y < horizon + 3) { if (y < horizon + (hash(x >> 1, 9) * 3 | 0)) continue; }
        const X = (x - middle) * k, at = (y * W + x) * 4;
        let r = 58, g = 84, b = 44, wet = false;
        if (tile) {
          const u = v + ((Math.floor(X + 4096) >> level) & (size - 1)); r = tile[u * 3]; g = tile[u * 3 + 1]; b = tile[u * 3 + 2];
        }
        const pxx = plate ? Math.round(focus + X * row0 / reach0) : -1;
        if (onPlate && pxx >= 0 && pxx < plate.width) {
          const from = (py * plate.width + pxx) * 4; r = plate.data[from]; g = plate.data[from + 1]; b = plate.data[from + 2];
          wet = b > r + 34 && b > g + 8 && pxx < plate.width * .55;
        } else if (near > 0) {
          const edge = (hash(Math.floor(X / 7), Math.floor(near / 9)) + hash(Math.floor(X / 3), Math.floor(near / 4))) * 6, off = Math.abs(X - river), away = Math.abs(X - path);
          const spot = ((Math.floor(near) & 127) * 128 + (Math.floor(X + 4096) & 127)) * 3;
          if (stream && off < riverHalf + edge) {
            const bank = off > riverHalf + edge - 5 ? .5 : 1; r = stream[spot] * bank; g = stream[spot + 1] * bank; b = stream[spot + 2] * bank; wet = bank === 1;
          } else if (trail && away < pathHalf + edge) {
            const verge = away > pathHalf + edge - 3 ? .72 : 1; r = trail[spot] * verge; g = trail[spot + 1] * verge; b = trail[spot + 2] * verge;
          }
        }
        put(at, r, g, b);
        if (wet && hash(x, y) > .72) water.push(x, y);
      }
    }
    ctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    /* Far to near, so closer clumps overlap those behind them. */
    if (tufts.length) for (let line = Math.max(0, Math.ceil((reach0 - reach0 * 3.2 + back) / 13)); line * 13 < back + 34; line += 1) {
      const near = line * 13, depth = reach0 - near + back, row = reach0 * reach / depth, scale = row / reach;
      if (near < 4 || depth <= 0) continue;
      for (let cell = Math.floor(-middle / scale / 30) - 1; cell * 30 * scale < middle + 40; cell += 1) {
        const X = (cell + hash(cell, line) * .9) * 30;
        if (Math.abs(X - bend(riverStart, near, 88, 58)) < 60 || Math.abs(X - bend(pathStart, near, 71, -46)) < 32 || hash(line, cell) < .22) continue;
        const clump = tufts[Math.floor(hash(cell + 9, line + 4) * tufts.length)], w = Math.round(clump.width * scale), h = Math.round(clump.height * scale);
        ctx.drawImage(clump, Math.round(middle + X * scale - w / 2), Math.round(eye + row - h * .86), w, h);
      }
    }
  }
  /* One light over all of the ground, then haze toward the horizon. */
  function lightGround({ horizon }, { light, tint, shade, haze }) {
    const power = (light * .86 + .1) * shade, ctx = ground.getContext("2d");
    if (ground.width !== W || ground.height !== H) { ground.width = W; ground.height = H; }
    ctx.globalCompositeOperation = "copy"; ctx.drawImage(unlit, 0, 0);
    ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = `rgb(${tint.map(part => Math.round(clamp(part * power, 0, 1) * 255)).join(" ")})`; if (!scene.columns) ctx.fillRect(0, horizon, W, H);
    else for (let x = 0; x < W; x += 3) { const here = scene.columns[Math.min(W - 1, x + 1)], cool = 1 - smooth((here - .3) / .6), strong = (here * .86 + .1) * shade; ctx.fillStyle = `rgb(${tint.map((part, c) => Math.round(clamp(part * lerp(1, [.74, .88, 1.16][c], cool) * strong, 0, 1) * 255)).join(" ")})`; ctx.fillRect(x, horizon, 3, H); }
    /* The first rows are ragged; keep the light off the gaps. */
    ctx.globalCompositeOperation = "destination-in"; ctx.drawImage(unlit, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    for (let y = 0; y < H * .1; y += 1) { ctx.fillStyle = `rgb(${haze.map(part => Math.round(part * shade)).join(" ")} / ${(1 - y / (H * .1)) * .3})`; ctx.fillRect(0, horizon + 3 + y, W, 1); }
  }

  /* ---- The living parts ---- */

  function paintLife(cam, time) {
    const { horizon, tilt } = cam, seconds = reduced.matches ? 0 : time / 1000, light = scene.light, presence = scene.presence;
    const dim = (color, floor = .45) => `rgb(${color.map(part => Math.round(part * Math.max(light, floor))).join(" ")})`;
    const sunX = Math.round(scene.hour / 24 * W), size = Math.max(5, Math.round(H * .036 * lerp(1, .6, tilt))), sky = skyOf(scene.date), clear = 1 - span;
    const sunUp = sky.sun(scene.hour), moonUp = sky.moon(scene.hour);
    /* Height is altitude, from the ranges they rise behind up to the midsummer sun; left to right is their turn around the sky, as seen facing south. */
    const rowOf = (x, up) => {
      const y = lerp(scene.level, horizon * .1, clamp(up / .92, -.3, 1.04));
      /* They pass below the sundial rather than behind it. */
      return Math.round(dialBox && up > 0 ? lerp(y, Math.max(y, Math.min((dialBox.y + dialBox.h) / unit + size + 8, scene.level - size)), smooth((x + size * 3 - dialBox.x / unit) / (size * 3)) * (1 - tilt)) : y);
    };
    const disc = (cx, cy, radius, color) => { for (let y = -radius; y <= radius; y += 1) { let run = 0, last = null; for (let x = -radius; x <= radius + 1; x += 1) { const col = cx + x, tone = x > radius || x * x + y * y > radius * radius + 1 || col < 0 || col >= W || cy + y >= scene.skyline[col] ? null : color(x, y); if (tone !== last) { if (last) { view.fillStyle = last; view.fillRect(col - run, cy + y, run, 1); } run = 0; last = tone; } run += 1; } } };
    scene.sunX = sunX; scene.sunSize = size; scene.moon = null;
    const sunY = rowOf(sunX, sunUp); scene.sunY = sunUp > -.0145 ? sunY : Math.round(horizon * .16); view.globalAlpha = clear;
    if (moonUp > -.04 && clear > .05) {
      const face = sky.face(scene.hour), x = Math.round(((scene.hour - sky.trail(scene.hour) + 24) % 24) / 24 * W), y = rowOf(x, moonUp), day = smooth((sunUp + .12) / .2), lit = litSide(face, size);
      if (face.lit > .015) {
        /* Its halo is its light: wide when full, gone by day. */
        const halo = scene.lit.moon; for (const [reach, alpha] of [[2.6, .05], [1.9, .07], [1.35, .1]]) if (halo > .04) disc(x, y, Math.round(size * reach), () => `rgb(196 214 255 / ${alpha * halo})`);
        disc(x, y, size, (dx, dy) => lit(dx, dy) ? hash(Math.floor(dx / 2) + 9, Math.floor(dy / 2) + 5) > .8 ? `rgb(206 214 212 / ${lerp(1, .5, day)})` : `rgb(240 243 230 / ${lerp(1, .72, day)})` : day < .9 ? `rgb(58 70 108 / ${.75 * (1 - day)})` : null);
        if (moonUp > -.0145) scene.moon = { x, y, text: `${phaseName(face)}, ${Math.round(face.lit * 100)}% lit` };
      }
    }
    if (sunUp > -.04) { const low = sunUp < .1; disc(sunX, sunY, size + 5, () => low ? "rgb(255 186 120 / .24)" : "rgb(255 236 176 / .22)"); disc(sunX, sunY, size, () => low ? "#ffb870" : sunUp < .3 ? "#ffe0a4" : "#fff7da"); }
    /* The whole day at once: the sun's path from rising to setting, the sun at its highest, and the moon at its own highest. */
    if (span > .05 && sky.sunrise !== null && sky.sunset !== null) {
      const over = (x, y, w, h, color) => { if (y + h <= scene.skyline[clamp(x, 0, W - 1)]) { view.fillStyle = color; view.fillRect(x, y, w, h); } };
      view.globalAlpha = span;
      for (let x = Math.ceil(sky.sunrise / 24 * W); x < sky.sunset / 24 * W; x += 4) over(x, rowOf(x, sky.sun(x / W * 24)), 2, 1, "#fff0ba");
      const face = sky.face(sky.moonTop), mx = Math.round(sky.moonTop / 24 * W), my = rowOf(mx, sky.moon(sky.moonTop)), lit = litSide(face, size - 2), day = smooth((sky.sun(sky.moonTop) + .12) / .2);
      disc(mx, my, size - 2, (dx, dy) => lit(dx, dy) ? `rgb(240 243 230 / ${lerp(1, .6, day)})` : day < .9 ? "rgb(58 70 108 / .6)" : null);
      const x = Math.round(sky.sunTop / 24 * W), y = rowOf(x, sky.sun(sky.sunTop)); disc(x, y, size + 5, () => "rgb(255 236 176 / .22)"); disc(x, y, size, () => "#fff7da");
    }
    view.globalAlpha = 1;

    /* Clouds gather as readiness falls below its usual 70. */
    const clouds = scene.ready ? clamp(Math.round((100 - scene.ready.score) / 10), 0, 9) : 0; scene.cloud = null; view.globalAlpha = presence;
    for (let n = 0; n < clouds; n += 1) {
      const width = Math.round((22 + hash(n, 21) * 26) * clamp(W / 420, .55, 1.2) * lerp(1, .6, tilt)), travel = W + width * 2;
      const x = Math.round((hash(n, 22) * travel + seconds * (.5 + hash(n, 23) * .5)) % travel - width + steer * W * .05), y = Math.round(horizon * (.1 + hash(n, 24) * .4));
      if ((!scene.cloud || Math.abs(scene.cloud.x + scene.cloud.width / 2 - sunX) < W * .2) && x > W * .05 && x < W * .85) scene.cloud = { x, y, width };
      for (let line = 0; line < 4; line += 1) {
        const w = Math.round(width * [.34, .68, 1, .82][line]), left = x + Math.round((width - w) * (.35 + hash(n, line + 30) * .3)), thick = line < 1 ? 2 : 3;
        const c = mix(line < 3 ? [244, 248, 248] : [188, 206, 220], [92, 104, 140], 1 - light); view.fillStyle = `rgb(${c.map(Math.round).join(" ")} / ${lerp(.4, .74, light)})`;
        view.fillRect(left, y + line * 3 - (line ? 1 : 0), w, thick);
      }
    }

    view.globalAlpha = 1;

    /* Valley mist rises and falls once per breath. */
    if (scene.breathing) {
      const breath = .5 + .5 * Math.sin(seconds * scene.breathing / 60 * Math.PI * 2), tall = Math.round(lerp(5, 13, breath) * lerp(1, .5, tilt));
      for (let y = 0; y < tall; y += 1) {
        view.fillStyle = `rgb(${mix([226, 236, 238], [120, 138, 176], 1 - light).map(Math.round).join(" ")} / ${(1 - y / tall) * lerp(.2, .36, breath)})`;
        for (let x = 0; x < W; x += 6) { const lift = Math.round(Math.sin(x / 23 + seconds * .15) * 2); view.fillRect(x, horizon + 1 - y + lift, 6, 1); }
      }
    }

    /* Flowers mark steps: one clump per hour along the meadow's edge. */
    const most = Math.max(1000, ...scene.steps.map(item => item[1])), bloom = clamp(H / 240, .9, 1.4) * lerp(1, .4, tilt) * presence;
    scene.flowerTop = horizon - 2;
    for (const [hour, steps] of scene.steps) {
      if (steps < 25 || presence < .1) continue;
      const share = steps / most, stems = 1 + Math.round(share * 7), spread = W / 24 * .8;
      for (let stem = 0; stem < stems; stem += 1) {
        const x = Math.round((hour + .5) / 24 * W + (stem - (stems - 1) / 2) * spread / Math.max(stems, 4)), tall = Math.max(3, Math.round((4 + share * 24 * (1 - Math.abs(stem - (stems - 1) / 2) / (stems + 1) * .6) * (.72 + hash(x, 12) * .28)) * bloom));
        const foot = horizon + Math.round(9 * lerp(1, .5, tilt)) + (stem % 2), lean = Math.round(Math.sin(seconds * 1.3 + x * .3) * .8);
        view.fillStyle = dim([52, 104, 48]); view.fillRect(x, foot - tall, 1, tall);
        view.fillStyle = dim([255, 208, 62], .72); view.fillRect(x - 1 + lean, foot - tall - 1, 3, 2); view.fillRect(x + lean, foot - tall - 2, 1, 4); scene.flowerTop = Math.min(scene.flowerTop, foot - tall - 4);
        view.fillStyle = dim([166, 92, 24], .6); view.fillRect(x + lean, foot - tall - 1, 1, 1);
      }
    }

    /* The river glitters more when heart rate varies more. */
    if (water.length) {
      const glints = Math.round(lerp(6, 90, clamp((scene.ripple + .5) / 2, 0, 1)) * clamp(W / 420, .5, 1.4)), beat = Math.floor(seconds * 5);
      view.fillStyle = `rgb(214 238 255 / ${lerp(.4, .85, light) * scene.shade * (1 - .75 * tilt)})`;
      for (let n = 0; n < glints; n += 1) { const at = Math.floor(hash(n, Math.floor((beat + n) / 4)) * water.length / 2) * 2; view.fillRect(water[at], water[at + 1], 2 + n % 2, 1); }
    }

    const stand = (art, x, row, big = 1) => {
      const spot = project(cam, x, row), scale = spot.scale * big, w = Math.max(1, Math.round(art.width * scale)), h = Math.max(1, Math.round(art.height * scale));
      view.drawImage(art, Math.round(spot.x - w / 2), Math.round(spot.y - h), w, h); return { x: spot.x, y: spot.y - h, foot: spot.y, scale };
    };
    const big = clamp(H / 240, .9, 1.4);
    /* They fade before the text climbing over the ground reaches them. */
    view.globalAlpha = 1 - smooth((cam.travelled / H - .3) / .35);
    /* A cabin window blinks at the resting heart rate. */
    const passed = clamp((time - lived) / 1000, 0, .5), follow = reduced.matches ? 1 : 1 - Math.exp(-passed * 9), ease = (from, to) => from === null ? to : lerp(from, to, follow); lived = time;
    /* The cabin is as large as the night was good; a middling one stands where no sleep was recorded. */
    cabinSize = ease(cabinSize, scene.quality ? .25 + scene.quality.score * .013 : .8);
    scene.cabin = null;
    if (scene.resting || scene.quality) {
      const lit = !scene.resting || reduced.matches || (seconds * scene.resting / 60) % 1 < .45, art = cabin(lit, cabinSize * big), { pane } = art;
      const spot = scene.cabin = stand(art, W * .86, cam.reach0 * .3), { scale } = spot;
      if (lit && light < .8) { view.fillStyle = "rgb(255 210 120 / .16)"; view.fillRect(Math.round(spot.x + (pane.x - art.width / 2 - 3) * scale), Math.round(spot.y + (pane.y - 3) * scale), Math.round((pane.w + 6) * scale), Math.round((pane.h + 6) * scale)); }
    }
    /* The campfire grows with active energy. It burns on while days go by, following each one's. */
    fireSize = ease(fireSize, scene.fire ? .45 + scene.fire * .8 : 0); scene.fireSpot = null;
    if (fireSize > .2) {
      const spot = stand(flames[Math.floor(seconds * 6) % 3], W * (W < 200 ? .6 : .46), cam.reach0 * (W < 200 ? .66 : .5), big * fireSize);
      const glow = Math.round(16 * spot.scale), foot = Math.round(spot.y + 14 * spot.scale);
      view.fillStyle = `rgb(255 150 60 / ${lerp(.17, .06, light)})`;
      for (const part of [1, .62]) for (let y = -Math.round(glow * .34 * part); y <= glow * .34 * part; y += 1) { const half = Math.round(glow * part * Math.sqrt(Math.max(0, 1 - (y / (glow * .34 * part)) ** 2))); view.fillRect(Math.round(spot.x) - half, foot + y, half * 2, 1); }
      scene.fireSpot = { x: spot.x, foot: foot };
    }
    view.globalAlpha = 1;
  }
  let lived = 0, cabinSize = null, fireSize = null;

  /* ---- Tags ---- */

  const labels = new Map();
  function placeTags(cam) {
    const fade = clamp(1 - cam.travelled / (H * .22), 0, 1);
    const steady = scene.presence ?? 1, moving = dayTitle.classList.contains("shown");
    labelHost.style.opacity = fade; labelHost.inert = fade * steady < .3 || moving;
    dayTitle.style.opacity = fade; for (const cue of [dayCue, tiltCue]) { cue.style.opacity = fade; cue.inert = fade < .3; }
    if (cam.travelled > H * .25) return;
    const tags = [], heart = scene.heart, tops = scene.tops, narrow = W * unit < 700;
    const add = (href, text, x, y, more) => tags.push({ href, text, x: x * unit, y: y * unit, ...more });
    /* These two stay readable while days go by. They stand below, so they hold still while what they name grows and shrinks. */
    const lasting = () => {
      if (enabled && scene.energy !== null && scene.fireSpot) add("activeEnergy", `${whole(scene.energy)} kcal burned moving`, scene.fireSpot.x, scene.fireSpot.foot + 4, { stay: true, below: true });
      if (enabled && scene.quality && scene.cabin) add("sleepDuration", `Sleep quality ${scene.quality.score}`, scene.cabin.x, scene.cabin.foot + 1, { stay: true, below: true, title: scene.quality.parts });
    };
    if (moving) lasting(); else {
    if (signedOut) add("/auth/login", "Connect Google", W / 2, H * .9);
    const day = scene.sleep.length && scene.slept !== null ? [...scene.sleep].sort((a, b) => b[1] - b[0] - a[1] + a[0])[0] : null;
    add("#summary", scene.away ? clockText(scene.hour) : `${clockText(scene.hour)} now`, scene.sunX, enabled ? scene.sunY + scene.sunSize + 14 : 14);
    if (enabled && scene.moon) add("#summary", scene.moon.text, scene.moon.x, scene.moon.y + scene.sunSize + 14);
    if (scene.away && !signedOut && !heart.length && scene.state !== "ready") add("#timelineSection", scene.state === "loading" ? `Loading ${dayText(scene.date)}` : `${dayText(scene.date)} couldn't be loaded`, W / 2, cam.horizon * .72);
    else if (scene.isPast && scene.day && !scene.day.heart.length && !scene.day.steps.length) add("#timelineSection", `Nothing recorded on ${dayText(scene.date)}`, W / 2, cam.horizon * .72);
    if (heart.length) {
      const last = heart.at(-1), fresh = !scene.full && scene.hour - last[0] < .5, column = clamp(Math.round(last[0] / 24 * W), 0, W - 1);
      let best = heart[0]; for (const point of heart) if (point[1] > best[1]) best = point;
      const at = fresh ? column : clamp(Math.round(best[0] / 24 * W), 0, W - 1);
      let peak = at; while (tops && peak > at - 6 && peak > 0 && tops[peak] !== tops[peak]) peak -= 1; /* The ridge can end a column or two early. */
      add("heart", fresh ? `Heart rate ${Math.round(last[1])}` : `Heart rate, highest ${Math.round(best[1])}`, at, (tops && tops[peak] === tops[peak] ? tops[peak] : cam.horizon * .6) - 5);
    }
    if (scene.asleep) add("sleepDuration", "Asleep", scene.hour / 24 * W, cam.horizon * .3);
    else if (day) add("sleepDuration", `Slept ${hoursText(scene.slept)}`, (day[0] + day[1]) / 48 * W, cam.horizon * .3);
    if (scene.stepTotal !== null) { const top = scene.steps.reduce((a, b) => b[1] > a[1] ? b : a, [clamp(scene.hour - 1, 0, 22), 0]); add("steps", `${whole(scene.stepTotal)} steps`, (top[0] + .5) / 24 * W, enabled ? scene.flowerTop : cam.horizon + 26); }
    lasting();
    if (enabled) {
      if (scene.resting && scene.cabin) add("restingHeart", `Resting heart ${Math.round(scene.resting)}`, scene.cabin.x, scene.cabin.foot + 1, { below: true });
      if (scene.hrv !== null && water.length) add("hrv", `Heart rate variability ${Math.round(scene.hrv)} ms`, W * (narrow ? .3 : .12), H * (narrow ? .985 : .93));
      if (scene.ready && scene.cloud) add("#summary", `Readiness ${scene.ready.score}`, scene.cloud.x + scene.cloud.width / 2, scene.cloud.y - 1);
      if (scene.breathing) add("respiratory", `${scene.breathing.toFixed(1)} breaths a minute asleep`, W * (scene.hour > 12 ? .2 : .75), cam.horizon - 2);
    }
    if (enabled && scene.trained && scene.treeline) { const x = Math.round(scene.until / 24 * W * (narrow ? .34 : .62)); add("workouts", `${hoursText(scene.trained / 60)} of workouts in 30 days`, x, cam.horizon - scene.treeline[x] * .75); }
    for (const move of scene.moves) if (Number.isFinite(move.y)) add("workouts", `${move.title}, ${clockText(move.from)}`, move.x, move.y - 2);
    }

    /* Labels are changed in place and never removed: a finger that came down on one would lose the rest of its swipe. */
    const counts = {}, links = tags.map(tag => {
      const name = tag.href + (counts[tag.href] = (counts[tag.href] || 0) + 1);
      let link = labels.get(name);
      if (!link) {
        link = document.createElement("a"); labels.set(name, link); labelHost.append(link);
        if (/^[#/]/.test(tag.href)) link.href = tag.href; else { link.href = "#timelineSection"; link.dataset.metric = tag.href; }
      }
      if (link.textContent !== tag.text) { link.textContent = tag.text; link.dataset.tone = tag.href === "/auth/login" ? "connect" : tag.href === "#summary" ? /^Readiness/.test(tag.text) ? "readiness" : "now" : tag.href; }
      if (link.title !== (tag.title || "")) link.title = tag.title || "";
      link.classList.toggle("stay", Boolean(tag.stay)); link.style.opacity = tag.stay ? 1 : steady;
      return link;
    });
    for (const link of labels.values()) if (!links.includes(link)) link.hidden = true;
    /* Later tags give way: nudge up, then down, then drop. */
    measureDial();
    const cues = [dayCue, tiltCue].filter(cue => !cue.hidden).map(cue => ({ x: cue.offsetLeft, y: cue.offsetTop, w: cue.offsetWidth, h: cue.offsetHeight }));
    if (hudShown && dialBox) cues.push({ x: dialBox.x + dialBox.w - hudWide * unit, y: dialBox.y + dialBox.h, w: hudWide * unit, h: hudTall * unit });
    const taken = [dialBox, ...cues].filter(Boolean), edge = stage.clientWidth;
    links.forEach((link, index) => {
      link.hidden = false;
      const tag = tags[index], w = link.offsetWidth, h = link.offsetHeight, x = clamp(tag.x - w / 2, 8, edge - w - 8);
      const spot = (tag.below ? [1, 2, 3, 0, -1] : [0, -1, -2, -3, 1, 2]).map(step => tag.y - h + step * (h + 3)).find(y => y > 6 && y + h < stage.clientHeight - 6 && !taken.some(box => x < box.x + box.w + 5 && x + w + 5 > box.x && y < box.y + box.h + 3 && y + h + 3 > box.y));
      if (spot === undefined) { link.hidden = true; return; }
      taken.push({ x, y: spot, w, h }); link.style.transform = `translate(${Math.round(x)}px, ${Math.round(spot)}px)`;
    });
  }

  /* With the landscape off, the same day is a plain chart. */
  function paintPlain(cam) {
    view.fillStyle = "#121c17"; view.fillRect(0, 0, W, H);
    if (cam.travelled > H) return;
    if (span > .02) { const sky = skyOf(scene.date); view.globalAlpha = span; view.fillStyle = "#2c4338"; if (sky.sunrise !== null && sky.sunset !== null) view.fillRect(sky.sunrise / 24 * W, 0, (sky.sunset - sky.sunrise) / 24 * W, cam.horizon); view.globalAlpha = 1; }
    view.fillStyle = "#0a100d"; for (const [from, to] of scene.sleep) view.fillRect(from / 24 * W, 0, (to - from) / 24 * W, cam.horizon);
    scene.presence = view.globalAlpha = smooth(1 - 2 * Math.abs(drift()));
    view.fillStyle = "#f0a48c";
    const line = columns(scene.heart, 0, scene.heart.at(-1)?.[0] ?? 0); let previous = NaN; scene.tops = new Float32Array(W).fill(NaN);
    for (let x = 0; x < W; x += 1) {
      if (line[x] !== line[x]) { previous = NaN; continue; }
      const y = Math.round(cam.horizon - ridgeRise(cam, line[x])), from = previous === previous ? Math.min(previous, y) : y; scene.tops[x] = y;
      view.fillRect(x, from, 1, Math.abs((previous === previous ? previous : y) - y) + 1); previous = y;
    }
    view.fillStyle = "#c9a13a"; const most = Math.max(1000, ...scene.steps.map(item => item[1]));
    for (const [hour, steps] of scene.steps) { const h = Math.round(steps / most * 26); view.fillRect(Math.round(hour / 24 * W) + 1, cam.horizon + 30 + 26 - h, Math.max(1, Math.floor(W / 24) - 2), h); }
    view.globalAlpha = 1;
    view.fillStyle = "#e8eee9"; view.fillRect(Math.round(scene.hour / 24 * W), 0, 1, cam.horizon);
    scene.sunX = Math.round(scene.hour / 24 * W);
    for (const move of scene.moves) { move.x = Math.round((move.from + move.to) / 48 * W); const top = scene.tops[clamp(move.x, 0, W - 1)]; move.y = (top === top ? top : cam.horizon * .7) - 8; }
  }

  /* ---- Loop ---- */

  let shown = "", tagged = 0;
  function draw(time) {
    if (!W || !scene) return;
    const cam = camera(); document.documentElement.classList.toggle("descended", cam.travelled > H * .45);
    const key = `${cam.travelled}|${W}|${H}`;
    if (!enabled) { if (dirty || key !== shown) { paintPlain(cam); showHud(cam); placeTags(cam); } strip.hidden = true; shown = key; dirty = false; return; }
    const moved = dirty || key !== shown;
    if (moved) paintBase(cam);
    view.imageSmoothingEnabled = false;
    view.drawImage(base, 0, 0);
    paintLife(cam, time);
    /* Metrics pass behind this copy of the sky and mountains, over the horizon. */
    strip.hidden = cam.tilt < .5;
    if (!strip.hidden) { const cut = cam.horizon + 3; stripView.clearRect(0, 0, W, H); stripView.drawImage(canvas, 0, 0, W, cut, 0, 0, W, cut); }
    if (moved || time - tagged > 1500) { showHud(cam); placeTags(cam); tagged = time; }
    shown = key; dirty = unfolding;
    canvas.classList.add("ready");
  }
  const small = matchMedia("(max-width: 760px)");
  function tick(time) {
    frame = 0;
    if (!onScreen || document.hidden) return;
    if (pos !== null) glide(time);
    spread(time);
    leanOn(time);
    const waiting = time - lastPaint < 1000 / (small.matches ? 8 : 12);
    if (!waiting || dirty || wake) { draw(time); if (!waiting) lastPaint = time; wake = false; }
    if (enabled && !reduced.matches || pos !== null || dirty) schedule();
  }
  /* The whole day is shown while days go by quickly, while the timeline is held, and for a moment after. */
  function spread(time) {
    const passed = clamp((time - spanned) / 1000, 0, .1), now = performance.now(); spanned = time;
    if (pos !== null && Math.abs(speed) > 1.2) spanUntil = Math.max(spanUntil, now + 2000);
    const want = scrub || now < spanUntil ? 1 : pos === null ? 0 : smooth((Math.abs(speed) - .55) / .65);
    if (want === span) return;
    span = reduced.matches || Math.abs(want - span) < .01 ? want : lerp(span, want, 1 - Math.exp(-passed * 5));
    dirty = true; if (scene) { setPhase(); showDial(); }
  }
  let holdTimer = 0;
  const holdSpan = ms => { spanUntil = performance.now() + ms; clearTimeout(holdTimer); holdTimer = setTimeout(nudge, ms + 30); nudge(); };
  let wake = false;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const nudge = () => { wake = true; schedule(); };

  let phase = "";
  function setPhase() {
    const { height, top } = lightAt(scene.date, scene.hour), next = height < -.12 ? "night" : height < .2 ? scene.hour < 12 ? "dawn" : "dusk" : "day";
    if (next !== phase) document.documentElement.dataset.dayPhase = phase = next;
    if (pos === null) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", `rgb(${top.map(Math.round).join(",")})`);
  }
  function refresh() {
    scene = describe(); dirty = true;
    setPhase();
    const facts = [scene.heart.length && `latest heart rate ${Math.round(scene.heart.at(-1)[1])}`, scene.slept !== null && `slept ${hoursText(scene.slept)}`, scene.stepTotal !== null && `${whole(scene.stepTotal)} steps`].filter(Boolean);
    canvas.setAttribute("aria-label", `Pixel landscape of Sard's day at ${clockText(scene.hour)}${facts.length ? `: ${facts.join(", ")}` : scene.state === "failed" ? ": readings could not be loaded" : ""}.`);
    showDial(); nudge();
    if (pos === null) onView({ at: startOf(scene.date) + scene.hour * HOUR, live: !scene.away, full: scene.full, isPast: scene.isPast, date: scene.date, hour: scene.hour, day: scene.day, state: scene.state, heart: scene.heart });
  }

  /* ---- Sundial: turning it moves the whole scene through time ---- */

  const dialHost = document.querySelector("#sundial"), dial = document.querySelector("#dial"), dialText = document.querySelector("#dialText"), dialDate = document.querySelector("#dialDate");
  const dialNow = document.querySelector("#dialNow"), dialBack = document.querySelector("#dialBack"), dialNext = document.querySelector("#dialNext");
  const dayCue = document.querySelector("#dayCue"), dayTitle = document.querySelector("#dayTitle"), coarse = matchMedia("(pointer: coarse)");
  const dialView = dial.getContext("2d");
  dial.width = dial.height = DIAL;
  const dayTexts = new Map();
  const dayText = (date, extra) => {
    const key = date + dateOf(present()).slice(0, 4) + Object.values(extra || {});
    if (!dayTexts.has(key)) dayTexts.set(key, writeDay(date, extra));
    return dayTexts.get(key);
  };
  const writeDay = (date, extra) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric", ...(date.slice(0, 4) === dateOf(present()).slice(0, 4) ? {} : { year: "numeric" }), ...extra });
  let dialKey = "", settle = 0, turning = 0, startAsked = false;
  function showDial() {
    const whole = span > .5 && pos !== null && Math.abs(speed) > 1.5, now = present(), today = dateOf(now), { date, hour } = scene, key = [date, whole ? "whole" : Math.floor(hour * 12), today, scene.away, Math.floor(now / 300000), first, signedOut, scene.full, lean !== null].join();
    dayTitle.classList.toggle("spread", span > .5);
    dialText.textContent = `${dayText(date, { weekday: "short" })}${whole ? "" : `, ${clockText(hour)}`}`;
    dial.setAttribute("aria-valuenow", Math.floor(hour * 60)); dial.setAttribute("aria-valuetext", dialText.textContent);
    if (key === dialKey) return;
    dialKey = key;
    dialHost.hidden = signedOut;
    /* At speed a hand would only spin; the dial then shows the day itself, sun and moon at their highest. */
    paintDial(dialView, { hour: whole ? skyOf(date).sunTop : hour, whole, sky: skyOf(date), nowHour: scene.away && date === today ? now % DAY / HOUR : null });
    const sky = skyOf(date), when = (name, at) => at === null ? "" : `${name} ${clockText(at)}`;
    const light = sky.sunrise !== null && sky.sunset !== null ? `${hoursText(sky.sunset - sky.sunrise)} of daylight` : "";
    dial.title = [light, when("Sunrise", sky.sunrise), when("sunset", sky.sunset), when("moonrise", sky.moonrise), when("moonset", sky.moonset)].filter(Boolean).join(", ");
    dialDate.max = today; if (first) dialDate.min = first;
    if (document.activeElement !== dialDate) dialDate.value = date;
    const before = shiftDate(date, -1);
    dayCue.hidden = signedOut || Boolean(first) && date <= first;
    dayCue.textContent = `${lean !== null ? "Tilt or pull down" : coarse.matches ? "Pull down" : "Scroll up"} to turn back${"\u00a0"}time`; dayCue.setAttribute("aria-label", `${dayCue.textContent}, or go back to ${dayText(before, { weekday: "long" })}`);
    dayTitle.replaceChildren(dayText(date, { weekday: "long", month: "long" }));
    if (light) { const small = document.createElement("small"); small.textContent = `${light}, ${clockText(sky.sunrise)} to ${clockText(sky.sunset)}`; dayTitle.append(small); }
    dialNow.hidden = !scene.away; dialNext.disabled = date >= today; dialBack.disabled = Boolean(first) && date <= first;
  }
  /* ---- Timeline under the sundial: the hours around the moment shown, earlier ones above.
     Going fast or held, it opens into a calendar: one row a day, midnight to midnight, so the daylight can be seen to grow and shrink ---- */

  const hud = document.querySelector("#timeHud"), hudView = hud.getContext("2d"), sheet = document.createElement("canvas"), rows = new Map();
  const HOURS = 24, BAND = 9;
  let hudWide = 0, hudTall = 0, hudShown = false;
  const hourScale = () => hudTall / 1.5;
  /* One day as a row of colours: its sky, hour by hour, then how full the moon was. */
  function rowOfDay(day) {
    const start = startOf(dateNo(day)), base = meridian(zone()), key = `${start}|${base}`;
    if (!rows.has(key)) {
      if (rows.size > 1500) rows.clear();
      const { heights, lit } = daylight(start, base, HOURS), out = new Uint8ClampedArray((HOURS + 3) * 4);
      for (let hour = 0; hour < HOURS + 3; hour += 1) { const sky = hour < HOURS ? skyAt(heights[hour]) : null; out.set([...(sky ? mix(sky.top, sky.low, heights[hour] < -.12 ? .15 : .5) : hour === HOURS ? [19, 26, 56] : mix([20, 26, 56], [236, 240, 226], lit * lit)), 255], hour * 4); }
      rows.set(key, out);
    }
    return rows.get(key);
  }
  function showHud(cam) {
    const fade = clamp(1 - cam.travelled / (H * .22), 0, 1);
    hudShown = (scene.away || Boolean(scrub) || span > .02 && pos !== null) && fade > .02 && !signedOut && Boolean(dialBox);
    const tall = hudShown ? Math.floor((cam.horizon * unit - dialBox.y - dialBox.h - 12) / unit) : 0, wide = Math.ceil(168 / unit), ratio = Math.min(3, Math.ceil(devicePixelRatio || 1));
    if (tall < 24) hudShown = false;
    hud.classList.toggle("shown", hudShown); hud.style.opacity = hudShown ? fade : 0;
    if (!hudShown) return;
    if (wide !== hudWide || tall !== hudTall || hud.width !== wide * unit * ratio) { hudWide = wide; hudTall = tall; hud.width = wide * unit * ratio; hud.height = tall * unit * ratio; hud.style.width = `${wide * unit}px`; hud.style.height = `${tall * unit}px`; }
    const now = latestDay(), at = pos ?? wallNow() / DAY, middle = tall >> 1, c = hudView, begin = earliest(), bright = enabled && phase === "day", ink = bright ? "#4d3800" : "#fff0ba", halo = bright ? "#f7f2dc" : "#131a38", lines = [];
    const grid = () => c.setTransform(unit * ratio, 0, 0, unit * ratio, 0, 0), write = edge => {
      const taken = []; c.setTransform(ratio, 0, 0, ratio, 0, 0); c.font = "18.67px Jersey, Archivo, sans-serif"; c.textAlign = "right"; c.textBaseline = "middle"; c.lineJoin = "round"; c.lineWidth = 4;
      for (const [row, text] of lines.sort((a, b) => a[2] - b[2])) {
        const y = row * unit + unit / 2;
        if (y < 10 || y > tall * unit - 10 || taken.some(other => Math.abs(other - y) < 18) || Math.abs(row - middle) < 12 / unit) continue;
        taken.push(y); c.strokeStyle = halo; c.strokeText(text, edge * unit, y); c.fillStyle = ink; c.fillText(text, edge * unit, y);
      }
      lines.length = 0; grid();
    };
    const mark = (row, edge, size) => { if (row < 0 || row >= tall) return; c.fillStyle = halo; c.fillRect(edge - size - 1, row - 1, size + 1, 3); c.fillStyle = ink; c.fillRect(edge - size, row, size, 1); };
    const caret = (edge, across) => { c.fillStyle = halo; c.fillRect(edge - 5, middle - 2, 5, 5); c.fillRect(edge - 1, middle - 1, across + 2, 3); c.fillStyle = "#ff7a2c"; for (let step = 0; step < 3; step += 1) c.fillRect(edge - 4 + step, middle - 2 + step, 1, 5 - step * 2); c.fillRect(edge, middle, across, 1); };
    grid(); c.clearRect(0, 0, wide, tall);
    if (span < .98) {
      const scale = hourScale(), band = wide - BAND, rowFor = day => Math.round(middle + (day - at) * scale); c.globalAlpha = 1 - span;
      for (let y = 0; y < tall; y += 1) {
        const day = at + (y - middle) / scale;
        if (day < begin || day > now) continue;
        const hour = day % 1 * 24, sky = skyOf(dateNo(Math.floor(day))), sun = sky.sun(hour), { top, low } = skyAt(sun);
        c.fillStyle = halo; c.fillRect(band - 1, y, 9, 1);
        c.fillStyle = `rgb(${mix(top, low, sun < -.12 ? .2 : .55).map(Math.round).join(" ")})`; c.fillRect(band, y, 4, 1);
        /* Beside the sun's light, the moon's: lit while it is up, brighter when fuller. */
        const moon = sky.moon(hour) > 0 ? .25 + .75 * Math.sqrt(sky.face(hour).glow) : 0;
        c.fillStyle = `rgb(${mix([20, 26, 56], [236, 240, 226], moon).map(Math.round).join(" ")})`; c.fillRect(band + 5, y, 2, 1);
      }
      for (let day = Math.floor(at - 1); day <= at + 1; day += 1) for (const hour of [0, 6, 12, 18]) {
        const when = day + hour / 24, row = rowFor(when); if (when > now || when < begin) continue;
        mark(row, band - 1, hour ? 2 : 4); lines.push([row, hour ? hour === 12 ? "Noon" : clockText(hour).replace(":00", "") : dayText(dateNo(day), { weekday: "short" }), hour ? 1 : 0]);
      }
      write(band - 7); caret(band, 7);
    }
    if (span > .02) {
      const across = HOURS + 3, band = wide - across - 1, today = Math.floor(at), image = new ImageData(across, tall); c.globalAlpha = span;
      let from = tall, to = 0;
      for (let y = 0; y < tall; y += 1) {
        const day = today + y - middle; if (day < begin || day > now) continue;
        from = Math.min(from, y); to = y + 1; image.data.set(rowOfDay(day), y * across * 4);
        if (dateNo(day).endsWith("-01")) { mark(y, band - 1, 3); lines.push([y, dayText(dateNo(day), { day: undefined }), 0]); }
      }
      sheet.width = across; sheet.height = tall; sheet.getContext("2d").putImageData(image, 0, 0);
      c.fillStyle = halo; c.fillRect(band - 1, from - 1, across + 2, to - from + 2); c.imageSmoothingEnabled = false; c.drawImage(sheet, band, 0);
      write(band - 6);
      /* The day shown keeps its colours between two orange lines. */
      c.fillStyle = "#ff7a2c"; c.fillRect(band - 1, middle - 1, across + 2, 1); c.fillRect(band - 1, middle + 1, across + 2, 1); for (let step = 0; step < 3; step += 1) c.fillRect(band - 5 + step, middle - 2 + step, 1, 5 - step * 2);
    }
    c.globalAlpha = 1;
  }
  /* A click goes to the moment clicked. A drag pulls the calendar along, one row a day, keeping the hour. */
  hud.addEventListener("pointerdown", event => {
    if (event.button || !hudShown) return;
    event.preventDefault(); hud.setPointerCapture(event.pointerId); hud.classList.add("turning"); findStart();
    const at = pos ?? wallNow() / DAY, row = (event.clientY - hud.getBoundingClientRect().top) / unit - hudTall / 2;
    scrub = { y: event.clientY, from: at, click: span > .5 ? at + Math.round(row) : at + row / hourScale(), moved: false };
    held = true; headTo(at);
  });
  hud.addEventListener("pointermove", event => {
    if (!scrub || !hud.hasPointerCapture(event.pointerId)) return;
    const pulled = event.clientY - scrub.y;
    if (!scrub.moved && Math.abs(pulled) < 5) return;
    scrub.moved = true; headTo(scrub.from - Math.round(pulled / unit));
  });
  for (const type of ["pointerup", "pointercancel"]) hud.addEventListener(type, () => {
    if (!scrub) return;
    const { moved, click } = scrub; scrub = null; held = false; hud.classList.remove("turning");
    if (type === "pointerup" && !moved) headTo(click);
    holdSpan(2600);
  });
  async function findStart() {
    loadHistory();
    if (startAsked) return;
    startAsked = true;
    try {
      const response = await fetch("/api/timeline?metric=steps");
      if (!response.ok) throw new Error();
      first = (await response.json()).items[0]?.date || null; showDial();
    } catch { startAsked = false; }
  }
  /* Without `entire`, the scene stops at the chosen minute; with it, the whole day stands. */
  function seekTo(wall, entire = false) {
    findStart(); full = entire; pos = null; dayTitle.classList.remove("shown");
    const now = present();
    /* Within a few minutes of the present means the present. */
    seek = wall > now - 150000 ? null : Math.max(wall, first ? midnight(first) : midnight("2014-01-01"));
    if (!turning) turning = requestAnimationFrame(() => { turning = 0; refresh(); });
    /* Fetch once the dial rests, so sweeping past days does not request each one. */
    clearTimeout(settle);
    settle = setTimeout(() => { if (seek === null) return; const { date } = clock(); want(date); wantRanges(date); if (!first || date > first) want(shiftDate(date, -1)); refresh(); }, 260);
  }
  const wallNow = () => seek ?? present();
  function turnTo(event) {
    const box = dial.getBoundingClientRect(), dx = event.clientX - box.left - box.width / 2, dy = event.clientY - box.top - box.height / 2;
    if (Math.hypot(dx, dy) < 6) return;
    /* The nearest moment with that hour, so passing midnight carries on into the next or previous day. */
    const target = (12 + Math.atan2(dx, -dy) / Math.PI * 12) * HOUR, at = wallNow();
    const turn = ((target - at % DAY) % DAY + DAY * 1.5) % DAY - DAY / 2;
    seekTo(Math.round((at + turn) / 300000) * 300000);
  }
  /* A first press stays on the day being shown; only turning crosses midnight. */
  dial.addEventListener("pointerdown", event => {
    if (event.button) return;
    dial.setPointerCapture(event.pointerId); dial.classList.add("turning");
    const box = dial.getBoundingClientRect(), dx = event.clientX - box.left - box.width / 2, dy = event.clientY - box.top - box.height / 2;
    if (Math.hypot(dx, dy) >= 6) seekTo(midnight(clock().date) + Math.min(287, Math.round((12 + Math.atan2(dx, -dy) / Math.PI * 12) * 12)) * 300000);
  });
  dial.addEventListener("pointermove", event => { if (dial.hasPointerCapture(event.pointerId)) turnTo(event); });
  for (const type of ["pointerup", "pointercancel"]) dial.addEventListener(type, () => dial.classList.remove("turning"));
  dial.addEventListener("keydown", event => {
    const step = { ArrowLeft: -HOUR / 4, ArrowDown: -HOUR / 4, ArrowRight: HOUR / 4, ArrowUp: HOUR / 4, PageDown: -DAY, PageUp: DAY }[event.key];
    if (step) seekTo(wallNow() + step, full && Math.abs(step) === DAY); else if (event.key === "Home") seekTo(midnight(clock().date)); else if (event.key === "End") seekTo(present()); else return;
    event.preventDefault();
  });
  const byDay = days => { if (atTop()) travel(days); else seekTo(wallNow() + days * DAY, seek === null || full); };
  dialBack.addEventListener("click", () => byDay(-1));
  dialNext.addEventListener("click", () => byDay(1));
  dayCue.addEventListener("click", () => byDay(-1));
  dialNow.addEventListener("click", () => { seekTo(present()); dial.focus({ preventScroll: true }); });
  dialDate.addEventListener("click", () => { findStart(); try { dialDate.showPicker(); } catch { /* The browser opens its own picker. */ } });
  dialDate.addEventListener("change", () => { if (dialDate.value && dialDate.validity.valid) seekTo(midnight(dialDate.value) + clock().hour * HOUR, true); });

  /* ---- Travelling: scrolling up from the top goes back through the hours, then ever faster across the days ---- */

  const atTop = () => scrollY <= 1, latestDay = () => present() / DAY, earliest = () => dayNo(first || "2014-01-01");
  /* A push from a wheel, finger or key. The first few pass an hour or two each; one after another without a pause, they grow to days. */
  function push(amount) {
    const now = performance.now(), idle = (now - streakAt) / 1000;
    streak = streak * amount < 0 ? 0 : streak * Math.exp(-Math.max(0, idle - .7) * 1.4); streakAt = now;
    streak = clamp(streak + amount, -6, 6);
    travel(amount * Math.min(3.5, .2 * (1 + (streak / 1.25) ** 2)));
  }
  function setOff() { if (pos === null) { pos = aim = wallNow() / DAY; speed = gap = 0; stepped = performance.now(); clearTimeout(settle); } }
  /* Straight to a moment, however far. */
  function headTo(day) {
    if (signedOut) return;
    findStart(); setOff(); aim = clamp(day, earliest(), latestDay()); pushed = performance.now(); dayTitle.classList.add("shown"); nudge();
  }
  function travel(days) {
    if (signedOut) return;
    findStart();
    setOff();
    /* Turning round starts from here, not from where it was heading. */
    if ((aim - pos) * days < 0 && !held) aim = pos;
    aim = clamp(aim + days, Math.max(earliest(), pos - 8), Math.min(latestDay(), pos + 8));
    pushed = performance.now(); dayTitle.classList.add("shown"); nudge();
  }
  function glide(time) {
    const passed = clamp((time - stepped) / 1000, 0, .05), resting = !held && performance.now() - pushed > 220; stepped = time;
    if (resting) aim = clamp(Math.round(aim * 288) / 288, earliest(), latestDay());
    /* A drag may cover months, so it may go faster than a scroll. */
    const most = scrub || Math.abs(aim - pos) > 9 ? 45 : 7;
    if (reduced.matches) pos = resting || scrub ? aim : pos;
    else {
      speed = clamp(speed + ((scrub ? 40 : 12) * (aim - pos) - (scrub ? 12.6 : 6.6) * speed) * passed, -most, most); pos = clamp(pos + speed * passed, earliest(), latestDay());
      gap += ((resting && Math.abs(speed) < .1 ? 0 : lerp(.06, .5, rush())) - gap) * (1 - Math.exp(-passed * 6));
    }
    const settled = resting && Math.abs(aim - pos) < .0015 && Math.abs(speed) < .02 && (gap < .004 || Math.abs(pos - Math.round(pos)) > gap);
    if (settled) pos = aim;
    seek = pos > latestDay() - .0017 ? null : pos * DAY; full = seek !== null;
    if (settled) {
      pos = null; speed = 0;
      const { date } = clock();
      if (seek !== null) { want(date); if (!first || date > first) want(shiftDate(date, -1)); }
      refresh();
      clearTimeout(titled); titled = setTimeout(() => { if (pos === null && !scrub) { dayTitle.classList.remove("shown"); tagged = 0; nudge(); } }, Math.max(700, spanUntil - performance.now() + 100));
      return;
    }
    const { date, hour } = clock();
    if (date !== scene.date) { wantRanges(date); if (Math.abs(speed) < .8) want(date); refresh(); }
    else { scene.hour = hour; scene.away = seek !== null; setPhase(); showDial(); }
    dirty = true;
  }

  /* ---- Tilting a phone travels and steers: left to earlier days, right toward today; forward to earlier days, back toward today ---- */

  let steer = 0, lean = null, level = 0, leaned = 0, painted = 0, tilted = 0, paused = 0, pitch = 0, pitchLevel = 0;
  const tiltCue = document.querySelector("#tiltCue");
  /* How far the screen's right edge hangs down, from gravity, so it holds for a phone kept upright or on its side. */
  function onTilt({ beta, gamma }) {
    if (beta === null || gamma === null) return;
    const b = beta * Math.PI / 180, g = gamma * Math.PI / 180, across = Math.cos(b) * Math.sin(g), along = Math.sin(b);
    const angle = screen.orientation?.angle ?? ((window.orientation || 0) + 360) % 360, next = { 0: across, 90: along, 180: -across, 270: -along }[angle] ?? across;
    /* How far the screen leans back from flat, measured toward its own top edge. */
    const rise = { 0: along, 90: -across, 180: -along, 270: across }[angle] ?? along, starting = lean === null;
    pitch = Math.atan2(rise, Math.cos(b) * Math.cos(g));
    if (starting) { level = next; pitchLevel = pitch; }
    lean = next;
    if (starting) refresh();
  }
  const turned = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  function leanOn(time) {
    const passed = clamp((time - leaned) / 1000, 0, .1); leaned = time;
    if (lean === null) return;
    /* Level follows small changes in how the phone is held, but not a lean that is being held on purpose. */
    if (Math.abs(lean - level) < .1) level += (lean - level) * (1 - Math.exp(-passed / 6));
    if (Math.abs(turned(pitch - pitchLevel)) < .16) pitchLevel += turned(pitch - pitchLevel) * (1 - Math.exp(-passed / 6));
    const off = lean - level, still = reduced.matches || !enabled || scrollY > stage.clientHeight * .3;
    const wanted = still ? 0 : Math.sign(off) * clamp((Math.abs(off) - .03) / .3, 0, 1);
    steer += (wanted - steer) * (1 - Math.exp(-passed * 4));
    /* Repaint only once the furthest range would move by a whole pixel. */
    const step = Math.round(steer * W * .06);
    if (step !== painted) { painted = step; dirty = true; }
    passively(off, passed);
  }
  /* Held past about ten degrees, time goes by on its own: a few hours a second at first, faster the longer it is held.
     Left or forward goes to earlier days, right or back toward today; leaning both ways at once is faster. */
  function passively(off, passed) {
    const back = turned(pitch - pitchLevel), upright = Math.abs(off) < .1 && Math.abs(back) < .16;
    if (paused) {
      /* A touch stops it until the phone is level again, or until this turns out to be how it is held now. */
      paused += passed;
      if (upright) paused = 0; else if (paused > 5) { level = lean; pitchLevel = pitch; paused = 0; }
      return;
    }
    const sideways = Math.abs(off) > (tilted ? .1 : .17), way = sideways ? Math.sign(off) : Math.abs(back) > (tilted ? .16 : .26) ? Math.sign(back) : 0, along = clamp((way * back - .2) / .5, 0, 1);
    if (!way || tilted * way < 0 || reduced.matches || !enabled || signedOut || held || !atTop() || dial.classList.contains("turning") || document.querySelector("dialog[open]")) { tilted = 0; return; }
    tilted += way * passed;
    const time = Math.abs(tilted) - .4, heading = pos === null ? wallNow() / DAY : aim;
    if (time <= 0 || (way < 0 ? heading <= earliest() : heading >= latestDay() - .002)) return;
    /* Under three days a second at most, so nothing flashes. */
    travel(way * Math.min(1.5, .07 + .02 * time + .015 * time * time) * (1 + along * .85) * passed);
  }
  const watchTilt = () => { tiltCue.hidden = true; addEventListener("deviceorientation", onTilt, { passive: true }); };
  function offerTilt() {
    if (!coarse.matches || reduced.matches || !("DeviceOrientationEvent" in window)) return;
    const ask = DeviceOrientationEvent.requestPermission;
    if (typeof ask !== "function") { watchTilt(); return; }
    /* iPhones share motion only after a tap; one that already agreed answers without asking again. */
    const settle = answer => { if (answer === "granted") watchTilt(); else tiltCue.hidden = true; };
    tiltCue.addEventListener("click", () => ask.call(DeviceOrientationEvent).then(settle, () => { tiltCue.hidden = true; }));
    ask.call(DeviceOrientationEvent).then(settle, () => { tiltCue.hidden = false; });
  }
  let titled = 0, wheeled = -1e9, began = false, touch = null;
  /* Only a push that starts at the top counts, so scrolling back up the page never overshoots into yesterday. */
  addEventListener("wheel", event => { if (event.timeStamp - wheeled > 200) began = atTop(); wheeled = event.timeStamp; }, { passive: true, capture: true });
  const busy = event => signedOut || event.ctrlKey || document.querySelector("dialog[open]");
  function onWheel(event) {
    const pixels = event.deltaY * [1, 40, innerHeight][event.deltaMode];
    if (busy(event) || !began || !atTop() || Math.abs(event.deltaX) > Math.abs(pixels)) return;
    if (pixels > 0 && (pos === null || aim >= latestDay() - .002)) return;
    event.preventDefault();
    push(clamp(pixels, -240, 240) / 420);
  }
  addEventListener("touchstart", () => { if (tilted) { tilted = 0; paused = .001; } }, { passive: true });
  function onTouchStart(event) {
    touch = event.touches.length === 1 && atTop() && !busy(event) && !event.target.closest(".sundial") ? { x: event.touches[0].clientX, y: event.touches[0].clientY, going: false } : null;
  }
  function onTouchMove(event) {
    if (!touch || event.touches.length > 1) return;
    const { clientX, clientY } = event.touches[0], down = clientY - touch.y;
    if (!touch.going) {
      if (Math.abs(clientX - touch.x) > Math.abs(down) || down <= 0 && (pos === null || aim >= latestDay() - .002)) { touch = null; return; }
      event.preventDefault();
      if (Math.abs(down) < 8) return;
      touch.going = held = true;
    } else event.preventDefault();
    push(-down / 260); touch.y = clientY;
  }
  const onTouchEnd = () => { touch = null; if (held) { held = false; pushed = performance.now() - 200; } };
  /* These block scrolling while they decide, so they listen only at the top of the page. */
  let armed = false;
  function arm() {
    if (armed === atTop()) return;
    armed = !armed;
    const change = armed ? "addEventListener" : "removeEventListener";
    land[change]("wheel", onWheel, { passive: false }); land[change]("touchstart", onTouchStart, { passive: true }); land[change]("touchmove", onTouchMove, { passive: false });
  }
  addEventListener("scroll", arm, { passive: true });
  for (const type of ["touchend", "touchcancel"]) addEventListener(type, onTouchEnd, { passive: true });
  addEventListener("keydown", event => {
    const back = ["ArrowUp", "PageUp"].includes(event.key), on = ["ArrowDown", "PageDown"].includes(event.key) && pos !== null && aim < latestDay() - .002;
    if (!(back || on) || !atTop() || event.altKey || event.metaKey || event.shiftKey || busy(event) || event.target !== document.body && !event.target.closest?.("#sceneLabels, #dayCue")) return;
    event.preventDefault(); if (event.key.startsWith("Page")) travel(back ? -1 : 1); else push(back ? -.29 : .29);
  });

  /* ---- Wiring ---- */

  new ResizeObserver(() => { resize(); if (scene) nudge(); }).observe(stage);
  new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; if (onScreen) nudge(); }).observe(land);
  addEventListener("scroll", nudge, { passive: true });
  reduced.addEventListener("change", nudge);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { load(); refresh(); } });
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  setInterval(() => { if (!document.hidden) load(); }, 120000);
  resize(); refresh(); arm(); offerTilt();

  return {
    load,
    /* Another part of the page chose a day; keep the hour and move the scene there. */
    goTo(date) { if (date !== clock().date) seekTo(date === dateOf(present()) ? present() : midnight(date) + clock().hour * HOUR, true); },
    setEnabled(next) { enabled = next; if (enabled && !art.src) art.src = "/assets/windswept-foothills.webp"; canvas.classList.toggle("ready", !enabled); refresh(); },
    /* Without a header, sign-in has to be offered in the scene itself. */
    setSignedOut(next) { if (signedOut !== next) { signedOut = next; refresh(); } },
    setInsights(data) { insights = data; refresh(); },
    setHeart(items) {
      const item = items.reduce((newest, next) => !newest || Date.parse(next.time) > Date.parse(newest.time) ? next : newest, null);
      if (item && (!latest || Date.parse(item.time) !== latest.time)) { latest = { time: Date.parse(item.time), value: item.value }; refresh(); }
    },
    /* Use the clock Sard's tracker is on, so visitors elsewhere see Sard's day. */
    setOffset(text) { const seconds = Number.parseInt(text, 10); if (Number.isFinite(seconds) && offset !== seconds * 1000) offset = seconds * 1000; }
  };
}
