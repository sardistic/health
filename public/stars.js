import { PIXEL } from "/art.js?v=2";
import { backward, moonFace, phaseName, zodiac } from "/sky.js?v=1";

/* Sard's birth signs. Signs only, on purpose: degrees, birth planets or timed aspects would let a birth date be worked out,
   and that is not published. Rising rests on an estimated birth time; changing it here moves every house. */
const BIRTH = { sun: 4, moon: 11, rising: 7 };

const SIGNS = [
  ["Aries", "fire", "bold, direct and quick to start"], ["Taurus", "earth", "steady, patient and fond of comfort"], ["Gemini", "air", "curious, talkative and quick to change"], ["Cancer", "water", "protective, homely and led by feeling"],
  ["Leo", "fire", "warm, proud and generous"], ["Virgo", "earth", "careful, practical and exacting"], ["Libra", "air", "fair, sociable and keen on balance"], ["Scorpio", "water", "intense, private and determined"],
  ["Sagittarius", "fire", "restless, frank and hopeful"], ["Capricorn", "earth", "disciplined, dry and ambitious"], ["Aquarius", "air", "independent, inventive and a little detached"], ["Pisces", "water", "dreamy, gentle and quick to sense a mood"]
];
const HOUSES = ["self and appearance", "money and belongings", "talk and short trips", "home and family", "play and romance", "work and daily health", "partners", "shared money and big changes", "travel and belief", "career and reputation", "friends and plans", "rest and solitude"];
const BODIES = [["sun", "Sun", "energy and purpose", "#ffd34f"], ["moon", "Moon", "moods", "#eef1e2"], ["mercury", "Mercury", "talk and thought", "#9fd8c8"], ["venus", "Venus", "love and taste", "#ffb5c8"], ["mars", "Mars", "drive", "#ff7f5e"], ["jupiter", "Jupiter", "luck and growth", "#e2b98a"], ["saturn", "Saturn", "limits and duty", "#b7b0e6"]];
const TONES = { fire: [214, 104, 74], earth: [104, 146, 84], air: [214, 178, 92], water: [78, 134, 190] };
/* The twelve signs, seven pixels square. */
const GLYPHS = [
  ".##.##.|#..#..#|#..#..#|...#...|...#...|...#...|...#...", "#.....#|.#...#.|..###..|.#...#.|.#...#.|.#...#.|..###..", "#######|..#.#..|..#.#..|..#.#..|..#.#..|..#.#..|#######",
  ".####..|##...#.|##.....|.......|.....##|.#...##|..####.", "..###..|.#...#.|.#...#.|##..#..|##..#..|....#..|.....##", "#.#.#..|##.#.#.|#..#.##|#..#.##|#..#.##|#..#.#.|#..##.#",
  "..###..|.#...#.|.#...#.|##.#.##|.......|.......|#######", "#.#.#..|##.#.#.|#..#.#.|#..#.#.|#..#.#.|#..#.##|......#", "...####|.....##|....#.#|.#.#...|..#....|.#.#...|#......",
  "#..##..|#.#..#.|##...#.|#...##.|#..#..#|#..#..#|....##.", ".......|.#..#.#|#.##.#.|.......|.#..#.#|#.##.#.|.......", "#.....#|.#...#.|.#...#.|#######|.#...#.|.#...#.|#.....#"
].map(rows => rows.replaceAll("|", ""));

