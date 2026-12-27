import { activeMinutesSeries, activeZoneMinutesSeries, addDays, cardioSeries, chunkedPhysicalRollup, dailySeries, heartRollupSeries, heartWindowSeries, listAll, normalizeSleep, normalizeWorkouts, rollup, seriesFromRollup, sleepInsightSeries, temperatureSeries } from "./health.js";

// Nothing in Google Health predates Google Fit.
const FLOOR = new Date(2014, 0, 1);
const ALL_TIME = "2014-01-01";
const DAY_MS = 86400000;
const LIST_LIMIT = 10000;
const CONCURRENCY = 6;

const scaled = (parse, factor) => response => parse(response).map(item => ({ ...item, value: item.value / factor }));
const summed = (type, keys) => response => seriesFromRollup(response, type, keys);
const daily = (type, keys) => ({
  list: type,
  field: `${type.replaceAll("-", "_")}.date`,
  parse: points => dailySeries(points, type, keys)
});

// One entry per day with a workout: its total minutes, and what was done.
export function workoutDays(points) {
  const days = new Map();
  for (const { date, minutes, title } of normalizeWorkouts(points)) {
    const day = days.get(date) || { date, value: 0, titles: [] };
    day.value += minutes;
    if (!day.titles.includes(title)) day.titles.push(title);
    days.set(date, day);
  }
  return [...days.values()].map(({ titles, ...day }) => ({ ...day, note: titles.join(", ") })).sort(byDate);
}

// `span` is the longest range Google accepts in one daily rollup for that type.
const METRICS = {
  steps: { rollup: "steps", span: 90, parse: summed("steps", ["countSum"]) },
  distance: { rollup: "distance", span: 90, parse: scaled(summed("distance", ["distanceMillimetersSum", "millimetersSum", "millimeters"]), 1609344) },
  activeEnergy: { rollup: "active-energy-burned", span: 90, parse: summed("activeEnergyBurned", ["kcalSum"]) },
  zoneMinutes: { rollup: "active-zone-minutes", span: 90, parse: activeZoneMinutesSeries },
  floors: { rollup: "floors", span: 90, parse: summed("floors", ["countSum"]) },
  altitude: { rollup: "altitude", span: 90, parse: scaled(summed("altitude", ["gainMillimetersSum"]), 304800) },
  weight: { rollup: "weight", span: 90, parse: scaled(summed("weight", ["weightGramsAvg"]), 453.59237) },
  bodyFat: { rollup: "body-fat", span: 90, parse: summed("bodyFat", ["bodyFatPercentageAvg"]) },
  bloodGlucose: { rollup: "blood-glucose", span: 90, parse: summed("bloodGlucose", ["bloodGlucoseMilligramsPerDeciliterAvg"]) },
  coreTemperature: { rollup: "core-body-temperature", span: 90, parse: summed("coreBodyTemperature", ["temperatureCelsiusAvg"]) },
  heart: { rollup: "heart-rate", span: 14, parse: heartRollupSeries },
  activeMinutes: { rollup: "active-minutes", span: 14, parse: activeMinutesSeries },
  totalCalories: { rollup: "total-calories", span: 14, parse: summed("totalCalories", ["kcalSum"]), measuredOnly: true },
  restingHeart: daily("daily-resting-heart-rate", ["beatsPerMinute"]),
  hrv: daily("daily-heart-rate-variability", ["averageHeartRateVariabilityMilliseconds", "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds"]),
  spo2: daily("daily-oxygen-saturation", ["averagePercentage"]),
  respiratory: daily("daily-respiratory-rate", ["breathsPerMinute"]),
  cardio: { ...daily("daily-vo2-max"), parse: cardioSeries },
  temperature: { ...daily("daily-sleep-temperature-derivations"), parse: temperatureSeries },
  workouts: { list: "exercise", field: "exercise.interval.civil_start_time", parse: workoutDays },
  sleepDuration: { sleep: true },
  sleepEfficiency: { sleep: true },
  deepSleep: { sleep: true },
  remSleep: { sleep: true }
};

