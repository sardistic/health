import { usualRange, valueOn, readiness, shiftDate } from "/analysis.js?v=2";

/* Sard's day as one pixel landscape. The horizon runs midnight to midnight, the
   light follows the current time, and every element is driven by one metric.
   Scrolling moves the camera up and backwards over a ground plane, so the
   opening view recedes in perspective while the metrics pass over it. */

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
/* Day length follows the season at 40° north; Sard's exact location is never published. */
function sunElevation(hour, date) {
  const dayOfYear = (Date.parse(`${date}T00:00:00Z`) - Date.UTC(Number(date.slice(0, 4)), 0, 0)) / DAY;
  const tilt = -.409 * Math.cos(2 * Math.PI * (dayOfYear + 10) / 365), latitude = .698;
  return Math.sin(latitude) * Math.sin(tilt) + Math.cos(latitude) * Math.cos(tilt) * Math.cos((hour - 12.2) / 12 * Math.PI);
}

const clockText = hour => {
  const minutes = ((Math.floor(hour * 60 + .001) % 1440) + 1440) % 1440;
  return new Date(Date.UTC(2020, 0, 1, 0, minutes)).toLocaleTimeString(undefined, { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
};
const hoursText = hours => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };
const whole = value => Math.round(value).toLocaleString();
const titleCase = text => text === text.toUpperCase() ? text.replaceAll("_", " ").toLowerCase().replace(/^./, char => char.toUpperCase()) : text;

function sprite(width, height, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  paint((color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); });
  return canvas;
}
function pineSprite(height) {
  const half = Math.round(height * .3), width = half * 2 + 1;
  return sprite(width, height, put => {
    put("#33251c", half, height - 3, 1, 3);
    const tiers = Math.max(3, Math.round(height / 7)), body = height - 3;
    for (let y = 0; y < body; y += 1) {
      const tier = y / body * tiers, within = tier % 1;
      const reach = Math.max(0, Math.round(half * ((Math.floor(tier) + 1) / tiers) * (.35 + within * .65)));
      put("#173b33", half - reach, y, reach * 2 + 1);
      if (reach > 0) put("#3f7355", half - reach, y, Math.ceil(reach * .7));
    }
  });
}
const cabin = lit => sprite(19, 15, put => {
  for (let y = 0; y < 6; y += 1) put(y ? "#6d4a3a" : "#cfd8d2", 9 - y - 3, y, y * 2 + 7);
  put("#8a5f45", 2, 6, 15, 9); put("#6f4a37", 2, 8, 15); put("#6f4a37", 2, 11, 15);
  put("#3a2a22", 11, 9, 3, 6); put(lit ? "#ffe39a" : "#a8743c", 5, 8, 4, 3);
});
/* Flame outlines, tip to base, as [offset, half-width]; three flickering frames. */
const flames = [[[1, 0], [1, 0], [0, 1], [0, 1], [-1, 2], [0, 2], [0, 3], [0, 3], [0, 3], [0, 2]], [[-1, 0], [0, 0], [0, 1], [1, 1], [0, 2], [0, 3], [0, 3], [0, 3], [0, 3], [0, 2]], [[0, 0], [-1, 0], [-1, 1], [0, 1], [0, 2], [1, 2], [0, 3], [0, 3], [0, 3], [0, 2]]].map(shape => sprite(13, 14, put => {
  put("#2e1f17", 1, 13, 11); put("#5c3c28", 2, 12, 9); put("#7a4f34", 3, 12, 3);
  shape.forEach(([shift, half], line) => { put(line < 3 ? "#ff7a2e" : "#ff9a3c", 6 + shift - half, line + 2, half * 2 + 1); if (half > 1) put("#ffd76a", 6 + shift - half + 1, line + 2, half * 2 - 1); if (half > 2) put("#fff4c2", 5 + shift, line + 2, 3); });
}));

/* A 24-hour dial: noon at the top, morning on the left, evening on the right, the way a shadow turns in the north. */
const DIAL = 47;
function paintDial(c, { hour, date, limit, nowHour }) {
  const middle = DIAL >> 1, turn = hour / 24 * Math.PI * 2 + Math.PI, hx = Math.sin(turn), hy = -Math.cos(turn);
  const image = c.createImageData(DIAL, DIAL);
  for (let y = 0; y < DIAL; y += 1) for (let x = 0; x < DIAL; x += 1) {
    const dx = x - middle, dy = y - middle, r = Math.hypot(dx, dy);
    if (r > 23.3) continue;
    const at = 12 + Math.atan2(dx, -dy) / Math.PI * 12, nearest = Math.round(at), off = Math.abs(at - nearest) / 12 * Math.PI * r;
    const day = smooth((sunElevation(at, date) + .16) / .3);
    let color = mix([104, 114, 146], [224, 211, 176], Math.round(day * 4) / 4).map(part => part + (hash(x, y) - .5) * 9);
    if (off < .6 && r > (nearest % 6 ? 18.5 : 15.5) && r < 21) color = day > .5 ? [84, 70, 48] : [226, 232, 246];
    if (at > limit) color = color.map(part => part * .42);
    if (r > 21.6) color = dx + dy < 0 ? [176, 166, 140] : [92, 84, 68];
    const along = dx * hx + dy * hy, across = Math.abs(dx * hy - dy * hx);
    if (along > 0 && along < 18 && across < lerp(2.6, .7, along / 18)) color = [16, 20, 24];
    if (along <= 0 && along > -5 && across < 1.3) color = [246, 190, 74];
    image.data.set([...color, 255], (y * DIAL + x) * 4);
  }
  c.putImageData(image, 0, 0);
  if (nowHour !== null) { const a = nowHour / 24 * Math.PI * 2 + Math.PI; c.fillStyle = "#ff9a3c"; c.fillRect(Math.round(middle + Math.sin(a) * 20.5) - 1, Math.round(middle - Math.cos(a) * 20.5) - 1, 3, 3); }
}

