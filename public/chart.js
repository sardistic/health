import { backward, moonFace, zodiac } from "./sky.js?v=2";

/* Sard's birth chart and what tradition reads from it. Pure, so Node can test it.
   Places are degrees around the zodiac from the start of Aries. Rising and midheaven rest on an estimated
   birth time and a place of 40 degrees north; the moon moves a degree every two hours, the rest hardly at all. */
export const BIRTH = { sun: 145.8, moon: 347.7, mercury: 170.9, venus: 180.8, mars: 159.6, jupiter: 93.7, saturn: 277.7, uranus: 271.5, neptune: 279.9, pluto: 222.6, rising: 237.1, midheaven: 160.6 };
const DAY = 86400000;
export const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
export const ELEMENTS = ["fire", "earth", "air", "water"];
export const HOUSES = ["self and appearance", "money and belongings", "talk and short trips", "home and family", "play and romance", "work and daily health", "partners", "shared money and big changes", "travel and belief", "career and reputation", "friends and plans", "rest and solitude"];
export const signOf = degrees => Math.floor(((degrees % 360) + 360) % 360 / 30);
export const houseOf = degrees => (signOf(degrees) - signOf(BIRTH.rising) + 12) % 12;
export const ordinal = number => `${number}${number > 3 ? "th" : ["", "st", "nd", "rd"][number]}`;

export const BODIES = {
  sun: { name: "Sun", color: "#ffd34f", about: "confidence and sense of purpose", lasts: "for a few days", orb: 3, does: ["Puts a spotlight on", "Brings ease to", "Strains"] },
  moon: { name: "Moon", color: "#eef1e2", about: "moods and home life", lasts: "for a few hours", orb: 4, does: ["Stirs", "Soothes", "Unsettles"] },
  mercury: { name: "Mercury", color: "#9fd8c8", about: "thinking and talk", lasts: "for a few days", orb: 3, does: ["Turns attention to", "Clears the air around", "Muddles"] },
  venus: { name: "Venus", color: "#ffb5c8", about: "relationships and taste", lasts: "for a few days", orb: 3, does: ["Sweetens", "Smooths", "Tempts"] },
  mars: { name: "Mars", color: "#ff7f5e", about: "drive", lasts: "for a week or so", orb: 3, does: ["Fires up", "Gives a push to", "Grates on"] },
  jupiter: { name: "Jupiter", color: "#e2b98a", about: "luck and growth", lasts: "for a few weeks", orb: 2.5, does: ["Enlarges", "Opens doors for", "Overinflates"] },
  saturn: { name: "Saturn", color: "#b7b0e6", about: "sense of duty", lasts: "for a month or more", orb: 2.5, does: ["Puts weight on", "Steadies", "Tests"] },
  uranus: { name: "Uranus", color: "#7fe0ea", about: "need for freedom", lasts: "on and off for a year", orb: 2, does: ["Shakes awake", "Freshens", "Disrupts"] },
  neptune: { name: "Neptune", color: "#7f9dff", about: "ideals", lasts: "on and off for a year or two", orb: 2, does: ["Blurs", "Inspires", "Clouds"] },
  pluto: { name: "Pluto", color: "#d98a9c", about: "intensity and need for control", lasts: "on and off for two years", orb: 2, does: ["Overhauls", "Deepens", "Digs at"] }
};
const PLANETS = Object.keys(BODIES);
export const POINTS = { ...Object.fromEntries(PLANETS.map(key => [key, { name: BODIES[key].name, about: `Sard's ${BODIES[key].about}` }])), rising: { name: "Rising", about: "the way Sard comes across" }, midheaven: { name: "Midheaven", about: "Sard's career and reputation" } };

/* What tradition says of each planet in its birth sign. `strong` marks a sign the planet is said to rule or be raised in. */
export const PLACEMENTS = {
  sun: ["Pride, warmth, and a need to be seen doing something well.", true],
  moon: ["Feelings run deep and soak up everyone else's too. Quiet is how they drain away.", false],
  mercury: ["A precise, analytical mind that finds the flaw first and likes to measure things.", true],
  venus: ["Good taste, easy charm, and a dislike of open conflict.", true],
  mars: ["Energy goes into craft, systems and getting the details right.", false],
  jupiter: ["Luck grows through home, family and looking after people.", true],
  saturn: ["Serious ambition, long patience and high standards.", true],
  uranus: ["Shared by a generation that takes old institutions apart to see how they work.", false],
  neptune: ["Shared by a generation with practical dreams.", false],
  pluto: ["Shared by a generation drawn to whatever is hidden.", true]
};
const ANGLES = [["conjunct", 0, 0], ["sextile", 60, 1], ["square", 90, 2], ["trine", 120, 1], ["opposite", 180, 2]];
export const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
/* The nearest traditional angle between two places, with how far off exact it is. */
export function aspect(a, b, orb) {
  for (const [name, angle, kind] of ANGLES) { const off = Math.abs(apart(a, b) - angle); if (off <= orb) return { name, angle, kind, off }; }
  return null;
}
const LINKS = {
  "venus-uranus": "Restless in love and taste: drawn to the unusual, and quick to feel hemmed in.",
  "mars-neptune": "Drive and imagination pull the same way. Effort comes easily once there is a vision behind it.",
  "mars-midheaven": "Known for the work itself, and for the energy that goes into it.",
  "sun-rising": "What people meet first is guarded. The warmth behind it takes longer to show.",
  "mars-saturn": "Stamina: steady, disciplined effort that lasts.",
  "jupiter-uranus": "Big chances arrive suddenly, often by leaving the safe route.",
  "saturn-neptune": "A knack for turning ideals into something that works, with spells of doubt on the way.",
  "moon-mercury": "Gut and logic argue. One feels the answer while the other checks the numbers.",
  "jupiter-saturn": "A standing tug between growing and holding back.",
  "moon-pluto": "Strong instincts about people, and feelings that rarely stay on the surface.",
  "venus-jupiter": "Generous to a fault, with a taste for a little too much of a good thing."
};
export function links() {
  return Object.entries(LINKS).map(([pair, text]) => { const [a, b] = pair.split("-"), found = aspect(BIRTH[a], BIRTH[b], 7); return found && { a, b, text, ...found }; }).filter(Boolean).sort((left, right) => left.off - right.off);
}
export function balance() {
  const count = [0, 0, 0, 0];
  for (const key of PLANETS) count[signOf(BIRTH[key]) % 4] += 1;
  return count;
}
export const skyAtMoment = ms => PLANETS.map(key => ({ key, degrees: zodiac(key, ms), back: backward(key, ms) }));