// Cheap, long-reaching series that show when a device was actually in use.
const EVIDENCE = ["steps", "restingHeart", "sleepDuration"];
const MOMENT_DAILY = ["steps", "distance", "activeEnergy", "zoneMinutes", "restingHeart", "hrv", "spo2", "respiratory", "temperature"];

export const isTimelineMetric = metric => Object.hasOwn(METRICS, metric);

const localDate = date => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const shiftKey = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

function tomorrow() {
  // One spare day covers viewers whose date is ahead of the server's.
  const date = addDays(new Date(), 2);
  date.setHours(0, 0, 0, 0);
  return date;
}

async function inBatches(tasks) {
  const results = [];
  for (let index = 0; index < tasks.length; index += CONCURRENCY) {
    results.push(...await Promise.all(tasks.slice(index, index + CONCURRENCY).map(task => task())));
  }
  return results;
}

function blocks(start, end, span) {
  const ranges = [];
  for (let cursor = end; cursor > start;) {
    const from = new Date(Math.max(addDays(cursor, -span).getTime(), start.getTime()));
    ranges.push([from, cursor]);
    cursor = from;
  }
  return ranges;
}

const byDate = (left, right) => left.date.localeCompare(right.date);

// Walk backwards a year at a time and stop after two consecutive years without data.
async function walkBack(token, spec) {
  const items = [];
  let end = tomorrow();
  for (let emptyYears = 0; emptyYears < 2 && end > FLOOR;) {
    const start = new Date(Math.max(addDays(end, -360).getTime(), FLOOR.getTime()));
    const found = (await inBatches(blocks(start, end, spec.span).map(([from, to]) => () => rollup(token, spec.rollup, from, to)))).flatMap(spec.parse);
    items.push(...found);
    emptyYears = found.some(item => item.value) ? 0 : emptyYears + 1;
    end = start;
  }
  return items.sort(byDate);
}

// `load` returns another metric's timeline, so callers can serve it from cache.
export async function fetchTimeline(token, metric, load = other => fetchTimeline(token, other)) {
  const spec = METRICS[metric];
  let items;
  if (spec.sleep) {
    const points = await listAll(token, "sleep", `sleep.interval.civil_end_time >= "${ALL_TIME}"`, LIST_LIMIT);
    items = sleepInsightSeries(normalizeSleep(points))[metric];
  } else if (spec.list) {
    items = spec.parse(await listAll(token, spec.list, `${spec.field} >= "${ALL_TIME}"`, LIST_LIMIT));
  } else if (spec.span === 90) {
    items = await walkBack(token, spec);
  } else {
    // 14-day blocks are too many to walk blindly, so begin where other signals begin.
    const evidence = (await Promise.all(EVIDENCE.map(async other => (await load(other)).items))).flat().filter(item => item.value);
    const first = evidence.map(item => item.date).sort()[0];
    items = first
      ? (await inBatches(blocks(localDate(first), tomorrow(), spec.span).map(([from, to]) => () => rollup(token, spec.rollup, from, to)))).flatMap(spec.parse).sort(byDate)
      : [];
    if (spec.measuredOnly) {
      const measured = new Set(evidence.map(item => item.date));
      items = items.filter(item => measured.has(item.date));
    }
  }
  return {
    mode: "live",
    metric,
    generatedAt: new Date().toISOString(),
    items: items.filter(item => Number.isFinite(item.value)).map(({ date, value, min, max, note }) => ({ date, value, ...(note ? { note } : {}), ...(Number.isFinite(min) && Number.isFinite(max) ? { min, max } : {}) }))
  };
}

// The browser sends its own midnight-to-midnight bounds, because only it knows the
// viewer's time zone. Days are 23 or 25 hours long when clocks change.
export function parseMoment(params, now = Date.now()) {
  const date = params.get("date") || "";
  const start = Number(params.get("start")), end = Number(params.get("end"));
  const utcMidnight = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (!Number.isFinite(utcMidnight) || shiftKey(date, 0) !== date || date < ALL_TIME) return null;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start % 900000 || end % 900000) return null;
  const hours = (end - start) / 3600000;
  if (hours < 23 || hours > 25 || Math.abs(start - utcMidnight) > 14 * 3600000 || start > now) return null;
  return { date, start, end };
}