export function initLandscape({ say, onView = () => {} }) {
  const stage = document.querySelector("#landStage"), canvas = document.querySelector("#scene"), strip = document.querySelector("#sceneStrip");
  const labelHost = document.querySelector("#sceneLabels"), land = document.querySelector("#land");
  const view = canvas.getContext("2d", { alpha: false }), stripView = strip.getContext("2d");
  const base = document.createElement("canvas"), ctx = base.getContext("2d", { alpha: false, willReadFrequently: true });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let W = 0, H = 0, unit = 4, enabled = true, onScreen = true, dirty = true, frame = 0, lastPaint = 0;
  let painting = null, plate = null, tiles = [], stream = null, trail = null, tufts = [], water = [];
  let insights = null, latest = null, offset = null, signedOut = false, scene = null;
  /* `seek` is the wall-clock time chosen on the sundial, in milliseconds as if UTC; null follows the present. */
  let seek = null, first = null, dialBox = null;
  const days = new Map(), pending = new Map(), failed = new Set();

  const art = new Image();
  art.decoding = "async";
  art.addEventListener("load", () => { painting = art; preparePlate(); dirty = true; });

  /* ---- Time and data ---- */

  const dateOf = wall => new Date(wall).toISOString().slice(0, 10), midnight = date => Date.parse(`${date}T00:00:00Z`);
  const browserZone = when => -when.getTimezoneOffset() * 60000;
  const zone = () => offset ?? browserZone(new Date());
  /* When the viewer shares Sard's clock, the browser knows which past days were on daylight time. */
  const startOf = date => midnight(date) - (offset === null || offset === browserZone(new Date()) ? browserZone(new Date(`${date}T12:00:00`)) : offset);
  const present = () => Date.now() + zone();
  const clock = () => { const wall = seek ?? present(); return { date: dateOf(wall), hour: wall % DAY / HOUR }; };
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
      .then(day => { days.set(date, day); failed.delete(date); }, () => { failed.add(date); })
      .finally(() => { pending.delete(date); refresh(); }));
    return pending.get(date);
  }
  const want = date => days.has(date) && !days.get(date).partial ? null : fetchDay(date);
  async function load() {
    const date = dateOf(present());
    await Promise.all([fetchDay(date), want(shiftDate(date, -1))]);
  }

  /* Everything the scene draws, as plain numbers. */
  function describe() {
    const { date, hour } = clock(), day = days.get(date) || null, past = date !== dateOf(present()), daily = day?.daily || {}, series = insights?.series || {};
    const usual = key => usualRange(series[key], date);
    const value = key => Number.isFinite(daily[key]) ? daily[key] : valueOn(series[key], date);
    const place = key => { const range = usual(key), now = value(key); return range && now !== null ? clamp((now - range.low) / (range.high - range.low || 1), -.5, 1.5) : .5; };
    const heart = day ? day.heart.filter(item => item[0] <= hour) : [];
    if (latest) {
      const at = (latest.time - startOf(date)) / HOUR;
      if (at >= 0 && at <= hour + .05 && at > (heart.at(-1)?.[0] ?? 0)) heart.push([at, latest.value]);
    }
    const typicalEnergy = usual("activeEnergy")?.median, energy = value("activeEnergy");
    /* Away from the present, the scene holds only what had happened by the chosen time. */
    const away = seek !== null, whole = !away || hour > 23.95, steps = day?.steps || [], sleep = (day?.sleep || []).filter(item => item[0] < hour);
    const shown = whole ? steps : steps.filter(item => item[0] + 1 <= hour + .02), night = (day?.sleep || []).filter(item => item[1] < 24);
    return {
      date, hour, heart, day, away, isPast: past, state: day ? "ready" : pending.has(date) || !failed.has(date) ? "loading" : "failed",
      past: days.get(shiftDate(date, -1))?.heart || [], sleep: sleep.map(item => [item[0], Math.min(item[1], hour)]), daySteps: steps, steps: shown, moves: (day?.moves || []).filter(item => item.from <= hour),
      asleep: away && sleep.some(item => item[1] > hour), slept: away && night.some(item => item[1] > hour) ? null : value("sleepDuration"),
      stepTotal: whole || !day ? value("steps") : shown.reduce((sum, item) => sum + item[1], 0), resting: value("restingHeart"), hrv: value("hrv"), breathing: value("respiratory"), energy,
      ripple: place("hrv"), fire: energy === null ? 0 : clamp(typicalEnergy ? energy / typicalEnergy : .6, .15, 1.8),
      ready: insights ? readiness(series, date) : null
    };
  }

  /* ---- Artwork ---- */

  function resize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    unit = Math.max(2, Math.round(height / 236));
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

  function paintBase(cam) {
    const image = ctx.createImageData(W, H), px = image.data, { horizon, eye, reach, reach0, back, tilt } = cam;
    const now = skyAt(sunElevation(scene.hour, scene.date)), light = now.light;
    const tint = mix([.74, .88, 1.16], [1, 1, 1], smooth((light - .3) / .6)), warm = Math.max(0, 1 - Math.abs(sunElevation(scene.hour, scene.date) - .04) / .2);
    tint[0] += warm * .1; tint[2] -= warm * .12;
    const put = (at, r, g, b) => { px[at] = r; px[at + 1] = g; px[at + 2] = b; px[at + 3] = 255; };
    const end = scene.heart.at(-1)?.[0] ?? 0;
    const ridge = columns(scene.heart, 0, end), past = columns(scene.past, 0, 24);
    const asleep = new Float32Array(W), tops = new Float32Array(W).fill(NaN);
    for (const [from, to] of scene.sleep) for (let x = Math.floor(from / 24 * W); x < to / 24 * W; x += 1) if (x < W) asleep[x] = 1;
    const soft = asleep.map((_, x) => { let sum = 0; for (let k = -8; k <= 8; k += 1) sum += asleep[clamp(x + k, 0, W - 1)]; return sum / 17; });
    const haze = mix(now.low, [96, 120, 132], .25);
    water = [];

    for (let x = 0; x < W; x += 1) {
      const hour = (x + .5) / W * 24;
      /* The whole sky wears the current light; each hour keeps a little of its own. */
      const own = skyAt(sunElevation(hour, scene.date)), keep = hour <= scene.hour ? .26 : .06;
      let top = mix(now.top, own.top, keep), low = mix(now.low, own.low, keep);
      top = mix(top, [5, 8, 26], soft[x] * .78); low = mix(low, [18, 26, 58], soft[x] * .7);
      for (let y = 0; y < horizon + 4; y += 1) {
        const band = clamp(Math.round((Math.pow(y / horizon, 1.2) + BAYER[(y & 3) * 4 + (x & 3)] * .075) * 14) / 14, 0, 1), at = (y * W + x) * 4;
        put(at, lerp(top[0], low[0], band), lerp(top[1], low[1], band), lerp(top[2], low[2], band));
      }
      const local = light * (1 - soft[x] * .3);
      if (past[x] === past[x]) {
        const crest = Math.round(horizon - ridgeRise(cam, past[x]) * .92);
        for (let y = crest; y < horizon + 4; y += 1) { const at = (y * W + x) * 4, body = mix(low, [86 * local, 112 * local, 134 * local], .42); put(at, ...mix(body, low, clamp((y - crest) / (horizon - crest) * .5, 0, .5))); }
      }
      if (ridge[x] === ridge[x]) {
        const crest = Math.round(horizon - ridgeRise(cam, ridge[x])); tops[x] = crest;
        const near = x > 1 ? tops[x - 2] : crest, falling = near === near && crest - near > 1;
        const peak = ridge[x] > 100 ? Math.max(2, Math.round((ridge[x] - 100) / 85 * horizon * .46 * .6) + 2) : 1;
        for (let y = crest; y < horizon + 4; y += 1) {
          const at = (y * W + x) * 4, deep = clamp(Math.round(((y - crest) / 60 + BAYER[(y & 3) * 4 + (x & 3)] * .3) * 7) / 7, 0, 1);
          const facing = falling && y - crest < 13 + hash(x, 8) * 5 ? .84 : 1;
          let color = mix([78, 110, 130], [50, 88, 84], deep).map((part, c) => part * local * tint[c] * facing + low[c] * .13);
          if (y - crest < peak + (hash(x, 3) * 2 | 0)) color = (peak > 1 ? [240, 246, 240] : [166, 196, 198]).map((part, c) => part * Math.max(local, .5) * tint[c] * (facing < 1 ? .82 : 1));
          put(at, ...color);
        }
      }
    }
    /* Stars belong to sleep: dense where Sard slept, almost none elsewhere. */
    for (let n = 0; n < W * 1.5; n += 1) {
      const x = Math.floor(hash(n, 1) * W), y = Math.floor(hash(n, 2) * horizon * .82), at = (y * W + x) * 4;
      if (!(asleep[x] || (light < .4 && hash(n, 4) < .07)) || y >= (tops[x] === tops[x] ? tops[x] : horizon) - 2) continue;
      const bright = .5 + hash(n, 5) * .5; put(at, ...mix([px[at], px[at + 1], px[at + 2]], [232, 238, 255], bright));
      if (asleep[x] && hash(n, 6) > .93) for (const side of [-1, 1]) if (x + side >= 0 && x + side < W) { const next = at + side * 4; put(next, ...mix([px[next], px[next + 1], px[next + 2]], [232, 238, 255], .45)); }
    }

    /* Ground: the painting laid on the plane, then grass made from it. */
    const shade = 1 - .5 * tilt * smooth((light - .25) / .6), power = (light * .86 + .1) * shade, middle = W / 2;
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
        const lit = y < horizon + 3 ? power : 0;
        if (lit) put(at, r * lit * tint[0], g * lit * tint[1], b * lit * tint[2]); else put(at, r, g, b);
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
    /* One light over all of the ground, then haze toward the horizon. */
    ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = `rgb(${tint.map(part => Math.round(clamp(part * power, 0, 1) * 255)).join(" ")})`; ctx.fillRect(0, horizon + 3, W, H);
    ctx.globalCompositeOperation = "source-over";
    for (let y = 0; y < H * .1; y += 1) { ctx.fillStyle = `rgb(${haze.map(part => Math.round(part * shade)).join(" ")} / ${(1 - y / (H * .1)) * .3})`; ctx.fillRect(0, horizon + 3 + y, W, 1); }

    /* Pines stand on the ridge where a workout happened; longer ones are taller. */
    for (const move of scene.moves) {
      const x = Math.floor((move.from + move.to) / 48 * W), column = clamp(x, 0, W - 1);
      const foot = tops[column] === tops[column] ? tops[column] : horizon - 3, height = Math.round(clamp(12 + (move.to - move.from) * 60 * .22, 14, 30) * lerp(1, .5, tilt) * clamp(H / 240, .8, 1.4));
      const tree = pineSprite(height); move.x = x; move.y = foot - height + 3;
      ctx.drawImage(tree, x - (tree.width >> 1), move.y);
    }
    scene.tops = tops; scene.light = light; scene.shade = shade;
  }

  /* ---- The living parts ---- */

  function paintLife(cam, time) {
    const { horizon, tilt } = cam, seconds = reduced.matches ? 0 : time / 1000, light = scene.light;
    const dim = (color, floor = .45) => `rgb(${color.map(part => Math.round(part * Math.max(light, floor))).join(" ")})`;
    const sunX = Math.round(scene.hour / 24 * W), height = sunElevation(scene.hour, scene.date), size = Math.max(5, Math.round(H * .036 * lerp(1, .6, tilt)));
    let sunY = Math.round(horizon * (height > -.06 ? lerp(.5, .16, clamp(height / .5, 0, 1)) : .2));
    /* The sun and moon pass below the sundial rather than behind it. */
    if (dialBox) sunY = Math.round(lerp(sunY, Math.max(sunY, (dialBox.y + dialBox.h) / unit + size + 8), smooth((sunX + size * 3 - dialBox.x / unit) / (size * 3)) * (1 - tilt)));
    scene.sunX = sunX; scene.sunY = sunY; scene.sunSize = size;
    const disc = (radius, color, bite = 0) => { view.fillStyle = color; for (let y = -radius; y <= radius; y += 1) for (let x = -radius; x <= radius; x += 1) if (x * x + y * y <= radius * radius + 1 && !(bite && (x - bite) ** 2 + (y + bite * .6) ** 2 <= (radius * .92) ** 2)) view.fillRect(sunX + x, sunY + y, 1, 1); };
    if (height > -.06) { disc(size + 5, "rgb(255 236 176 / .22)"); disc(size, height < .2 ? "#ffd9a0" : "#fff7da"); }
    else { disc(size + 5, "rgb(200 216 255 / .09)"); disc(size, "#ecf0e2", Math.round(size * .5)); }

    /* Clouds gather as readiness falls below its usual 70. */
    const clouds = scene.ready ? clamp(Math.round((100 - scene.ready.score) / 10), 0, 9) : 0; scene.cloud = null;
    for (let n = 0; n < clouds; n += 1) {
      const width = Math.round((22 + hash(n, 21) * 26) * clamp(W / 420, .55, 1.2) * lerp(1, .6, tilt)), travel = W + width * 2;
      const x = Math.round((hash(n, 22) * travel + seconds * (.5 + hash(n, 23) * .5)) % travel - width), y = Math.round(horizon * (.1 + hash(n, 24) * .4));
      if ((!scene.cloud || Math.abs(scene.cloud.x + scene.cloud.width / 2 - sunX) < W * .2) && x > W * .05 && x < W * .85) scene.cloud = { x, y, width };
      for (let line = 0; line < 4; line += 1) {
        const w = Math.round(width * [.34, .68, 1, .82][line]), left = x + Math.round((width - w) * (.35 + hash(n, line + 30) * .3)), thick = line < 1 ? 2 : 3;
        const c = mix(line < 3 ? [244, 248, 248] : [188, 206, 220], [92, 104, 140], 1 - light); view.fillStyle = `rgb(${c.map(Math.round).join(" ")} / ${lerp(.4, .74, light)})`;
        view.fillRect(left, y + line * 3 - (line ? 1 : 0), w, thick);
      }
    }

    /* Valley mist rises and falls once per breath. */
    if (scene.breathing) {
      const breath = .5 + .5 * Math.sin(seconds * scene.breathing / 60 * Math.PI * 2), tall = Math.round(lerp(5, 13, breath) * lerp(1, .5, tilt));
      for (let y = 0; y < tall; y += 1) {
        view.fillStyle = `rgb(${mix([226, 236, 238], [120, 138, 176], 1 - light).map(Math.round).join(" ")} / ${(1 - y / tall) * lerp(.2, .36, breath)})`;
        for (let x = 0; x < W; x += 6) { const lift = Math.round(Math.sin(x / 23 + seconds * .15) * 2); view.fillRect(x, horizon + 1 - y + lift, 6, 1); }
      }
    }

    /* Flowers mark steps: one clump per hour along the meadow's edge. */
    const most = Math.max(1000, ...scene.steps.map(item => item[1])), bloom = clamp(H / 240, .9, 1.4) * lerp(1, .4, tilt);
    scene.flowerTop = horizon - 2;
    for (const [hour, steps] of scene.steps) {
      if (steps < 25) continue;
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
      view.fillStyle = `rgb(214 238 255 / ${lerp(.4, .85, light) * scene.shade})`;
      for (let n = 0; n < glints; n += 1) { const at = Math.floor(hash(n, Math.floor((beat + n) / 4)) * water.length / 2) * 2; view.fillRect(water[at], water[at + 1], 2 + n % 2, 1); }
    }

    const stand = (art, x, row, big = 1) => {
      const spot = project(cam, x, row), scale = spot.scale * big, w = Math.max(1, Math.round(art.width * scale)), h = Math.max(1, Math.round(art.height * scale));
      view.drawImage(art, Math.round(spot.x - w / 2), Math.round(spot.y - h), w, h); return { x: spot.x, y: spot.y - h, scale };
    };
    const big = clamp(H / 240, .9, 1.4);
    /* A cabin window blinks at the resting heart rate. */
    if (scene.resting) {
      const lit = reduced.matches || (seconds * scene.resting / 60) % 1 < .45;
      scene.cabin = stand(lit ? cabinLit : cabinDark, W * .86, cam.reach0 * .3, big);
      if (lit && light < .8) { const glow = project(cam, W * .86, cam.reach0 * .3); view.fillStyle = "rgb(255 210 120 / .16)"; view.fillRect(Math.round(glow.x - 9 * glow.scale), Math.round(glow.y - 11 * glow.scale), Math.round(12 * glow.scale), Math.round(10 * glow.scale)); }
    }
    /* The campfire grows with active energy. */
    if (scene.fire) {
      const spot = stand(flames[Math.floor(seconds * 6) % 3], W * (W < 200 ? .6 : .46), cam.reach0 * (W < 200 ? .66 : .5), big * (.65 + scene.fire * .65));
      const glow = Math.round(16 * spot.scale), foot = Math.round(spot.y + 14 * spot.scale);
      view.fillStyle = `rgb(255 150 60 / ${lerp(.17, .06, light)})`;
      for (const part of [1, .62]) for (let y = -Math.round(glow * .34 * part); y <= glow * .34 * part; y += 1) { const half = Math.round(glow * part * Math.sqrt(Math.max(0, 1 - (y / (glow * .34 * part)) ** 2))); view.fillRect(Math.round(spot.x) - half, foot + y, half * 2, 1); }
      scene.fireSpot = { x: spot.x, y: spot.y };
    }
  }
  const cabinLit = cabin(true), cabinDark = cabin(false);

  /* ---- Tags ---- */

  let tagKey = "";
  function placeTags(cam) {
    const fade = clamp(1 - cam.travelled / (H * .22), 0, 1);
    labelHost.style.opacity = fade; labelHost.inert = fade < .3;
    if (cam.travelled > H * .25) return;
    const tags = [], heart = scene.heart, tops = scene.tops, narrow = W * unit < 700;
    const add = (href, text, x, y) => tags.push({ href, text, x: x * unit, y: y * unit });
    if (signedOut) add("/auth/login", "Connect Google", W / 2, H * .9);
    const day = scene.sleep.length && scene.slept !== null ? [...scene.sleep].sort((a, b) => b[1] - b[0] - a[1] + a[0])[0] : null;
    add("#summary", scene.away ? clockText(scene.hour) : `${clockText(scene.hour)} now`, scene.sunX, enabled ? scene.sunY + scene.sunSize + 14 : 14);
    if (scene.away && !signedOut && !heart.length && scene.state !== "ready") add("#timelineSection", scene.state === "loading" ? `Loading ${dayText(scene.date)}` : `${dayText(scene.date)} couldn't be loaded`, W / 2, cam.horizon * .72);
    else if (scene.isPast && scene.day && !scene.day.heart.length && !scene.day.steps.length) add("#timelineSection", `Nothing recorded on ${dayText(scene.date)}`, W / 2, cam.horizon * .72);
    if (heart.length) {
      const last = heart.at(-1), fresh = scene.hour - last[0] < .5, column = clamp(Math.round(last[0] / 24 * W), 0, W - 1);
      let best = heart[0]; for (const point of heart) if (point[1] > best[1]) best = point;
      const at = fresh ? column : clamp(Math.round(best[0] / 24 * W), 0, W - 1);
      let peak = at; while (tops && peak > at - 6 && peak > 0 && tops[peak] !== tops[peak]) peak -= 1; /* The ridge can end a column or two early. */
      add("#heart", fresh ? `Heart rate ${Math.round(last[1])}` : `Heart rate, highest ${Math.round(best[1])}`, at, (tops && tops[peak] === tops[peak] ? tops[peak] : cam.horizon * .6) - 5);
    }
    if (scene.asleep) add("#sleep", "Asleep", scene.hour / 24 * W, cam.horizon * .3);
    else if (day) add("#sleep", `Slept ${hoursText(scene.slept)}`, (day[0] + day[1]) / 48 * W, cam.horizon * .3);
    if (scene.stepTotal !== null) { const top = scene.steps.reduce((a, b) => b[1] > a[1] ? b : a, [clamp(scene.hour - 1, 0, 22), 0]); add("#steps", `${whole(scene.stepTotal)} steps`, (top[0] + .5) / 24 * W, enabled ? scene.flowerTop : cam.horizon + 26); }
    if (enabled) {
      if (scene.resting && scene.cabin) add("#heart", `Resting heart ${Math.round(scene.resting)}`, scene.cabin.x, scene.cabin.y - 2);
      if (scene.energy !== null && scene.fireSpot) add("#energy", `${whole(scene.energy)} kcal burned moving`, scene.fireSpot.x, scene.fireSpot.y - 2);
      if (scene.hrv !== null && water.length) add("#body", `Heart rate variability ${Math.round(scene.hrv)} ms`, W * (narrow ? .3 : .12), H * .93);
      if (scene.ready && scene.cloud) add("#summary", `Readiness ${scene.ready.score}`, scene.cloud.x + scene.cloud.width / 2, scene.cloud.y - 1);
      if (scene.breathing) add("#body", `${scene.breathing.toFixed(1)} breaths a minute asleep`, W * (scene.hour > 12 ? .2 : .75), cam.horizon - 2);
    }
    for (const move of scene.moves) if (Number.isFinite(move.y)) add("#energy", `${move.title}, ${clockText(move.from)}`, move.x, move.y - 2);

    const key = tags.map(tag => tag.href + tag.text).join("|") + W + unit;
    if (key !== tagKey) {
      tagKey = key;
      labelHost.replaceChildren(...tags.map(tag => { const link = document.createElement("a"); link.href = tag.href; link.textContent = tag.text; return link; }));
    }
    /* Later tags give way: nudge up, then down, then drop. */
    measureDial();
    const taken = dialBox ? [dialBox] : [], edge = stage.clientWidth;
    [...labelHost.children].forEach((link, index) => {
      link.hidden = false;
      const tag = tags[index], w = link.offsetWidth, h = link.offsetHeight, x = clamp(tag.x - w / 2, 8, edge - w - 8);
      const spot = [0, -1, -2, -3, 1, 2].map(step => tag.y - h + step * (h + 3)).find(y => y > 6 && y + h < stage.clientHeight - 6 && !taken.some(box => x < box.x + box.w + 5 && x + w + 5 > box.x && y < box.y + box.h + 3 && y + h + 3 > box.y));
      if (spot === undefined) { link.hidden = true; return; }
      taken.push({ x, y: spot, w, h }); link.style.transform = `translate(${Math.round(x)}px, ${Math.round(spot)}px)`;
    });
  }

  /* With the landscape off, the same day is a plain chart. */
  function paintPlain(cam) {
    view.fillStyle = "#121c17"; view.fillRect(0, 0, W, H);
    if (cam.travelled > H) return;
    view.fillStyle = "#0a100d"; for (const [from, to] of scene.sleep) view.fillRect(from / 24 * W, 0, (to - from) / 24 * W, cam.horizon);
    view.fillStyle = "#f0a48c";
    const line = columns(scene.heart, 0, scene.heart.at(-1)?.[0] ?? 0); let previous = NaN; scene.tops = new Float32Array(W).fill(NaN);
    for (let x = 0; x < W; x += 1) {
      if (line[x] !== line[x]) { previous = NaN; continue; }
      const y = Math.round(cam.horizon - ridgeRise(cam, line[x])), from = previous === previous ? Math.min(previous, y) : y; scene.tops[x] = y;
      view.fillRect(x, from, 1, Math.abs((previous === previous ? previous : y) - y) + 1); previous = y;
    }
    view.fillStyle = "#c9a13a"; const most = Math.max(1000, ...scene.steps.map(item => item[1]));
    for (const [hour, steps] of scene.steps) { const h = Math.round(steps / most * 26); view.fillRect(Math.round(hour / 24 * W) + 1, cam.horizon + 30 + 26 - h, Math.max(1, Math.floor(W / 24) - 2), h); }
    view.fillStyle = "#e8eee9"; view.fillRect(Math.round(scene.hour / 24 * W), 0, 1, cam.horizon);
    scene.sunX = Math.round(scene.hour / 24 * W);
    for (const move of scene.moves) { move.x = Math.round((move.from + move.to) / 48 * W); const top = scene.tops[clamp(move.x, 0, W - 1)]; move.y = (top === top ? top : cam.horizon * .7) - 8; }
  }

  /* ---- Loop ---- */

  let shown = "", tagged = 0;
  function draw(time) {
    if (!W || !scene) return;
    const cam = camera(), key = `${cam.travelled}|${W}|${H}`;
    if (!enabled) { if (dirty || key !== shown) { paintPlain(cam); placeTags(cam); } strip.hidden = true; shown = key; dirty = false; return; }
    const moved = dirty || key !== shown;
    if (moved) paintBase(cam);
    view.imageSmoothingEnabled = false;
    view.drawImage(base, 0, 0);
    paintLife(cam, time);
    /* Metrics pass behind this copy of the sky and mountains, over the horizon. */
    strip.hidden = cam.tilt < .5;
    if (!strip.hidden) { const cut = cam.horizon + 3; stripView.clearRect(0, 0, W, H); stripView.drawImage(canvas, 0, 0, W, cut, 0, 0, W, cut); }
    if (moved || time - tagged > 1500) { placeTags(cam); tagged = time; }
    shown = key; dirty = false;
    canvas.classList.add("ready");
  }
  const small = matchMedia("(max-width: 760px)");
  function tick(time) {
    frame = 0;
    if (!onScreen || document.hidden) return;
    const waiting = time - lastPaint < 1000 / (small.matches ? 8 : 12);
    if (!waiting || dirty || wake) { draw(time); if (!waiting) lastPaint = time; wake = false; }
    if (enabled && !reduced.matches) schedule();
  }
  let wake = false;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const nudge = () => { wake = true; schedule(); };

  function refresh(rows = true) {
    scene = describe(); dirty = true;
    const sun = sunElevation(scene.hour, scene.date), root = document.documentElement;
    root.dataset.dayPhase = sun < -.12 ? "night" : sun < .2 ? scene.hour < 12 ? "dawn" : "dusk" : "day";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", `rgb(${skyAt(sun).top.map(Math.round).join(",")})`);
    const facts = [scene.heart.length && `latest heart rate ${Math.round(scene.heart.at(-1)[1])}`, scene.slept !== null && `slept ${hoursText(scene.slept)}`, scene.stepTotal !== null && `${whole(scene.stepTotal)} steps`].filter(Boolean);
    canvas.setAttribute("aria-label", `Pixel landscape of Sard's day at ${clockText(scene.hour)}${facts.length ? `: ${facts.join(", ")}` : scene.state === "failed" ? ": readings could not be loaded" : ""}.`);
    showDial(); if (rows) drawRows(); nudge();
    onView({ live: !scene.away, isPast: scene.isPast, date: scene.date, hour: scene.hour, day: scene.day, state: scene.state, heart: scene.heart });
  }

  /* ---- Sundial: turning it moves the whole scene through time ---- */

  const dialHost = document.querySelector("#sundial"), dial = document.querySelector("#dial"), dialText = document.querySelector("#dialText"), dialDate = document.querySelector("#dialDate");
  const dialNow = document.querySelector("#dialNow"), dialBack = document.querySelector("#dialBack"), dialNext = document.querySelector("#dialNext");
  const dialView = dial.getContext("2d");
  dial.width = dial.height = DIAL;
  const dayText = (date, extra) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric", ...(date.slice(0, 4) === dateOf(present()).slice(0, 4) ? {} : { year: "numeric" }), ...extra });
  let dialKey = "", settle = 0, turning = 0, startAsked = false;
  function showDial() {
    const now = present(), today = dateOf(now), { date, hour } = scene, key = [date, Math.floor(hour * 12), today, scene.away, Math.floor(now / 300000), first, signedOut].join();
    dialText.textContent = `${dayText(date, { weekday: "short" })}, ${clockText(hour)}`;
    dial.setAttribute("aria-valuenow", Math.floor(hour * 60)); dial.setAttribute("aria-valuetext", dialText.textContent);
    if (key === dialKey) return;
    dialKey = key;
    dialHost.hidden = signedOut;
    paintDial(dialView, { hour, date, limit: date === today ? now % DAY / HOUR : 24, nowHour: scene.away && date === today ? now % DAY / HOUR : null });
    dialDate.max = today; if (first) dialDate.min = first;
    if (document.activeElement !== dialDate) dialDate.value = date;
    dialNow.hidden = !scene.away; dialNext.disabled = date >= today; dialBack.disabled = Boolean(first) && date <= first;
  }
  async function findStart() {
    if (startAsked) return;
    startAsked = true;
    try {
      const response = await fetch("/api/timeline?metric=steps");
      if (!response.ok) throw new Error();
      first = (await response.json()).items[0]?.date || null; showDial();
    } catch { startAsked = false; }
  }
  function seekTo(wall) {
    findStart();
    const now = present();
    /* Within a few minutes of the present means the present. */
    seek = wall > now - 150000 ? null : Math.max(wall, first ? midnight(first) : midnight("2014-01-01"));
    if (!turning) turning = requestAnimationFrame(() => { turning = 0; refresh(clock().date !== scene.date); });
    /* Fetch once the dial rests, so sweeping past days does not request each one. */
    clearTimeout(settle);
    settle = setTimeout(() => { if (seek === null) return; const { date } = clock(); want(date); if (!first || date > first) want(shiftDate(date, -1)); refresh(); }, 260);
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
    if (step) seekTo(wallNow() + step); else if (event.key === "Home") seekTo(midnight(clock().date)); else if (event.key === "End") seekTo(present()); else return;
    event.preventDefault();
  });
  dialBack.addEventListener("click", () => seekTo(wallNow() - DAY));
  dialNext.addEventListener("click", () => seekTo(wallNow() + DAY));
  dialNow.addEventListener("click", () => { seekTo(present()); dial.focus({ preventScroll: true }); });
  dialDate.addEventListener("click", () => { findStart(); try { dialDate.showPicker(); } catch { /* The browser opens its own picker. */ } });
  dialDate.addEventListener("change", () => { if (dialDate.value && dialDate.validity.valid) seekTo(midnight(dialDate.value) + clock().hour * HOUR); });

  /* ---- Rows of drawn charts between the metrics ---- */

  function row(host, items, art) {
    if (!host) return;
    const width = host.clientWidth, count = items.length;
    if (!width) return;
    if (!count) { host.replaceChildren(Object.assign(document.createElement("p"), { className: "row-empty", textContent: insights || scene.day ? "No readings yet." : scene.state === "failed" ? "Readings couldn't be loaded." : "Loading readings." })); return; }
    const step = 3, w = Math.floor(width / step), h = 52, most = Math.max(...items.map(item => item.value || 0), 1e-6), slot = w / count;
    const picture = document.createElement("canvas"); picture.width = w; picture.height = h; picture.setAttribute("aria-hidden", "true");
    const c = picture.getContext("2d"); c.fillStyle = "rgb(255 255 255 / .28)"; c.fillRect(0, h - 1, w, 1);
    const marks = items.map((item, index) => {
      const x = Math.round((index + .5) * slot), tall = item.value ? Math.max(2, Math.round(item.value / most * (h - 8))) : 0;
      if (enabled) { if (tall) art(c, x, h - 1, tall, Math.max(1, Math.floor(slot * .62)), index); }
      else { c.fillStyle = "#9fb5a8"; const flat = Math.max(1, Math.floor(slot * .62)); c.fillRect(x - (flat >> 1), h - 1 - tall, flat, tall); }
      const mark = document.createElement("span"); mark.dataset.tip = item.tip; mark.style.left = `${index / count * 100}%`; mark.style.width = `${100 / count}%`; return mark;
    });
    const list = document.createElement("p"); list.className = "row-axis"; list.append(...[items[0], items[Math.floor(count / 2)], items.at(-1)].map(item => Object.assign(document.createElement("span"), { textContent: item.label })));
    const box = document.createElement("div"); box.className = "row-box"; box.setAttribute("role", "img"); box.setAttribute("aria-label", items.map(item => item.tip.replace("|", ", ")).join("; ")); box.append(picture, ...marks);
    host.replaceChildren(box, list);
  }
  const rect = (c, color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  function drawRows() {
    const date = scene.date, nice = key => new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric" });
    const back = count => Array.from({ length: count }, (_, index) => shiftDate(date, index - count + 1));
    const series = insights?.series || {};
    row(document.querySelector("#sleepRow"), insights ? back(14).map(day => { const value = valueOn(series.sleepDuration, day); return { value, label: nice(day), tip: `${value === null ? "No sleep recorded" : `${hoursText(value)} asleep`}|${nice(day)}` }; }) : [], (c, x, foot, tall, width) => {
      const left = x - (width >> 1); rect(c, "#6b7391", left, foot - tall, width, tall); rect(c, "#a7b0d2", left, foot - tall, Math.max(1, width >> 1), tall); rect(c, "#e6ebff", left, foot - tall, width, 1);
      for (let y = foot - tall + 4; y < foot - 1; y += 6) rect(c, "#565d7c", left + 1 + y % 3, y, Math.max(1, width >> 1), 1);
    });
    row(document.querySelector("#stepsRow"), scene.day ? Array.from({ length: 24 }, (_, hour) => { const value = scene.daySteps.find(item => item[0] === hour)?.[1] ?? null; return { value, label: clockText(hour), tip: `${value === null ? scene.isPast ? "No steps" : "No steps yet" : `${whole(value)} steps`}|${clockText(hour)} to ${clockText(hour + 1)}` }; }) : [], (c, x, foot, tall, width) => {
      rect(c, "#4d8a45", x, foot - tall, 1, tall); if (tall > 9) { rect(c, "#4d8a45", x + 1, foot - (tall >> 1), 2, 1); rect(c, "#4d8a45", x - 2, foot - (tall >> 1) + 3, 2, 1); }
      const r = clamp(Math.floor(width / 3), 1, 3); rect(c, "#ffd03e", x - r, foot - tall - 1, r * 2 + 1, 3); rect(c, "#ffd03e", x - 1, foot - tall - 1 - Math.min(2, r), 3, 3 + Math.min(2, r) * 2); rect(c, "#a65c18", x, foot - tall, 1, 1);
    });
    const workouts = insights?.workouts || [];
    row(document.querySelector("#workoutRow"), insights ? back(14).map(day => { const done = workouts.filter(item => item.date === day), value = done.reduce((sum, item) => sum + item.minutes, 0); return { value, label: nice(day), tip: `${value ? `${whole(value)} min, ${done.map(item => item.title).join(", ")}` : "No workouts"}|${nice(day)}` }; }) : [], (c, x, foot, tall) => { const tree = pineSprite(Math.max(7, tall)); c.drawImage(tree, x - (tree.width >> 1), foot - tree.height); });
    const energy = scene.energy, usual = usualRange(series.activeEnergy, date);
    const text = document.querySelector("#energyText");
    document.querySelector("#sleepRowTitle").textContent = scene.isPast ? `14 nights to ${dayText(date)}` : "Last 14 nights";
    document.querySelector("#workoutRowTitle").textContent = `Workout minutes, ${scene.isPast ? `14 days to ${dayText(date)}` : "last 14 days"}`;
    text.textContent = energy === null ? scene.isPast ? scene.state === "loading" ? `Loading ${dayText(date)}.` : "No active energy was recorded that day." : "Active energy hasn't synced yet today." : `${say("activeEnergy", energy)} burned moving${scene.isPast ? "" : " so far"}${usual ? `, against ${say("activeEnergy", usual.median)} on a typical full day` : ""}.`;
  }

  /* ---- Wiring ---- */

  new ResizeObserver(() => { resize(); if (scene) { drawRows(); nudge(); } }).observe(stage);
  new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; if (onScreen) nudge(); }).observe(land);
  addEventListener("scroll", nudge, { passive: true });
  reduced.addEventListener("change", nudge);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { load(); refresh(); } });
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  setInterval(() => { if (!document.hidden) load(); }, 120000);
  resize(); refresh();

  return {
    load,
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