/* Which planets now stand at an angle to the birth chart, slow and close ones first. */
export function transits(ms) {
  const found = [];
  for (const [rank, key] of PLANETS.entries()) {
    const body = BODIES[key], now = zodiac(key, ms), soon = zodiac(key, ms + (key === "moon" ? DAY / 24 : DAY / 2));
    for (const point of Object.keys(POINTS)) {
      const link = aspect(now, BIRTH[point], body.orb);
      if (link) found.push({ key, point, ...link, building: Math.abs(apart(soon, BIRTH[point]) - link.angle) < link.off, weight: link.off / body.orb - rank * .09, text: `${body.does[link.kind]} ${POINTS[point].about}, ${body.lasts}.` });
    }
  }
  return found.sort((a, b) => a.weight - b.weight);
}

/* What the next weeks hold: moons, changes of direction, new signs, and exact angles from the slower planets. */
export function ahead(ms, days = 45) {
  const events = [], track = Object.fromEntries(PLANETS.map(key => [key, Array.from({ length: days + 2 }, (_, day) => zodiac(key, ms + day * DAY))]));
  const signed = (a, b) => (a - b + 540) % 360 - 180, add = (day, weight, title, text) => events.push({ at: ms + day * DAY, weight, title, text });
  const crossing = (a, b) => a === 0 || a * b < 0 && Math.abs(a - b) < 60 ? a / (a - b || 1) : null;
  for (let day = 0; day < days; day += 1) {
    for (const [angle, name, meaning] of [[0, "New moon", "a fresh start for"], [180, "Full moon", "things come to a head in"]]) {
      const part = crossing(signed(track.moon[day] - track.sun[day], angle), signed(track.moon[day + 1] - track.sun[day + 1], angle));
      if (part !== null) { const place = zodiac("moon", ms + (day + part) * DAY); add(day + part, 0, `${name} in ${SIGNS[signOf(place)]}`, `The ${ordinal(houseOf(place) + 1)} house: ${meaning} ${HOUSES[houseOf(place)]}.`); }
    }
    for (const key of PLANETS) {
      if (key === "moon") continue;
      const [a, b, c] = [track[key][day], track[key][day + 1], track[key][day + 2]], body = BODIES[key], from = signed(b, a), to = c === undefined ? from : signed(c, b);
      if (key !== "sun" && from * to < 0) add(day + 1, 1, `${body.name} turns ${to < 0 ? "retrograde" : "direct"}`, to < 0 ? `Second thoughts around Sard's ${body.about}.` : `What stalled around Sard's ${body.about} starts to move.`);
      if (signOf(a) !== signOf(b)) { const sign = signOf(b), house = (sign - signOf(BIRTH.rising) + 12) % 12; add(day + .5, key === "sun" ? 1 : 2, `${body.name} enters ${SIGNS[sign]}`, `Attention moves to ${HOUSES[house]}.`); }
      if (["mars", "jupiter", "saturn", "uranus", "neptune", "pluto"].includes(key)) for (const point of Object.keys(POINTS)) for (const [name, angle, kind] of ANGLES) for (const side of angle % 180 ? [angle, -angle] : [angle]) {
        const part = crossing(signed(a, BIRTH[point] + side), signed(b, BIRTH[point] + side));
        if (part !== null) add(day + part, key === "mars" ? 2 : 0, `${body.name} ${name} birth ${POINTS[point].name}`, `${body.does[kind]} ${POINTS[point].about}.`);
      }
    }
  }
  return events.sort((a, b) => a.weight - b.weight || a.at - b.at).slice(0, 8).sort((a, b) => a.at - b.at);
}

/* Do the readings change around a full moon? Compares those days with the rest, and says when the gap is within ordinary noise. */
export function moonEffect(items, before) {
  const near = [], rest = [];
  for (const { date, value } of items || []) if (Number.isFinite(value) && date < before) (moonFace(Date.parse(`${date}T05:00:00Z`), -75).lit > .9 ? near : rest).push(value);
  if (near.length < 6 || rest.length < 12) return null;
  const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length, spread = list => { const middle = mean(list); return list.reduce((sum, value) => sum + (value - middle) ** 2, 0) / (list.length - 1) / list.length; };
  const full = mean(near), other = mean(rest);
  return { full, other, days: near.length, real: Math.abs(full - other) > 2 * Math.sqrt(spread(near) + spread(rest)) };
}
