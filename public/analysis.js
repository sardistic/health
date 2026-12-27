// Pure calculations shared by the page and its tests. Dates are "YYYY-MM-DD".
const DAY = 86400000;
export const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const between = (items, from, to) => (items || []).filter(item => item.date >= from && item.date < to && Number.isFinite(item.value));
export const valueOn = (items, date) => (items || []).find(item => item.date === date && Number.isFinite(item.value))?.value ?? null;

const KINDS = { heart: ["restingHeart", "hrv", "cardio", "spo2", "respiratory", "heart"], sleep: ["sleepDuration", "sleepEfficiency", "deepSleep", "remSleep", "temperature"], body: ["weight", "bodyFat", "bloodGlucose", "coreTemperature"] };
// Decides a metric's colour, so a chart matches its part of the landscape.
export const metricKind = key => Object.keys(KINDS).find(kind => KINDS[kind].includes(key)) || "activity";

// These grow through the day, so an unfinished day cannot be "below usual".
export const CUMULATIVE = new Set(["steps", "distance", "activeEnergy", "totalCalories", "activeMinutes", "zoneMinutes", "floors", "altitude"]);

// One or two entries more than a year before everything else would stretch a graph over empty years.
export function withoutStrays(items) {
  for (const count of [2, 1]) if (items.length > count + 5 && Date.parse(items[count].date) - Date.parse(items[count - 1].date) > 365 * DAY) return items.slice(count);
  return items;
}

export function quantile(sorted, share) {
  const position = (sorted.length - 1) * share, below = Math.floor(position);
  return sorted[below] + ((sorted[below + 1] ?? sorted[below]) - sorted[below]) * (position - below);
}

// The middle 80% of the 30 days before `date`; null until there is a week of data.
export function usualRange(items, date, days = 30) {
  const values = between(items, shiftDate(date, -days), date).map(item => item.value).sort((left, right) => left - right);
  if (values.length < 7) return null;
  return { low: quantile(values, .1), high: quantile(values, .9), median: quantile(values, .5), days: values.length };
}

export function standing(key, value, usual, unfinished = false) {
  if (!usual || !Number.isFinite(value)) return null;
  if (value > usual.high) return "above";
  if (value < usual.low) return unfinished && CUMULATIVE.has(key) ? "pending" : "below";
  return unfinished && CUMULATIVE.has(key) ? "pending" : "usual";
}

const FACTORS = [
  { key: "sleepDuration", weight: 9, better: 1 },
  { key: "hrv", weight: 9, better: 1 },
  { key: "restingHeart", weight: 9, better: -1 },
  { key: "respiratory", weight: 5, better: 0 }
];

// 70 means "in line with the last 30 days". Each signal moves the score by how unusual it is
// for this person; breathing rate only counts against it when it strays either way.
export function readiness(series, today) {
  const date = [today, shiftDate(today, -1)].find(day => FACTORS.filter(({ key }) => valueOn(series[key], day) !== null).length >= 2);
  if (!date) return null;
  const factors = FACTORS.flatMap(({ key, weight, better }) => {
    const value = valueOn(series[key], date), usual = usualRange(series[key], date);
    if (value === null || !usual) return [];
    const spread = (usual.high - usual.low) / 2.56;
    const distance = spread ? clamp((value - usual.median) / spread, -2.5, 2.5) : 0;
    const effect = better ? distance * better * weight : -Math.max(0, Math.abs(distance) - 1) * weight;
    return [{ key, value, usual, standing: standing(key, value, usual), effect: Math.round(effect) }];
  });
  if (factors.length < 2) return null;
  const score = clamp(70 + factors.reduce((sum, factor) => sum + factor.effect, 0), 1, 99);
  const label = score >= 80 ? "Better than normal" : score >= 60 ? "About normal" : score >= 45 ? "Below normal" : "Well below normal";
  return { date, score, label, factors };
}

// How good a night was, 0 to 100: half for length (4 hours or less earns nothing, 8 earns it all),
// a quarter for the share of time in bed spent asleep, a quarter for the share in deep and REM sleep.
// Parts that were not recorded are left out; without a length there is no score.
export function nightQuality({ hours, efficiency, deep, rem }) {
  if (!Number.isFinite(hours) || hours <= 0) return null;
  const staged = Number.isFinite(deep) && Number.isFinite(rem), restful = staged ? (deep + rem) / 60 / hours : 0, minutes = Math.round(hours * 60);
  const parts = [[50, (hours - 4) / 4, `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m asleep`]];
  if (Number.isFinite(efficiency)) parts.push([25, (efficiency - 75) / 23, `${Math.round(efficiency)}% of time in bed asleep`]);
  if (staged) parts.push([25, (restful - .25) / .2, `${Math.round(restful * 100)}% of it deep or REM sleep`]);
  const most = parts.reduce((sum, part) => sum + part[0], 0), got = parts.reduce((sum, [weight, share]) => sum + weight * clamp(share, 0, 1), 0);
  return { score: Math.round(got / most * 100), parts: parts.map(part => part[2]).join(", ") };
}

