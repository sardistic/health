import { backward, moonFace, moonPlace, zodiac } from "./sky.js?v=3";
import { CYCLES, EXPECT, LINK_READINGS, SEASONS } from "./readings.js?v=1";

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

/* Planets standing in a sign they rule, or the one they are raised in. */
export const STRONG = new Set(["sun", "mercury", "venus", "jupiter", "saturn", "pluto"]);
const ANGLES = [["conjunct", 0, 0], ["sextile", 60, 1], ["square", 90, 2], ["trine", 120, 1], ["opposite", 180, 2]];
export const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
/* The nearest traditional angle between two places, with how far off exact it is. */
export function aspect(a, b, orb) {
  for (const [name, angle, kind] of ANGLES) { const off = Math.abs(apart(a, b) - angle); if (off <= orb) return { name, angle, kind, off }; }
  return null;
}
export function links() {
  return Object.entries(LINK_READINGS).map(([pair, text]) => { const [a, b] = pair.split("-"), found = aspect(BIRTH[a], BIRTH[b], 7); return found && { a, b, text, ...found }; }).filter(Boolean).sort((left, right) => left.off - right.off);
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

const signed = (a, b) => ((a - b) % 360 + 540) % 360 - 180;
const crossing = (a, b) => a === 0 || a * b < 0 && Math.abs(a - b) < 60 ? a / (a - b || 1) : null;
const SLOW = ["mars", "jupiter", "saturn", "uranus", "neptune", "pluto"];

/* How near the Sun's path the Moon must pass to touch Earth's full shadow, in degrees: the shadow's radius and its own, both larger when it is close. */
const shadow = km => { const parallax = Math.asin(6378.14 / km) * 180 / Math.PI; return 1.01 * (.9983 * parallax + .0024) - .2666 + .2725 * parallax; };
/* What a stretch of days holds: moons and eclipses, changes of direction, new signs, and exact angles from the slower planets. */
export function events(ms, days) {
  const found = [], track = Object.fromEntries(PLANETS.map(key => [key, Array.from({ length: days + 2 }, (_, day) => zodiac(key, ms + day * DAY))]));
  const add = (day, weight, title, text, more = {}) => found.push({ at: ms + day * DAY, weight, title, text, ...more });
  for (let day = 0; day < days; day += 1) {
    for (const [angle, name, meaning] of [[0, "New moon", "a fresh start for"], [180, "Full moon", "things come to a head in"]]) {
      let part = crossing(signed(track.moon[day] - track.sun[day], angle), signed(track.moon[day + 1] - track.sun[day + 1], angle));
      if (part === null) continue;
      for (let pass = 0; pass < 2; pass += 1) { const at = ms + (day + part) * DAY; part -= signed(zodiac("moon", at) - zodiac("sun", at), angle) / 12.2; }
      const at = ms + (day + part) * DAY, sky = moonPlace(at), house = houseOf(sky.lon), eclipse = Math.abs(sky.lat) * .996 < (angle ? shadow(sky.km) : 1.55), sign = SIGNS[signOf(sky.lon)];
      add(day + part, eclipse ? -1 : 0, eclipse ? `${angle ? "Lunar" : "Solar"} eclipse in ${sign}` : `${name} in ${sign}`, eclipse ? `A turning point in the ${ordinal(house + 1)} house, ${HOUSES[house]}. Read as setting the theme there for about six months.` : `The ${ordinal(house + 1)} house: ${meaning} ${HOUSES[house]}.`, { moon: true });
    }
    for (const key of PLANETS) {
      if (key === "moon") continue;
      const [a, b, c] = track[key].slice(day, day + 3), body = BODIES[key], from = signed(b, a), to = signed(c, b);
      if (key !== "sun" && from * to < 0) add(day + .5 + from / (from - to), 1, `${body.name} turns ${to < 0 ? "retrograde" : "direct"}`, to < 0 ? `Second thoughts around Sard's ${body.about}.` : `What stalled around Sard's ${body.about} starts to move.`);
      if (signOf(a) !== signOf(b)) add(day + signed(from > 0 ? signOf(b) * 30 : signOf(a) * 30, a) / from, key === "sun" ? 1 : ["mercury", "venus", "mars"].includes(key) ? 2 : 0, `${body.name} enters ${SIGNS[signOf(b)]}`, `Attention moves to ${HOUSES[houseOf(b)]}.`, { sun: key === "sun" });
      if (SLOW.includes(key)) for (const point of Object.keys(POINTS)) for (const [name, angle, kind] of ANGLES) for (const side of angle % 180 ? [angle, -angle] : [angle]) {
        const part = crossing(signed(a, BIRTH[point] + side), signed(b, BIRTH[point] + side));
        if (part !== null) add(day + part, key === "mars" ? 2 : ["sun", "moon", "rising", "midheaven", "venus", "mars"].includes(point) ? 0 : .5, `${body.name} ${name} birth ${POINTS[point].name}`, `${body.does[kind]} ${POINTS[point].about}. ${EXPECT[key][kind]}`, { key, point, kind });
      }
    }
  }
  return found.sort((a, b) => a.at - b.at);
}
export const strongest = (list, most) => [...list].sort((a, b) => a.weight - b.weight || a.at - b.at).slice(0, most).sort((a, b) => a.at - b.at);
export const ahead = (ms, days = 45) => strongest(events(ms, days), 8);

/* Seven days, each by the Moon's house and its closest angles to the birth chart. */
export function week(ms) {
  return Array.from({ length: 7 }, (_, index) => {
    const start = ms + index * DAY, degrees = zodiac("moon", start + DAY / 2), hits = [];
    for (const point of ["sun", "moon", "rising", "midheaven", "venus", "mars", "mercury"]) {
      for (let hour = 0; hour < 24; hour += 2) {
        const link = aspect(zodiac("moon", start + hour * DAY / 24), BIRTH[point], .6);
        if (link) { hits.push({ point, ...link }); break; }
      }
    }
    return { at: start, degrees, house: houseOf(degrees), hits: hits.slice(0, 2), text: hits.slice(0, 2).map(({ point, kind }) => `${BODIES.moon.does[kind]} ${POINTS[point].about}.`).join(" ") };
  });
}

/* Twelve calendar months from a moment, each with the Sun's houses and its weightiest dates. */
export function year(ms) {
  const from = new Date(ms), all = events(ms, 366), stops = Array.from({ length: 13 }, (_, index) => index ? Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + index, 1) : ms);
  return stops.slice(0, 12).map((start, index) => {
    const inside = all.filter(event => event.at >= start && event.at < stops[index + 1]);
    return { at: start, first: houseOf(zodiac("sun", start)), turn: inside.find(event => event.sun)?.at || null, second: houseOf(zodiac("sun", stops[index + 1] - DAY / 4)), events: strongest(inside.filter(event => !event.sun), 5) };
  });
}
/* The next dates a slow planet touches any of these parts of the chart. */
export const nextFor = (list, points, most = 2) => list.filter(event => points.includes(event.point) && event.key !== "mars").slice(0, most);

