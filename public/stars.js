import { PIXEL } from "/art.js?v=2";
import { moonFace, phaseName } from "/sky.js?v=2";
import { ahead, balance, BIRTH, BODIES, ELEMENTS, HOUSES, houseOf, links, moonEffect, ordinal, PLACEMENTS, POINTS, signOf, SIGNS, skyAtMoment, transits } from "/chart.js?v=1";

/* The astrology section: Sard's birth chart, and the sky at the moment on the sundial laid over it. */
const TONES = { fire: [214, 104, 74], earth: [104, 146, 84], air: [214, 178, 92], water: [78, 134, 190] };
/* The twelve signs, seven pixels square. */
const GLYPHS = [
  ".##.##.|#..#..#|#..#..#|...#...|...#...|...#...|...#...", "#.....#|.#...#.|..###..|.#...#.|.#...#.|.#...#.|..###..", "#######|..#.#..|..#.#..|..#.#..|..#.#..|..#.#..|#######",
  ".####..|##...#.|##.....|.......|.....##|.#...##|..####.", "..###..|.#...#.|.#...#.|##..#..|##..#..|....#..|.....##", "#.#.#..|##.#.#.|#..#.##|#..#.##|#..#.##|#..#.#.|#..##.#",
  "..###..|.#...#.|.#...#.|##.#.##|.......|.......|#######", "#.#.#..|##.#.#.|#..#.#.|#..#.#.|#..#.#.|#..#.##|......#", "...####|.....##|....#.#|.#.#...|..#....|.#.#...|#......",
  "#..##..|#.#..#.|##...#.|#...##.|#..#..#|#..#..#|....##.", ".......|.#..#.#|#.##.#.|.......|.#..#.#|#.##.#.|.......", "#.....#|.#...#.|.#...#.|#######|.#...#.|.#...#.|#.....#"
].map(rows => rows.replaceAll("|", ""));

const place = degrees => `${SIGNS[signOf(degrees)]} ${Math.floor(degrees % 30)}°`;
const inHouse = degrees => `${ordinal(houseOf(degrees) + 1)} house`;