export function initStars() {
  const canvas = document.querySelector("#starWheel"), c = canvas.getContext("2d");
  const birth = document.querySelector("#birthSigns"), list = document.querySelector("#skyNow"), when = document.querySelector("#skyDate"), moonLine = document.querySelector("#skyMoon");
  const cell = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
  birth.replaceChildren(...[["Sun", BIRTH.sun, "the core"], ["Moon", BIRTH.moon, "the inner life"], ["Rising", BIRTH.rising, "the first impression"]].map(([name, sign, part]) => {
    const item = document.createElement("div"); item.append(cell("dt", name), cell("dd", SIGNS[sign][0]), cell("p", `For ${part}: ${SIGNS[sign][2]}.`)); return item;
  }));
  const house = sign => (sign - BIRTH.rising + 12) % 12;
  const ordinal = number => `${number}${number > 3 ? "th" : ["", "st", "nd", "rd"][number]}`;
  let shown = "", places = [];

  function paint() {
    const room = canvas.parentElement.clientWidth;
    if (!room || !places.length) return;
    const size = Math.floor(Math.min(room, 460) / PIXEL) - (Math.floor(Math.min(room, 460) / PIXEL) % 2 ? 0 : 1), middle = size >> 1, outer = middle - .5, inner = outer - 12;
    canvas.width = canvas.height = size; canvas.style.width = canvas.style.height = `${size * PIXEL}px`;
    /* The rising sign starts at the left, and the signs run anticlockwise. */
    const spin = BIRTH.rising * 30, image = c.createImageData(size, size), own = new Set(Object.values(BIRTH));
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const dx = x - middle, dy = y - middle, r = Math.hypot(dx, dy);
      if (r > outer) continue;
      const turn = (Math.atan2(dy, -dx) / Math.PI * 180 + 360) % 360, sign = Math.floor(((turn + spin) % 360) / 30), within = turn % 30, edge = Math.min(within, 30 - within) / 180 * Math.PI * r < .55;
      let color;
      if (r > inner) { color = TONES[SIGNS[sign][1]].map(part => part * (own.has(sign) ? 1 : .42)); if (edge || r > outer - 1 || r < inner + 1) color = [22, 34, 30]; }
      else color = edge && r > 9 ? [58, 84, 74] : r < 9 && r > 8 ? [58, 84, 74] : [18, 34, 40];
      image.data.set([...color, 255], (y * size + x) * 4);
    }
    c.putImageData(image, 0, 0);
    const spot = (degrees, r) => { const angle = (degrees - spin) / 180 * Math.PI; return [Math.round(middle - Math.cos(angle) * r), Math.round(middle + Math.sin(angle) * r)]; };
    GLYPHS.forEach((glyph, sign) => {
      const [x, y] = spot(sign * 30 + 15, (outer + inner) / 2); c.fillStyle = own.has(sign) ? "#1c1408" : "#efe6c4";
      for (let at = 0; at < 49; at += 1) if (glyph[at] === "#") c.fillRect(x - 3 + at % 7, y - 3 + Math.floor(at / 7), 1, 1);
    });
    for (const halo of [true, false]) places.forEach(({ degrees, color, name }, index) => {
      /* Each body keeps its own ring, the moon innermost, so two in one sign never cover each other. */
      const order = { moon: 0, mercury: 1, venus: 2, sun: 3, mars: 4, jupiter: 5, saturn: 6 }[name], [x, y] = spot(degrees, lerp(13, inner - 4, order / 6)), big = index < 2 ? 2 : 1;
      if (halo) { c.fillStyle = "#0c1518"; c.fillRect(x - big - 1, y - big, big * 2 + 3, big * 2 + 1); c.fillRect(x - big, y - big - 1, big * 2 + 1, big * 2 + 3); return; }
      c.fillStyle = color; c.fillRect(x - big, y - big + 1, big * 2 + 1, big * 2 - 1); c.fillRect(x - big + 1, y - big, big * 2 - 1, big * 2 + 1);
    });
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  addEventListener("pixelchange", paint);
  new ResizeObserver(paint).observe(canvas.parentElement);
  return {
    /* `at` is the real moment on the sundial; `day` how the page names it, or null for now. */
    show(at, day) {
      const key = `${Math.floor(at / 600000)}|${day}`;
      if (key === shown) return;
      shown = key;
      places = BODIES.map(([name, label, about, color]) => { const degrees = zodiac(name, at); return { name, label, about, color, degrees, sign: Math.floor(degrees / 30), back: backward(name, at) }; });
      when.textContent = day ? `The sky on ${day}` : "The sky now";
      const moon = places[1], face = moonFace(at, -75);
      moonLine.textContent = `${phaseName(face)}, ${Math.round(face.lit * 100)}% lit, in ${SIGNS[moon.sign][0]}. That is the ${ordinal(house(moon.sign) + 1)} house in Sard's chart, which astrology ties to ${HOUSES[house(moon.sign)]}.`;
      list.replaceChildren(...places.map(body => {
        const row = document.createElement("li"), dot = document.createElement("i"); dot.style.background = body.color;
        row.append(dot, cell("strong", `${body.label} in ${SIGNS[body.sign][0]}${body.back ? ", retrograde" : ""}`), cell("span", `${body.about[0].toUpperCase()}${body.about.slice(1)}, in the house of ${HOUSES[house(body.sign)]}`)); return row;
      }));
      canvas.setAttribute("aria-label", `Zodiac wheel with Scorpio rising at the left: ${places.map(body => `${body.label} in ${SIGNS[body.sign][0]}`).join(", ")}`.replace("Scorpio", SIGNS[BIRTH.rising][0]));
      paint();
    }
  };
}