/* Year lord: each birthday moves on one house. Only the place in the twelve-year round is kept here. */
const RULERS = ["mars", "venus", "mercury", "moon", "sun", "mercury", "venus", "mars", "jupiter", "saturn", "saturn", "jupiter"];
export function yearLord(ms) {
  const past = degrees => (degrees - 280 + 720) % 360, round = new Date(ms).getUTCFullYear() - 2025 - (past(zodiac("sun", ms)) < past(BIRTH.sun) ? 1 : 0);
  const read = step => { const house = ((round + step) % 12 + 12) % 12, sign = (signOf(BIRTH.rising) + house) % 12; return { house, sign, ruler: RULERS[sign] }; };
  return { now: read(0), next: read(1) };
}

/* Progressed Sun and Moon on each 1 January from 2014, in degrees that keep counting past 360. */
const PROGRESSED = {
  sun: [169.3, 170.3, 171.3, 172.3, 173.2, 174.2, 175.2, 176.2, 177.1, 178.1, 179.1, 180.1, 181, 182, 183, 184, 185, 186, 186.9, 187.9, 188.9, 189.9, 190.9, 191.9, 192.8, 193.8, 194.8, 195.8, 196.8, 197.8, 198.8, 199.8, 200.7, 201.7, 202.7],
  moon: [303.9, 317.9, 332.3, 347, 362, 377.1, 392.1, 407, 421.6, 435.7, 449.5, 462.8, 475.8, 488.5, 501, 513.3, 525.4, 537.3, 549.3, 561.1, 573, 584.8, 596.7, 608.7, 620.9, 633.2, 645.8, 658.8, 672.2, 686, 700.3, 715.1, 730.2, 745.5, 760.8]
};
export function progressed(key, ms) {
  const list = PROGRESSED[key], date = new Date(ms), begin = Date.UTC(date.getUTCFullYear(), 0, 1), part = (ms - begin) / (365.25 * DAY), slot = Math.max(0, Math.min(list.length - 2, date.getUTCFullYear() - 2014));
  return list[slot] + (list[slot + 1] - list[slot]) * Math.min(1, part);
}