export async function fetchMoment(token, { date, start, end }) {
  const from = new Date(start), to = new Date(end);
  const next = shiftKey(date, 1);
  const names = ["heart", "stepsHourly", "sleep", "exercise", ...MOMENT_DAILY];
  const settled = await Promise.allSettled([
    chunkedPhysicalRollup(token, "heart-rate", from, to, "300s").then(heartWindowSeries),
    rollup(token, "steps", from, to, false, undefined, "3600s").then(response => (response.rollupDataPoints || [])
      .map(point => ({ time: point.startTime, value: Number(point.steps?.countSum) }))
      .filter(item => item.time && Number.isFinite(item.value))
      .sort((left, right) => left.time.localeCompare(right.time))),
    // Reaches past midnight so a night that starts this evening is shaded too.
    listAll(token, "sleep", `sleep.interval.end_time >= "${from.toISOString()}" AND sleep.interval.end_time < "${new Date(end + 12 * 3600000).toISOString()}"`),
    listAll(token, "exercise", `exercise.interval.civil_start_time >= "${date}" AND exercise.interval.civil_start_time < "${next}"`),
    ...MOMENT_DAILY.map(async metric => {
      const spec = METRICS[metric];
      const items = spec.list
        ? spec.parse(await listAll(token, spec.list, `${spec.field} >= "${date}" AND ${spec.field} < "${next}"`))
        : spec.parse(await rollup(token, spec.rollup, localDate(date), localDate(next)));
      return items.find(item => item.date === date)?.value ?? null;
    })
  ]);
  const value = (index, fallback) => settled[index].status === "fulfilled" ? settled[index].value : fallback;
  const sleepPoints = value(2, []);
  const session = payload => ({ start: payload?.interval?.startTime, end: payload?.interval?.endTime });
  const night = normalizeSleep(sleepPoints).find(item => item.date === date);
  return {
    mode: "live",
    date,
    generatedAt: new Date().toISOString(),
    series: {
      heart: value(0, []),
      steps: value(1, []),
      sleep: sleepPoints.map(point => session(point.sleep)).filter(item => item.start && item.end),
      exercise: value(3, []).map(({ exercise }) => ({ ...session(exercise), title: exercise?.displayName || exercise?.exerciseType || "Exercise" })).filter(item => item.start)
    },
    daily: {
      ...Object.fromEntries(MOMENT_DAILY.map((metric, index) => [metric, value(index + 4, null)])),
      sleepDuration: night ? night.minutes / 60 : null
    },
    unavailable: settled.flatMap((result, index) => result.status === "fulfilled" ? [] : [{
      metric: names[index],
      status: result.reason?.status || null,
      reason: result.reason?.details?.error?.status || null,
      message: result.reason?.message || "Request failed"
    }])
  };
}

// The ranges behind the landscape: half-hour heart rate in fixed 14-day blocks, three Google requests each.
export const RIDGE_DAYS = 14;
const RIDGE_STEP = 1800000;

export function parseRidgeBlock(params, now = Date.now()) {
  const block = params.get("block") || "";
  if (!/^\d{1,5}$/.test(block)) return null;
  const start = Number(block) * RIDGE_DAYS * DAY_MS;
  return start >= Date.parse(ALL_TIME) && start <= now ? Number(block) : null;
}

function ridgeBlock(mode, block, points) {
  const start = block * RIDGE_DAYS * DAY_MS, values = Array(RIDGE_DAYS * DAY_MS / RIDGE_STEP).fill(null);
  for (const { time, value } of points) {
    const index = Math.round((Date.parse(time) - start) / RIDGE_STEP);
    if (index >= 0 && index < values.length && Number.isFinite(value)) values[index] = Math.round(value);
  }
  return { mode, start, step: RIDGE_STEP, values };
}

