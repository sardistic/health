/* Pixel artwork shared by the landscape and the graphs over it. Each metric grows
   its own thing, so a graph is recognisable before its label is read. */

/* One pixel size for everything drawn: the landscape sets it, the rest follows. */
export let PIXEL = 4;
export function setPixel(size) {
  if (size === PIXEL) return;
  PIXEL = size;
  document.documentElement.style.setProperty("--px", `${size}px`);
  dispatchEvent(new Event("pixelchange"));
}
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const hash = (x, y = 0) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };

export function sprite(width, height, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  paint((color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); });
  return canvas;
}

export function pineSprite(height, reachMost = Math.round(height * .3)) {
  const half = Math.max(1, Math.min(Math.round(height * .3), reachMost)), width = half * 2 + 1;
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

/* Flame outlines, tip to base, as [offset, half-width]; three flickering frames. */
export const flames = [[[1, 0], [1, 0], [0, 1], [0, 1], [-1, 2], [0, 2], [0, 3], [0, 3], [0, 3], [0, 2]], [[-1, 0], [0, 0], [0, 1], [1, 1], [0, 2], [0, 3], [0, 3], [0, 3], [0, 3], [0, 2]], [[0, 0], [-1, 0], [-1, 1], [0, 1], [0, 2], [1, 2], [0, 3], [0, 3], [0, 3], [0, 2]]].map(shape => sprite(13, 14, put => {
  put("#2e1f17", 1, 13, 11); put("#5c3c28", 2, 12, 9); put("#7a4f34", 3, 12, 3);
  shape.forEach(([shift, half], line) => { put(line < 3 ? "#ff7a2e" : "#ff9a3c", 6 + shift - half, line + 2, half * 2 + 1); if (half > 1) put("#ffd76a", 6 + shift - half + 1, line + 2, half * 2 - 1); if (half > 2) put("#fff4c2", 5 + shift, line + 2, 3); });
}));

const rect = (c, color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };

const flower = (petal, heart, stem = "#5a9c50") => (c, x, foot, tall, slot, seed) => {
  const r = clamp(Math.floor(slot / 5), 1, 3);
  rect(c, stem, x, foot - tall, 1, tall);
  if (tall > 9 && slot > 4) { const side = seed % 2 ? 1 : -1, at = foot - Math.round(tall * .45); rect(c, stem, x + side, at, side * Math.min(3, r + 1), 1); rect(c, stem, x - side, at + 4, -side * Math.min(3, r + 1), 1); }
  rect(c, petal, x - r, foot - tall, r * 2 + 1, Math.max(1, Math.min(3, r + 1)));
  if (r > 1) { rect(c, petal, x - 1, foot - tall - 1, 3, r + 3); rect(c, heart, x - (r > 2 ? 1 : 0), foot - tall + 1, r > 2 ? 3 : 1, 1); }
};
const pine = (c, x, foot, tall, slot) => { const tree = pineSprite(Math.max(6, tall), Math.max(1, Math.round(slot * .8))); c.drawImage(tree, x - (tree.width >> 1), foot - tree.height); };
const reed = (c, x, foot, tall, slot, seed) => {
  rect(c, "#6f9a58", x, foot - tall, 1, tall);
  if (slot > 4) { const side = seed % 2 ? 1 : -1; for (let step = 0; step < 4; step += 1) rect(c, "#587f49", x + side * (1 + (step >> 1)), foot - Math.round(tall * .3) - step * 2, 1, 2); }
  const head = clamp(Math.round(tall * .3), 2, 9), wide = slot > 7 ? 3 : 1;
  rect(c, "#b98350", x - (wide >> 1), foot - tall + 1, wide, head); if (wide > 1) rect(c, "#dcae76", x - 1, foot - tall + 1, 1, head);
};
const fire = (c, x, foot, tall, slot, seed) => {
  const wide = clamp(Math.round(slot * 1.05), 1, 17);
  if (wide < 3) { rect(c, "#ff9a3c", x, foot - tall, wide, tall); rect(c, "#ffd76a", x, foot - (tall >> 1), wide, tall >> 1); return; }
  c.drawImage(flames[seed % 3], 0, 2, 13, 12, x - (wide >> 1), foot - tall, wide, tall);
};
const cairn = (c, x, foot, tall, slot, seed) => {
  const most = clamp(Math.floor(slot * .4), 1, 6);
  for (let y = 0, level = 0; y < tall; y += 3, level += 1) { const h = Math.min(3, tall - y), half = Math.max(1, Math.round(most * (1 - y / tall * .5) - hash(seed, level))); rect(c, "#7c8a90", x - half, foot - y - h, half * 2 + 1, h); rect(c, "#b4c1c2", x - half, foot - y - h, half * 2, 1); }
};
/* A column of night sky: taller nights hold more stars. */
const night = (body, light) => (c, x, foot, tall, slot, seed) => {
  const wide = clamp(Math.floor(slot * .66), 1, 11), left = x - (wide >> 1);
  rect(c, body, left, foot - tall, wide, tall); rect(c, light, left, foot - tall, wide, 1);
  if (wide > 2) for (let star = 0; star < tall * wide / 26; star += 1) rect(c, hash(star, seed) > .35 ? "#f1f3ff" : light, left + Math.floor(hash(seed, star + 3) * wide), foot - tall + 2 + Math.floor(hash(star, seed + 9) * Math.max(1, tall - 3)), 1, 1);
};

/* Lines become ground seen from the side. */
const GROUND = {
  rock: { crest: "#d3e2e4", body: ["#7d98a6", "#5d7888", "#48636f"], far: "rgb(150 172 186 / .34)", cap: "#f4f8f4" },
  water: { crest: "#d6ecff", body: ["#4b8fc4", "#33719f", "#27597f"], far: "rgb(120 170 210 / .3)", glint: "#cfeaff" },
  mist: { crest: "#f2f7f6", body: ["#a9bcc4", "#889ca7", "#6c818c"], far: "rgb(200 215 220 / .25)" },
  hill: { crest: "#cfe39a", body: ["#6c9a55", "#547d47", "#42663c"], far: "rgb(140 180 120 / .3)" }
};

export const DRAWN = {
  workouts: pine, steps: flower("#ffd03e", "#a65c18"), distance: reed, activeMinutes: flower("#ff9d7a", "#8a3b2a"), zoneMinutes: flower("#f07fb4", "#7c2450"),
  floors: cairn, altitude: cairn, activeEnergy: fire, totalCalories: fire,
  sleepDuration: night("#6f66d6", "#dcd8ff"), deepSleep: night("#4a55b8", "#c3ccff"), remSleep: night("#9a6fd0", "#eedcff"),
  heart: "rock", restingHeart: "rock", hrv: "water", spo2: "water", respiratory: "mist", temperature: "mist", sleepEfficiency: "mist"
};
export const styleOf = metric => DRAWN[metric] || "hill";

function ground(c, name, points, base, low) {
  const look = GROUND[name], first = Math.round(points[0].x), last = Math.max(first + 1, Math.round(points.at(-1).x));
  let index = 0;
  for (let x = first; x <= last; x += 1) {
    while (index < points.length - 2 && points[index + 1].x < x) index += 1;
    const a = points[index], b = points[index + 1] || a, t = clamp((x - a.x) / (b.x - a.x || 1), 0, 1), at = key => Math.round((a[key] ?? a.y) + ((b[key] ?? b.y) - (a[key] ?? a.y)) * t);
    const top = at("y"), far = at("far");
    if (far < top) rect(c, look.far, x, far, 1, top - far);
    for (let y = top; y < base; y += 1) { const deep = (y - top) / 16 + hash(x, y) * .55; rect(c, look.body[clamp(Math.floor(deep), 0, 2)], x, y, 1, 1); }
    rect(c, look.crest, x, top, 1, 1);
    if (look.cap && top < low) rect(c, look.cap, x, top, 1, 2 + (hash(x, 3) * 3 | 0));
    if (look.glint) for (let y = top + 3; y < base; y += 4) if (hash(x >> 1, y) > .86) rect(c, look.glint, x, y, 1, 1);
    if (name === "hill" && hash(x, 5) > .55) rect(c, look.body[0], x, top - 1, 1, 1);
  }
}

/* `items` hold screen positions in CSS pixels: x, y, and optionally `far` (the day's high). `capAbove` is the height that gets snow. */
export function paint(canvas, { width, height, base, style, items, gap = Infinity, slot, capAbove = -1, sky = [] }) {
  const W = Math.ceil(width / PIXEL), H = Math.ceil(height / PIXEL), foot = Math.round(base / PIXEL);
  canvas.width = W; canvas.height = H; canvas.style.width = `${W * PIXEL}px`; canvas.style.height = `${H * PIXEL}px`;
  const c = canvas.getContext("2d");
  c.imageSmoothingEnabled = false;
  for (const [from, to] of sky) {
    const left = Math.round(from / PIXEL), wide = Math.round((to - from) / PIXEL);
    rect(c, "rgb(8 12 36 / .5)", left, 2, wide, foot - 2);
    for (let star = 0; star < wide * .9; star += 1) rect(c, "#e8ecff", left + Math.floor(hash(star, left) * wide), 3 + Math.floor(hash(left, star) * foot * .7), 1, 1);
  }
  if (typeof style === "string") {
    const points = items.map(item => ({ x: item.x / PIXEL, y: item.y / PIXEL, far: item.far === undefined ? undefined : item.far / PIXEL, at: item.at })), runs = [];
    for (const point of points) { const run = runs.at(-1); if (run && point.at - run.at(-1).at <= gap) run.push(point); else runs.push([point]); }
    for (const run of runs) ground(c, style, run, foot, capAbove / PIXEL);
  } else items.forEach((item, index) => { const tall = foot - Math.round(item.y / PIXEL); if (item.value > 0) style(c, Math.round(item.x / PIXEL), foot, Math.max(2, tall), slot / PIXEL, item.seed ?? index); });
  for (let x = 0; x < W; x += 1) { rect(c, "#4c6b3c", x, foot, 1, 1); if (hash(x, 2) > .7) rect(c, "#6d9150", x, foot - 1 - (hash(x, 4) > .6 ? 1 : 0), 1, 1); }
}

/* A small picture of what a metric grows, for its button. */
export function icon(metric) {
  const canvas = document.createElement("canvas"), style = styleOf(metric), at = value => value * PIXEL;
  paint(canvas, { width: at(9), height: at(9), base: at(8), slot: at(8), style, items: typeof style === "string" ? [[0, 6], [2, 3], [4, 5], [6, 2], [8, 5]].map(([x, y]) => ({ x: at(x), y: at(y), at: 0 })) : [{ x: at(4), y: 0, value: 1, seed: 1 }], capAbove: at(4) });
  canvas.setAttribute("aria-hidden", "true");
  return canvas;
}

/* A score as a ring of blocks, filled clockwise from the top. */
export function ring(canvas, score) {
  const size = Math.round(96 / PIXEL) | 1, middle = size >> 1, outer = size / 2, thick = Math.max(2, Math.round(size * .12));
  canvas.width = canvas.height = size; canvas.style.width = canvas.style.height = `${size * PIXEL}px`;
  const c = canvas.getContext("2d");
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const dx = x - middle, dy = y - middle, r = Math.hypot(dx, dy);
    if (r > outer || r <= outer - thick) continue;
    const share = (Math.atan2(dx, -dy) / Math.PI / 2 + 1) % 1, edge = r > outer - 1;
    rect(c, share * 100 < score ? edge ? "#b9e79a" : "#83bf68" : edge ? "#45604c" : "#2f4637", x, y, 1, 1);
  }
}

