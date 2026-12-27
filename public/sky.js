/* Where the sun and moon really are. Pure arithmetic from Meeus, "Astronomical Algorithms":
   the sun to about 0.01 degrees, the moon to a few hundredths. No DOM, so Node can test it. */

const RAD = Math.PI / 180, HOUR = 3600000, DAY = 24 * HOUR;
const sin = degrees => Math.sin(degrees * RAD), cos = degrees => Math.cos(degrees * RAD);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
/* Day length comes from 40 degrees north: Sard's real location is never published. */
export const LATITUDE = 40;
/* Sine of the altitude at which an upper edge touches the horizon, bent by the air. */
const EDGE = sin(-.833);

const days = ms => ms / DAY - 10957.5;
const tilt = T => 23.4392911 - .0130042 * T;
function equatorial(lon, lat, T) {
  const e = tilt(T);
  return { ra: Math.atan2(sin(lon) * cos(e) - Math.tan(lat * RAD) * sin(e), cos(lon)) / RAD, dec: Math.asin(sin(lat) * cos(e) + cos(lat) * sin(e) * sin(lon)) / RAD };
}
export function sunPlace(ms) {
  const T = days(ms + 70000) / 36525, M = 357.52911 + 35999.05029 * T;
  const centre = (1.914602 - .004817 * T) * sin(M) + .019993 * sin(2 * M) + .000289 * sin(3 * M);
  const lon = 280.46646 + 36000.76983 * T + centre - .00569 - .00478 * sin(125.04 - 1934.136 * T);
  return { lon, lat: 0, km: 149597871 * (1.000001 - .016709 * cos(M + centre)), ...equatorial(lon, 0, T) };
}
/* Largest terms only: D, M, M', F, longitude (millionths of a degree), distance (metres). */
const LON = [[0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968], [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149], [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733], [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743], [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0], [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210], [4, 0, -2, 0, 8548, -21636]];
const LAT = [[0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216]];
export function moonPlace(ms) {
  const T = days(ms + 70000) / 36525;
  const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, N = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  let lon = 0, lat = 0, far = 0;
  for (const [d, m, n, f, l, r] of LON) { const angle = d * D + m * M + n * N + f * F; lon += l * sin(angle); far += r * cos(angle); }
  for (const [d, m, n, f, b] of LAT) lat += b * sin(d * D + m * M + n * N + f * F);
  lon = 218.3164477 + 481267.88123421 * T + lon / 1e6; lat /= 1e6;
  return { lon, lat, km: 385000.56 + far / 1000, ...equatorial(lon, lat, T) };
}
/* Hour angle in degrees west of south, and the sine of the altitude as seen from the ground. */
function seen(place, ms, longitude) {
  const hour = ((280.46061837 + 360.98564736629 * days(ms) + longitude - place.ra) % 360 + 540) % 360 - 180;
  const altitude = Math.asin(sin(LATITUDE) * sin(place.dec) + cos(LATITUDE) * cos(place.dec) * cos(hour)) / RAD;
  return { hour, altitude: altitude - Math.asin(6378.14 / place.km) / RAD * cos(altitude) };
}
/* How much of the moon is lit, and which way its bright side faces: degrees anticlockwise from straight up. */
export function moonFace(ms, longitude) {
  const sun = sunPlace(ms), moon = moonPlace(ms), { hour } = seen(moon, ms, longitude);
  const apart = Math.acos(clamp(cos(moon.lat) * cos(moon.lon - sun.lon), -1, 1)), phase = Math.atan2(sun.km * Math.sin(apart), moon.km - sun.km * Math.cos(apart));
  const across = sun.ra - moon.ra, limb = Math.atan2(cos(sun.dec) * sin(across), sin(sun.dec) * cos(moon.dec) - cos(sun.dec) * sin(moon.dec) * cos(across)) / RAD;
  const lean = Math.atan2(sin(hour), Math.tan(LATITUDE * RAD) * cos(moon.dec) - sin(moon.dec) * cos(hour)) / RAD, i = Math.abs(phase) / RAD;
  return {
    lit: (1 + Math.cos(phase)) / 2, waxing: sin(moon.lon - sun.lon) > 0, facing: limb - lean,
    /* A half moon gives a tenth of a full moon's light, not half. */
    glow: Math.pow(10, -.4 * (.026 * i + 4e-9 * i ** 4))
  };
}
export function phaseName({ lit, waxing }) {
  if (lit < .015) return "New moon";
  if (lit > .985) return "Full moon";
  return `${waxing ? "Waxing" : "Waning"} ${lit < .47 ? "crescent" : lit > .53 ? "gibbous" : "half"} moon`;
}
/* The middle of a clock's time zone. American clocks run an hour ahead in summer without the ground moving. */
export function meridian(offset, now = Date.now()) {
  const local = new Date(now + offset), year = local.getUTCFullYear(), sunday = (month, nth) => { const first = new Date(Date.UTC(year, month, 1)).getUTCDay(); return Date.UTC(year, month, 1 + (7 - first) % 7 + 7 * (nth - 1), 2); };
  const summer = offset <= -3 * HOUR && offset >= -9 * HOUR && local.getTime() >= sunday(2, 2) && local.getTime() < sunday(10, 1);
  return (offset / HOUR - (summer ? 1 : 0)) * 15;
}