export function weekRecap(series, workouts, today) {
  const week = shiftDate(today, -7), prior = shiftDate(today, -14);
  const rows = ["steps", "sleepDuration", "activeMinutes", "restingHeart", "hrv"].flatMap(key => {
    const now = between(series[key], week, today), before = between(series[key], prior, week);
    if (now.length < 4 || before.length < 4) return [];
    return [{ key, now: mean(now.map(item => item.value)), before: mean(before.map(item => item.value)) }];
  });
  const count = (from, to) => (workouts || []).filter(item => item.date >= from && item.date < to).length;
  return { from: week, to: shiftDate(today, -1), rows, workouts: { now: count(week, today), before: count(prior, week) } };
}

export function bests(series, workouts) {
  const pick = (key, lowest = false) => {
    const items = (series[key] || []).filter(item => Number.isFinite(item.value));
    if (items.length < 7) return [];
    const best = items.reduce((top, item) => (lowest ? item.value < top.value : item.value > top.value) ? item : top);
    return [{ key, date: best.date, value: best.value }];
  };
  const longest = (workouts || []).reduce((top, item) => !top || item.minutes > top.minutes ? item : top, null);
  return [...pick("steps"), ...pick("sleepDuration"), ...pick("restingHeart", true), ...pick("hrv"), ...(longest?.minutes ? [{ key: "workout", date: longest.date, value: longest.minutes, title: longest.title }] : [])];
}

// Bedtime and wake time ignore afternoon and evening naps.
export function sleepTimes(nights) {
  const main = nights.map(night => night.sessions.filter(([start]) => start < 720)).filter(list => list.length);
  if (main.length < 5) return null;
  const middle = values => { const sorted = values.sort((left, right) => left - right); return { median: quantile(sorted, .5), early: quantile(sorted, .1), late: quantile(sorted, .9) }; };
  return { bed: middle(main.map(list => list[0][0])), wake: middle(main.map(list => Math.max(...list.map(([, end]) => end)))) };
}

export function matchedPairs(left, right, lag = 0) {
  const values = new Map((right || []).map(item => [item.date, item.value]));
  return (left || []).map(item => ({ date: item.date, x: item.value, y: values.get(shiftDate(item.date, lag)) })).filter(pair => Number.isFinite(pair.x) && Number.isFinite(pair.y));
}

// `say(key, value)` formats a value with its unit; `name(key)` names a metric mid-sentence.
export function dailySummary({ series, nights = [], workouts = [], today, say, name, finished = false }) {
  const sentences = [];
  const usualText = (key, usual) => `${say(key, usual.low, false)}–${say(key, usual.high)}`;
  const slept = valueOn(series.sleepDuration, today), usualSleep = usualRange(series.sleepDuration, today);
  if (slept === null) sentences.push(finished ? "No sleep was recorded that night." : "Sard's sleep last night hasn't synced yet.");
  else {
    const stretches = nights.find(night => night.date === today)?.sessions.length || 1;
    const split = stretches > 1 ? ` across ${stretches} stretches` : "";
    const state = standing("sleepDuration", slept, usualSleep);
    sentences.push(`Sard slept ${say("sleepDuration", slept)}${split}${!state ? "" : state === "usual" ? `, within the usual ${usualText("sleepDuration", usualSleep)}` : `, ${state === "below" ? "less" : "more"} than the usual ${usualText("sleepDuration", usualSleep)}`}.`);
  }
  const steps = valueOn(series.steps, today), usualSteps = usualRange(series.steps, today);
  const done = workouts.filter(item => item.date === today);
  if (steps !== null) {
    const exercise = done.length ? ` and ${done.length} ${done.length === 1 ? "workout" : "workouts"}` : "";
    sentences.push(`${finished ? "That day" : "So far today"}: ${say("steps", steps)}${exercise}${usualSteps ? `, against ${say("steps", usualSteps.median)} on a typical full day` : ""}.`);
  }
  const measured = ["restingHeart", "hrv", "respiratory", "spo2", "temperature"].map(key => {
    const value = valueOn(series[key], today), usual = usualRange(series[key], today);
    return { key, value, usual, state: standing(key, value, usual) };
  }).filter(item => item.state);
  const unusual = measured.filter(item => item.state !== "usual");
  if (unusual.length) sentences.push(`Out of the ordinary: ${unusual.map(item => `${name(item.key)} at ${say(item.key, item.value)}, ${item.state} the usual ${usualText(item.key, item.usual)}`).join("; ")}.`);
  else if (measured.length >= 3) sentences.push(`All other overnight readings ${finished ? "were" : "are"} in their usual range.`);
  return sentences;
}