export function initStars() {
  const $ = id => document.getElementById(id), canvas = $("starWheel"), c = canvas.getContext("2d");
  const cell = (tag, text, name) => { const node = document.createElement(tag); node.textContent = text; if (name) node.className = name; return node; };
  const dot = key => { const node = document.createElement("i"); node.style.background = BODIES[key]?.color || "#fff0ba"; return node; };
  const row = (keys, title, text, aside) => { const item = document.createElement("li"), marks = document.createElement("span"); marks.className = "marks"; marks.append(...keys.map(dot)); const body = document.createElement("div"), head = cell("strong", title); if (aside) head.append(" ", cell("small", aside)); body.append(head, cell("p", text)); item.append(marks, body); return item; };
  const first = [["sun", "Sun", "The core: warm, proud and generous."], ["moon", "Moon", "The inner life: dreamy, gentle and quick to sense a mood."], ["rising", "Rising", "The first impression: intense, private and determined."]];
  $("birthSigns").replaceChildren(...first.map(([key, name, text]) => { const item = document.createElement("div"); item.append(cell("dt", name), cell("dd", SIGNS[signOf(BIRTH[key])]), cell("p", text)); return item; }));
  $("birthPlaces").replaceChildren(...Object.entries(PLACEMENTS).map(([key, [text, strong]]) => row([key], `${BODIES[key].name} in ${SIGNS[signOf(BIRTH[key])]}`, `${text} ${ordinal(houseOf(BIRTH[key]) + 1)} house: ${HOUSES[houseOf(BIRTH[key])]}.`, `${Math.floor(BIRTH[key] % 30)}°${strong ? ", strong here" : ""}`)));
  $("birthLinks").replaceChildren(...links().slice(0, 10).map(({ a, b, name, text, off }) => row([a, b], `${POINTS[a].name} ${name} ${POINTS[b].name}`, text, off < 1 ? "nearly exact" : `${Math.round(off)}° off exact`)));
  const parts = balance();
  $("birthBalance").replaceChildren(...ELEMENTS.map((name, index) => { const item = document.createElement("div"), bar = document.createElement("span"); bar.className = "blocks"; for (let n = 0; n < 10; n += 1) { const block = document.createElement("i"); block.style.background = n < parts[index] ? `rgb(${TONES[name].join(" ")})` : "rgb(246 236 208 / .1)"; bar.append(block); } item.append(cell("dt", name[0].toUpperCase() + name.slice(1)), bar, cell("dd", parts[index])); return item; }));
  let shown = "", sky = [], series = null;

  function paint() {
    const room = canvas.parentElement.clientWidth;
    if (!room || !sky.length) return;
    const fit = Math.floor(Math.min(room, 520) / PIXEL), size = fit - (fit % 2 ? 0 : 1), middle = size >> 1, outer = middle - .5, inner = outer - 12, split = Math.round(inner * .64);
    canvas.width = canvas.height = size; canvas.style.width = canvas.style.height = `${size * PIXEL}px`;
    /* The rising sign starts at the left, and the signs run anticlockwise. */
    const spin = signOf(BIRTH.rising) * 30, image = c.createImageData(size, size), own = new Set(["sun", "moon", "rising"].map(key => signOf(BIRTH[key])));
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const dx = x - middle, dy = y - middle, r = Math.hypot(dx, dy);
      if (r > outer) continue;
      const turn = (Math.atan2(dy, -dx) / Math.PI * 180 + 360) % 360, sign = Math.floor(((turn + spin) % 360) / 30), within = turn % 30, edge = Math.min(within, 30 - within) / 180 * Math.PI * r < .55;
      let color;
      if (r > inner) { color = TONES[ELEMENTS[sign % 4]].map(part => part * (own.has(sign) ? 1 : .42)); if (edge || r > outer - 1 || r < inner + 1) color = [22, 34, 30]; }
      else color = Math.abs(r - split) < .5 ? [92, 124, 108] : edge && r > 5 ? [44, 66, 60] : r > split ? [26, 46, 50] : [15, 28, 34];
      image.data.set([...color, 255], (y * size + x) * 4);
    }
    c.putImageData(image, 0, 0);
    const spot = (degrees, r) => { const angle = (degrees - spin) / 180 * Math.PI; return [Math.round(middle - Math.cos(angle) * r), Math.round(middle + Math.sin(angle) * r)]; };
    GLYPHS.forEach((glyph, sign) => {
      const [x, y] = spot(sign * 30 + 15, (outer + inner) / 2); c.fillStyle = own.has(sign) ? "#1c1408" : "#efe6c4";
      for (let at = 0; at < 49; at += 1) if (glyph[at] === "#") c.fillRect(x - 3 + at % 7, y - 3 + Math.floor(at / 7), 1, 1);
    });
    /* Rising and midheaven are lines through the birth ring. */
    for (const key of ["rising", "midheaven"]) for (let r = split + 1; r < inner; r += 1) { c.fillStyle = "#fff0ba"; c.fillRect(...spot(BIRTH[key], r), 1, 1); }
    /* Bodies keep their true angle and step in or out only to avoid covering each other. */
    const settle = (items, from, to) => { const placed = []; for (const item of items) { let best = null; for (let step = 0; step <= Math.abs(to - from); step += 1) { const at = spot(item.degrees, from + Math.sign(to - from) * step), room = Math.min(99, ...placed.map(other => Math.max(Math.abs(other.at[0] - at[0]), Math.abs(other.at[1] - at[1])))); if (!best || room > best.room) best = { ...item, at, room }; if (room >= 5) break; } placed.push(best); } return placed; };
    const birth = settle(Object.keys(BODIES).map(key => ({ key, degrees: BIRTH[key] })), inner - 3, split + 3), now = settle(sky, split - 3, 6);
    /* Birth planets are squares, planets in the sky are crosses; the sky's own sun and moon are discs. */
    for (const halo of [true, false]) for (const [items, square] of [[birth, true], [now, false]]) for (const { key, at: [x, y] } of items) {
      const big = !square && (key === "sun" || key === "moon") ? 2 : 1, wide = big + (halo ? 1 : 0); c.fillStyle = halo ? "#0a1215" : BODIES[key].color;
      if (square) c.fillRect(x - wide, y - wide, wide * 2 + 1, wide * 2 + 1); else { const cut = big + (halo ? 0 : -1); c.fillRect(x - wide, y - cut, wide * 2 + 1, cut * 2 + 1); c.fillRect(x - cut, y - wide, cut * 2 + 1, wide * 2 + 1); }
    }
  }

  function showReadings() {
    const box = $("moonReadings");
    const today = new Date().toLocaleDateString("en-CA"), plain = unit => value => `${Math.round(value).toLocaleString()}${unit}`, hours = value => { const minutes = Math.round(value * 60); return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };
    const rows = [["sleepDuration", "Sleep", hours], ["hrv", "Heart rate variability", plain(" ms")], ["restingHeart", "Resting heart rate", plain(" bpm")], ["steps", "Steps", plain("")]].map(([key, name, say]) => { const found = moonEffect(series?.[key], today); return found && { name, say, ...found }; }).filter(Boolean);
    $("moonBlock").hidden = !rows.length;
    box.replaceChildren(...rows.map(({ name, say, full, other, real }) => { const line = document.createElement("tr"); line.append(cell("th", name), cell("td", say(full)), cell("td", say(other)), cell("td", real ? "Stands out" : "No clear difference")); line.firstChild.scope = "row"; return line; }));
    const real = rows.filter(item => item.real).length;
    $("moonVerdict").textContent = rows.length ? real ? `${real === 1 ? "One gap is" : `${real} gaps are`} wider than day-to-day noise would usually make, which can still happen by chance.` : "On these days, the moon leaves no clear mark." : "";
  }

  addEventListener("pixelchange", paint);
  new ResizeObserver(paint).observe(canvas.parentElement);
  return {
    setInsights(data) { series = data.series; showReadings(); },
    /* `at` is the real moment on the sundial; `day` how the page names it, or null for now. */
    show(at, day) {
      const key = `${Math.floor(at / 600000)}|${day}`;
      if (key === shown) return;
      shown = key; sky = skyAtMoment(at);
      $("skyDate").textContent = day ? `The sky on ${day}` : "The sky now";
      $("aheadTitle").textContent = day ? "What came next" : "Coming up";
      const moon = sky.find(body => body.key === "moon"), face = moonFace(at, -75), back = sky.filter(body => body.back).map(body => BODIES[body.key].name);
      $("skyMoon").textContent = `${phaseName(face)}, ${Math.round(face.lit * 100)}% lit, in ${SIGNS[signOf(moon.degrees)]}. That is the ${inHouse(moon.degrees)} in Sard's chart, which astrology ties to ${HOUSES[houseOf(moon.degrees)]}.${back.length ? ` Retrograde: ${back.join(", ")}.` : ""}`;
      $("skyPlaces").replaceChildren(...sky.map(({ key, degrees, back }) => { const item = document.createElement("li"); item.append(dot(key), cell("span", `${BODIES[key].name} ${place(degrees)}${back ? " R" : ""}`)); return item; }));
      const found = transits(at).slice(0, 7);
      $("skyNow").replaceChildren(...found.map(({ key, point, name, text, off, building }) => row([key, point], `${BODIES[key].name} ${name} birth ${POINTS[point].name}`, text, off < .15 ? "exact" : building ? "building" : "fading")));
      $("skyAhead").replaceChildren(...ahead(at).map(event => { const item = document.createElement("li"), body = document.createElement("div"), time = cell("time", new Date(event.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })); time.dateTime = new Date(event.at).toISOString().slice(0, 10); body.append(cell("strong", event.title), cell("p", event.text)); item.append(time, body); return item; }));
      canvas.setAttribute("aria-label", `Zodiac wheel with ${SIGNS[signOf(BIRTH.rising)]} rising at the left. Birth planets in the outer ring, the sky in the inner ring; both are listed beside it.`);
      paint();
    }
  };
}