/* A day's sky, sampled every five minutes from its local midnight. */
const STEP = 12, SLOTS = 24 * STEP;
export function almanac(start, longitude) {
  const sun = new Float32Array(SLOTS + 1), moon = new Float32Array(SLOTS + 1), gap = new Float32Array(SLOTS + 1);
  for (let slot = 0; slot <= SLOTS; slot += 1) {
    const ms = start + slot / STEP * HOUR, s = seen(sunPlace(ms), ms, longitude), m = seen(moonPlace(ms), ms, longitude);
    sun[slot] = sin(s.altitude); moon[slot] = sin(m.altitude); gap[slot] = (m.hour - s.hour + 720) % 360 / 15;
  }
  const at = (values, hour) => { const place = clamp(hour, 0, 24) * STEP, slot = Math.min(SLOTS - 1, Math.floor(place)); return values[slot] + (values[slot + 1] - values[slot]) * (place - slot); };
  const crossing = (values, way) => { for (let slot = 0; slot < SLOTS; slot += 1) { const a = values[slot] - EDGE, b = values[slot + 1] - EDGE; if (a * way < 0 && b * way >= 0) return (slot + a / (a - b)) / STEP; } return null; };
  const faces = [], peak = values => { let best = 0; for (let slot = 1; slot <= SLOTS; slot += 1) if (values[slot] > values[best]) best = slot; return best / STEP; };
  return {
    sun: hour => at(sun, hour), moon: hour => at(moon, hour),
    /* Hours the moon trails the sun across the sky: 0 when new, 12 when full. */
    trail: hour => { const slot = Math.round(clamp(hour, 0, 24) * STEP); return gap[slot]; },
    /* The phase hardly changes in half an hour, so it is worked out once for each. */
    face: hour => { const half = Math.round(clamp(hour, 0, 24) * 2); return faces[half] ||= moonFace(start + half / 2 * HOUR, longitude); },
    sunTop: peak(sun), moonTop: peak(moon),
    sunrise: crossing(sun, 1), sunset: crossing(sun, -1), moonrise: crossing(moon, 1), moonset: crossing(moon, -1)
  };
}

/* A day in brief, for drawing many at once: the sine of the sun's altitude in each of `slots` parts, and how much of the moon is lit. */
export function daylight(start, longitude, slots) {
  return { heights: Float32Array.from({ length: slots }, (_, slot) => { const ms = start + (slot + .5) / slots * DAY; return sin(seen(sunPlace(ms), ms, longitude).altitude); }), lit: moonFace(start + DAY / 2, longitude).lit };
}

/* Planets from JPL's approximate orbits (1800 to 2050): size, eccentricity, tilt, position, perihelion, node, then their change per century. */
const ORBITS = {
  mercury: [.38709927, .20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, .00000037, .00001906, -.00594749, 149472.67411175, .16047689, -.12534081],
  venus: [.72333566, .00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, .0000039, -.00004107, -.0007889, 58517.81538729, .00268329, -.27769418],
  earth: [1.00000261, .01671123, -.00001531, 100.46457166, 102.93768193, 0, .00000562, -.00004392, -.01294668, 35999.37244981, .32327364, 0],
  mars: [1.52371034, .0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, .00001847, .00007882, -.00813131, 19140.30268499, .44441088, -.29257343],
  jupiter: [5.202887, .04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -.00011607, -.00013253, -.00183714, 3034.74612775, .21252668, .20469106],
  saturn: [9.53667594, .05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -.0012506, -.00050991, .00193609, 1222.49362201, -.41897216, -.28867794],
  uranus: [19.18916464, .04725744, .77263783, 313.23810451, 170.9542763, 74.01692503, -.00196176, -.00004397, -.00242939, 428.48202785, .40805281, .04240589],
  neptune: [30.06992276, .00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, .00026291, .00005105, .00035372, 218.45945325, -.32241464, -.00508664],
  pluto: [39.48211675, .2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684, -.00031596, .0000517, .00004818, 145.20780515, -.04062942, -.01183482]
};
function orbit(name, T) {
  const row = ORBITS[name], [a, e, i, L, w, n] = row.slice(0, 6).map((value, index) => value + row[index + 6] * T), M = (L - w) * RAD;
  let E = M; for (let pass = 0; pass < 8; pass += 1) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), p = w - n;
  return [(cos(p) * cos(n) - sin(p) * sin(n) * cos(i)) * x + (-sin(p) * cos(n) - cos(p) * sin(n) * cos(i)) * y, (cos(p) * sin(n) + sin(p) * cos(n) * cos(i)) * x + (-sin(p) * sin(n) + cos(p) * cos(n) * cos(i)) * y];
}
const around = degrees => (degrees % 360 + 360) % 360;
/* Degrees around the zodiac as seen from Earth, from the start of Aries. */
export function zodiac(name, ms) {
  if (name === "sun") return around(sunPlace(ms).lon);
  if (name === "moon") return around(moonPlace(ms).lon);
  const T = days(ms) / 36525, planet = orbit(name, T), earth = orbit("earth", T);
  return around(Math.atan2(planet[1] - earth[1], planet[0] - earth[0]) / RAD + 1.396971 * T);
}
export const backward = (name, ms) => name !== "sun" && name !== "moon" && (zodiac(name, ms + DAY / 2) - zodiac(name, ms - DAY / 2) + 540) % 360 - 180 < 0;