/* The long view: slow planets meeting the main points of the chart, and the progressed Moon's seasons, over some years. */
export function chapters(ms, years = 14) {
  const step = 8 * DAY, count = Math.ceil(years * 365.25 / 8), found = new Map(), out = [];
  for (const key of ["jupiter", "saturn", "uranus", "neptune", "pluto"]) {
    const track = Array.from({ length: count + 1 }, (_, index) => zodiac(key, ms + index * step));
    for (const point of new Set([key, "sun", "moon", "rising", "midheaven"])) for (const [name, angle, kind] of ANGLES) {
      if (kind === 1 || key === "jupiter" && (angle || !["jupiter", "sun", "midheaven", "rising"].includes(point))) continue;
      if (point === key && !CYCLES[`${key}-${name}`]) continue;
      for (const side of angle % 180 ? [angle, -angle] : [angle]) for (let index = 0; index < count; index += 1) {
        const part = crossing(signed(track[index], BIRTH[point] + side), signed(track[index + 1], BIRTH[point] + side));
        if (part === null) continue;
        const at = ms + (index + part) * step, id = `${key}-${name}-${point}`, runs = found.get(id) || found.set(id, []).get(id), last = runs.at(-1);
        if (last && at - last.to < 700 * DAY) { last.to = at; last.passes += 1; } else runs.push({ key, point, name, kind, from: at, to: at, passes: 1 });
      }
    }
  }
  for (const run of [...found.values()].flat()) {
    const own = run.point === run.key && CYCLES[`${run.key}-${run.name}`];
    out.push({ ...run, title: own ? own[0] : `${BODIES[run.key].name} ${run.name} birth ${POINTS[run.point].name}`, text: own ? own[1] : `${BODIES[run.key].does[run.kind]} ${POINTS[run.point].about}. ${EXPECT[run.key][run.kind]}` });
  }
  for (let month = 1; month <= years * 12; month += 1) {
    const at = ms + month * 30.4375 * DAY, before = at - 30.4375 * DAY, a = progressed("moon", before), b = progressed("moon", at), gapA = a - progressed("sun", before), gapB = b - progressed("sun", at);
    if (signOf(a) !== signOf(b)) out.push({ key: "moon", from: at, to: at, passes: 1, title: `Progressed Moon enters ${SIGNS[signOf(b)]}`, text: `About two and a half years colored by ${SEASONS[signOf(b)]}.` });
    for (const [angle, title, text] of [[0, "Progressed new moon", "This comes about once in thirty years. A whole chapter closes and a new one starts small and unseen."], [180, "Progressed full moon", "The high point of a thirty-year round. What was started in the dark is out in the open."]]) if (Math.floor((gapA - angle) / 360) !== Math.floor((gapB - angle) / 360)) out.push({ key: "moon", from: at, to: at, passes: 1, title, text });
  }
  return out.sort((left, right) => left.from - right.from);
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