/* Chart marks in SVG keep their data and are redrawn as blocks of the same pixel:
   data-line "x,y …", data-band "x,top,bottom …" and data-dot "x,y", in the chart's own units. */
export function pixelate(root) {
  root.querySelectorAll("svg :is([data-line], [data-band], [data-dot])").forEach(mark => {
    const grid = mark.ownerSVGElement.getScreenCTM();
    if (!grid || !(grid.a > 0) || !(grid.d > 0)) return;
    const wide = PIXEL / grid.a, tall = PIXEL / grid.d, points = (mark.dataset.line || mark.dataset.band || mark.dataset.dot).split(" ").map(point => point.split(",").map(Number));
    if (mark.dataset.dot) {
      const [x, y] = points[0];
      mark.setAttribute("d", `M${(Math.round(x / wide) - 1) * wide},${(Math.round(y / tall) - 1) * tall}h${wide * 2}v${tall * 2}h${-wide * 2}Z`);
      return;
    }
    const first = Math.floor(points[0][0] / wide), spans = [];
    const reach = (column, low, high) => { const span = spans[column - first]; if (span) { span[0] = Math.min(span[0], low); span[1] = Math.max(span[1], high); } else spans[column - first] = [low, high]; };
    for (let index = 0; index < Math.max(1, points.length - 1); index += 1) {
      const a = points[index], b = points[index + 1] || a, from = Math.floor(a[0] / wide), to = Math.max(from, Math.floor(b[0] / wide));
      for (let column = from; column <= to; column += 1) {
        const t = [column * wide, (column + 1) * wide].map(x => clamp((x - a[0]) / (b[0] - a[0] || 1), 0, 1)), at = (key, share) => a[key] + (b[key] - a[key]) * share, last = a.length - 1;
        reach(column, Math.min(at(1, t[0]), at(1, t[1])), Math.max(at(last, t[0]), at(last, t[1])));
      }
    }
    mark.setAttribute("d", spans.map((span, index) => {
      const top = Math.floor(span[0] / tall), rows = Math.max(1, Math.floor(span[1] / tall) - top + (mark.dataset.line ? 1 : 0));
      return `M${(first + index) * wide},${top * tall}h${wide}v${rows * tall}h${-wide}Z`;
    }).join(""));
  });
}