export async function fetchRidges(token, block) {
  const start = block * RIDGE_DAYS * DAY_MS, end = Math.min(start + RIDGE_DAYS * DAY_MS, Math.ceil(Date.now() / RIDGE_STEP) * RIDGE_STEP);
  return ridgeBlock("live", block, heartWindowSeries(await chunkedPhysicalRollup(token, "heart-rate", new Date(start), new Date(end), `${RIDGE_STEP / 1000}s`, 5)));
}

export function demoRidges(block) {
  const start = block * RIDGE_DAYS * DAY_MS, points = [];
  for (let time = start; time < Math.min(start + RIDGE_DAYS * DAY_MS, Date.now()); time += RIDGE_STEP) {
    const hour = time % DAY_MS / 3600000, day = Math.floor(time / DAY_MS);
    points.push({ time: new Date(time).toISOString(), value: 64 + Math.sin((hour - 6) / 24 * Math.PI * 2) * 11 + Math.sin(hour * 1.3 + day * 2.1) * 7 + (Math.floor(hour) === 11 + day * 5 % 9 ? 34 : 0) });
  }
  return ridgeBlock("demo", block, points);
}

const DEMO = {
  steps: [8200, 3100], workouts: [38, 22], distance: [3.5, 1.3], activeEnergy: [530, 170], zoneMinutes: [32, 14], floors: [9, 5], altitude: [18, 9],
  weight: [171, 2.2], bodyFat: [18.4, .8], heart: [72, 5], activeMinutes: [54, 18], totalCalories: [2300, 240], restingHeart: [61, 4],
  hrv: [44, 9], spo2: [96.8, .7], respiratory: [14.7, .8], cardio: [43.5, 1.8], temperature: [0, .35],
  sleepDuration: [7.1, .7], sleepEfficiency: [89, 3], deepSleep: [70, 14], remSleep: [90, 18]
};

function demoValue(metric, date) {
  if (!DEMO[metric]) return null;
  const [base, spread] = DEMO[metric];
  const day = Date.parse(`${date}T00:00:00Z`) / DAY_MS;
  return base + spread * (Math.sin(day / 58) * .6 + Math.sin(day / 4.1) * .5 + ((day * 37) % 9 - 4) * .08);
}

export function demoTimeline(metric, days = 900) {
  const today = new Date().toISOString().slice(0, 10);
  const items = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    if (offset > 400 && offset < 425) continue;
    if (["weight", "bodyFat"].includes(metric) && offset % 6 || metric === "workouts" && offset % 3 === 1) continue;
    const date = shiftKey(today, -offset);
    const value = demoValue(metric, date);
    if (value !== null) items.push({ date, value, ...(metric === "heart" ? { min: value - 17, max: value + 52 } : {}) });
  }
  return { mode: "demo", metric, generatedAt: new Date().toISOString(), items };
}

export function demoMoment({ date, start, end }) {
  const limit = Math.min(end, Date.now());
  const heart = [], steps = [];
  for (let time = start; time < limit; time += 300000) {
    const hour = (time - start) / 3600000;
    const value = Math.round((hour < 7 ? 56 : 74) + Math.sin(hour * 2.3) * 5 + (hour > 17 && hour < 18 ? 55 : 0));
    heart.push({ time: new Date(time).toISOString(), value, min: value - 4, max: value + 7 });
  }
  for (let time = start; time < limit; time += 3600000) {
    const hour = Math.round((time - start) / 3600000);
    steps.push({ time: new Date(time).toISOString(), value: hour < 7 ? 0 : hour === 17 ? 3900 : 180 + (hour * 173) % 520 });
  }
  return {
    mode: "demo",
    date,
    generatedAt: new Date().toISOString(),
    series: {
      heart,
      steps,
      sleep: [{ start: new Date(start - 1800000).toISOString(), end: new Date(start + 7 * 3600000).toISOString() }],
      exercise: [{ start: new Date(start + 17 * 3600000).toISOString(), end: new Date(start + 18 * 3600000).toISOString(), title: "Outdoor run" }]
    },
    daily: Object.fromEntries([...MOMENT_DAILY, "sleepDuration"].map(metric => [metric, demoValue(metric, date)])),
    unavailable: []
  };
}
