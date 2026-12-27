const API_ROOT = "https://health.googleapis.com/v4/users/me";
const WEARABLES = "users/me/dataSourceFamilies/google-wearables";
const GOOGLE_SOURCES = "users/me/dataSourceFamilies/google-sources";

export const HEALTH_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
  "https://www.googleapis.com/auth/googlehealth.settings.readonly"
];

export function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function civilTime(date) {
  return {
    date: { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() },
    time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 }
  };
}

export function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

async function apiRequest(accessToken, path, options = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body?.error?.message || `Google Health API returned ${response.status}`);
    error.status = response.status;
    error.details = body;
    throw error;
  }
  return body;
}

function rollupBody(start, end, daily = false, source = GOOGLE_SOURCES, windowSize = "3600s") {
  if (daily) {
    return {
      range: { start: civilTime(start), end: civilTime(end) },
      windowSizeDays: 1,
      dataSourceFamily: source
    };
  }
  return {
    range: { startTime: start.toISOString(), endTime: end.toISOString() },
    windowSize,
    dataSourceFamily: source
  };
}

export async function rollup(accessToken, dataType, start, end, daily = true, source = GOOGLE_SOURCES, windowSize = "3600s") {
  const method = daily ? "dailyRollUp" : "rollUp";
  return apiRequest(accessToken, `/dataTypes/${dataType}/dataPoints:${method}`, {
    method: "POST",
    body: JSON.stringify(rollupBody(start, end, daily, source, windowSize))
  });
}

async function chunkedDailyRollup(accessToken, dataType, start, end, chunkDays = 14) {
  const requests = [];
  for (let cursor = new Date(start); cursor < end;) {
    const chunkEnd = new Date(Math.min(addDays(cursor, chunkDays).getTime(), end.getTime()));
    requests.push(rollup(accessToken, dataType, cursor, chunkEnd));
    cursor = chunkEnd;
  }
  const responses = await Promise.all(requests);
  return { rollupDataPoints: responses.flatMap(response => response.rollupDataPoints || []) };
}

export async function chunkedPhysicalRollup(accessToken, dataType, start, end, windowSize, chunkDays = 14) {
  const requests = [];
  for (let cursor = new Date(start); cursor < end;) {
    const chunkEnd = new Date(Math.min(addDays(cursor, chunkDays).getTime(), end.getTime()));
    requests.push(rollup(accessToken, dataType, cursor, chunkEnd, false, WEARABLES, windowSize));
    cursor = chunkEnd;
  }
  const responses = await Promise.all(requests);
  return { rollupDataPoints: responses.flatMap(response => response.rollupDataPoints || []) };
}

export async function listAll(accessToken, dataType, filter, limit = 3000) {
  const points = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ page_size: "250" });
    if (filter) query.set("filter", filter);
    if (pageToken) query.set("page_token", pageToken);
    const result = await apiRequest(accessToken, `/dataTypes/${dataType}/dataPoints?${query}`);
    points.push(...(result.dataPoints || []));
    pageToken = result.nextPageToken || "";
  } while (pageToken && points.length < limit);
  return points;
}

async function reconcileAll(accessToken, dataType, filter, source = WEARABLES) {
  const points = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "1000", dataSourceFamily: source });
    if (filter) query.set("filter", filter);
    if (pageToken) query.set("pageToken", pageToken);
    const result = await apiRequest(accessToken, `/dataTypes/${dataType}/dataPoints:reconcile?${query}`);
    points.push(...(result.dataPoints || []));
    pageToken = result.nextPageToken || "";
  } while (pageToken && points.length < 3000);
  return points;
}

const numeric = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function civilDate(point) {
  const value = point.civilStartTime?.date || point.civilEndTime?.date;
  if (!value) return null;
  return `${value.year}-${String(value.month).padStart(2, "0")}-${String(value.day).padStart(2, "0")}`;
}

function findNumber(object, preferredKeys = []) {
  for (const key of preferredKeys) {
    const value = numeric(object?.[key]);
    if (value !== null) return value;
  }
  if (!object || typeof object !== "object") return null;
  for (const [key, value] of Object.entries(object)) {
    if (/time|offset|year|month|day|nanos/i.test(key)) continue;
    const number = numeric(value);
    if (number !== null) return number;
  }
  return null;
}

export function seriesFromRollup(response, dataType, keys) {
  return (response.rollupDataPoints || []).map(point => ({
    date: civilDate(point) || point.startTime?.slice(0, 10),
    value: findNumber(point[dataType] || point, keys)
  })).filter(item => item.date && item.value !== null).sort((a, b) => a.date.localeCompare(b.date));
}

export function heartRollupSeries(response) {
  return (response.rollupDataPoints || []).map(point => {
    const payload = point.heartRate || point;
    return {
      date: civilDate(point) || point.startTime?.slice(0, 10),
      value: findNumber(payload, ["beatsPerMinuteAvg"]),
      min: findNumber(payload, ["beatsPerMinuteMin"]),
      max: findNumber(payload, ["beatsPerMinuteMax"])
    };
  }).filter(item => item.date && item.value !== null).sort((a, b) => a.date.localeCompare(b.date));
}

export function heartWindowSeries(response) {
  return (response.rollupDataPoints || []).map(point => {
    const payload = point.heartRate || point;
    return {
      time: point.startTime,
      value: findNumber(payload, ["beatsPerMinuteAvg"]),
      min: findNumber(payload, ["beatsPerMinuteMin"]),
      max: findNumber(payload, ["beatsPerMinuteMax"])
    };
  }).filter(item => item.time && item.value !== null).sort((a, b) => a.time.localeCompare(b.time));
}

function sampleTime(record) {
  const value = record?.sampleTime || record?.interval;
  if (value?.physicalTime || value?.startTime || value?.endTime) return value.physicalTime || value.startTime || value.endTime;
  if (record?.date?.year) return `${record.date.year}-${String(record.date.month).padStart(2, "0")}-${String(record.date.day).padStart(2, "0")}T12:00:00Z`;
  return null;
}

function dataPayload(point, dataType) {
  const camel = dataType.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  return point?.[camel] || {};
}

function sampleSeries(points, dataType, keys) {
  return points.map(point => {
    const payload = dataPayload(point, dataType);
    return { time: sampleTime(payload), value: findNumber(payload, keys) };
  }).filter(item => item.time && item.value !== null).sort((a, b) => a.time.localeCompare(b.time));
}

export function dailySeries(points, dataType, keys, transform = value => value) {
  return points.map(point => {
    const payload = dataPayload(point, dataType);
    const value = findNumber(payload, keys);
    return { date: sampleTime(payload)?.slice(0, 10), value: value === null ? null : transform(value) };
  }).filter(item => item.date && item.value !== null).sort((a, b) => a.date.localeCompare(b.date));
}

export function activeMinutesSeries(response) {
  return (response.rollupDataPoints || []).map(point => {
    const levels = point.activeMinutes?.activeMinutesRollupByActivityLevel || [];
    const valueFor = level => levels
      .filter(item => item.activityLevel === level)
      .reduce((sum, item) => sum + (numeric(item.activeMinutesSum) || 0), 0);
    const light = valueFor("LIGHT"), moderate = valueFor("MODERATE"), vigorous = valueFor("VIGOROUS");
    return { date: civilDate(point) || point.startTime?.slice(0, 10), value: light + moderate + vigorous, light, moderate, vigorous };
  }).filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date));
}

export function activeZoneMinutesSeries(response) {
  return (response.rollupDataPoints || []).map(point => {
    const payload = point.activeZoneMinutes || {};
    const fatBurn = numeric(payload.sumInFatBurnHeartZone) || 0;
    const cardio = numeric(payload.sumInCardioHeartZone) || 0;
    const peak = numeric(payload.sumInPeakHeartZone) || 0;
    return { date: civilDate(point) || point.startTime?.slice(0, 10), value: fatBurn + cardio + peak, fatBurn, cardio, peak };
  }).filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date));
}

function shiftDate(date, days) {
  if (!date || !days) return date;
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const dateOf = item => item.date || item.time?.slice(0, 10);

export function correlation(left, right, lag = 0) {
  const rightByDate = new Map(right.map(item => [dateOf(item), item.value]));
  const pairs = left.map(item => [item.value, rightByDate.get(shiftDate(dateOf(item), lag))])
    .filter(pair => pair.every(Number.isFinite));
  if (pairs.length < 5) return null;
  const leftAverage = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const rightAverage = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  let numerator = 0, leftSquares = 0, rightSquares = 0;
  for (const [leftValue, rightValue] of pairs) {
    const leftDelta = leftValue - leftAverage, rightDelta = rightValue - rightAverage;
    numerator += leftDelta * rightDelta;
    leftSquares += leftDelta ** 2;
    rightSquares += rightDelta ** 2;
  }
  const denominator = Math.sqrt(leftSquares * rightSquares);
  return denominator ? { value: numerator / denominator, samples: pairs.length } : null;
}

const CORRELATION_PAIRS = [
  ["zoneMinutes", "restingHeart", "Zone minutes", "next-day resting heart rate", 1],
  ["zoneMinutes", "hrv", "Zone minutes", "next-day HRV", 1],
  ["activeEnergy", "hrv", "Active energy", "next-day HRV", 1],
  ["sleepDuration", "activeMinutes", "Sleep", "next-day active minutes", 1],
  ["sleepDuration", "steps", "Sleep", "next-day steps", 1],
  ["hrv", "zoneMinutes", "HRV", "next-day training load", 1],
  ["deepSleep", "restingHeart", "Deep sleep", "next-day resting heart rate", 1],
  ["temperature", "restingHeart", "Skin temperature deviation", "next-day resting heart rate", 1],
  ["sleepDuration", "hrv", "Sleep", "HRV"],
  ["sleepDuration", "restingHeart", "Sleep", "resting heart rate"],
  ["sleepEfficiency", "hrv", "Sleep efficiency", "HRV"],
  ["deepSleep", "restingHeart", "Deep sleep", "resting heart rate"],
  ["activeMinutes", "restingHeart", "Active minutes", "resting heart rate"],
  ["zoneMinutes", "hrv", "Zone minutes", "HRV"],
  ["activeEnergy", "sleepDuration", "Active energy", "sleep"],
  ["temperature", "restingHeart", "Skin temperature deviation", "resting heart rate"],
  ["spo2", "respiratory", "Blood oxygen", "respiratory rate"],
  ["weight", "restingHeart", "Weight", "resting heart rate"]
];

// Show only what stands out: the stronger of a pair's same-day and next-day versions,
// and nothing a series this short would often produce by chance.
export function buildConnections(series) {
  const seen = new Set();
  return CORRELATION_PAIRS.map(([leftKey, rightKey, leftLabel, rightLabel, lag = 0]) => {
    const result = correlation(series[leftKey] || [], series[rightKey] || [], lag);
    if (!result) return null;
    const tentative = result.samples < 8;
    const strength = tentative ? "Tentative" : Math.abs(result.value) >= .7 ? "Strong" : Math.abs(result.value) >= .45 ? "Moderate" : "Subtle";
    const movement = result.value >= 0 ? "moved together" : "moved in opposite directions";
    const unit = lag ? "matched day pairs" : "matched days";
    const caveat = tentative ? " That is too little history to read much into yet." : "";
    return { leftKey, rightKey, leftLabel, rightLabel, lag, tentative, score: result.value, samples: result.samples, strength, summary: `${leftLabel} and ${rightLabel} ${movement} across ${result.samples} ${unit}.${caveat}` };
  }).filter(Boolean).sort((left, right) => Math.abs(right.score) - Math.abs(left.score)).filter(item => {
    const key = [item.leftKey, item.rightKey].sort().join();
    if (seen.has(key) || (!item.tentative && Math.abs(item.score) < 2 / Math.sqrt(item.samples))) return false;
    return seen.add(key);
  }).slice(0, 3);
}

export function heartSamples(points) {
  return points.map(point => {
    const payload = point.heartRate || {};
    return {
      time: sampleTime(payload),
      value: findNumber(payload, ["beatsPerMinute"]),
      motion: payload.metadata?.motionContext || null,
      sensor: payload.metadata?.sensorLocation || null
    };
  }).filter(item => item.time && item.value !== null).sort((a, b) => a.time.localeCompare(b.time));
}

function durationMinutes(sleep) {
  const payload = sleep.sleep || {};
  const direct = findNumber(payload.summary || payload, ["minutesAsleep", "minutesInSleepPeriod", "durationMinutes", "totalSleepMinutes"]);
  if (direct !== null) return direct;
  const start = Date.parse(payload.interval?.startTime);
  const end = Date.parse(payload.interval?.endTime);
  return Number.isFinite(start) && Number.isFinite(end) ? Math.round((end - start) / 60000) : null;
}

function sleepDate(sleep) {
  const payload = sleep.sleep || {};
  return payload.interval?.civilEndTime?.date
    ? `${payload.interval.civilEndTime.date.year}-${String(payload.interval.civilEndTime.date.month).padStart(2, "0")}-${String(payload.interval.civilEndTime.date.day).padStart(2, "0")}`
    : payload.interval?.endTime?.slice(0, 10);
}

// Minutes from midnight on `date`, in the time zone the tracker was in. An evening
// bedtime is negative because the night belongs to the morning it ends on.
function clockMinutes(time, offset, date) {
  const instant = Date.parse(time);
  if (!Number.isFinite(instant)) return null;
  return Math.round((instant + (Number.parseFloat(offset) || 0) * 1000 - Date.parse(`${date}T00:00:00Z`)) / 60000);
}

// Google records a broken night, or a night plus naps, as separate sessions that
// share a date. Everything downstream needs one total per date.
export function mergeSleep(nights) {
  const dates = new Map();
  for (const night of nights) {
    const current = dates.get(night.date);
    if (!current) { dates.set(night.date, { ...night }); continue; }
    for (const key of ["minutes", "deep", "rem", "light", "awake"]) {
      if (Number.isFinite(night[key])) current[key] = (current[key] || 0) + night[key];
    }
    if (Number.isFinite(current.awake)) current.efficiency = Math.round(current.minutes / (current.minutes + current.awake) * 100);
    if (night.sessions) current.sessions = [...(current.sessions || []), ...night.sessions].sort((left, right) => left[0] - right[0]);
  }
  return [...dates.values()].sort((left, right) => left.date.localeCompare(right.date));
}

export function normalizeSleep(points) {
  return mergeSleep(points.map(point => {
    const payload = point.sleep || {};
    const summaries = payload.summary?.stagesSummary || [];
    const stageMinutes = type => numeric(summaries.find(stage => stage.type === type)?.minutes);
    const minutes = durationMinutes(point);
    const awake = stageMinutes("AWAKE") ?? findNumber(payload.summary, ["minutesAwake"]);
    const date = sleepDate(point), interval = payload.interval || {};
    const session = [clockMinutes(interval.startTime, interval.startUtcOffset, date), clockMinutes(interval.endTime, interval.endUtcOffset, date)];
    return {
      date,
      minutes,
      efficiency: minutes && awake !== null ? Math.round(minutes / (minutes + awake) * 100) : null,
      deep: stageMinutes("DEEP"),
      rem: stageMinutes("REM"),
      light: stageMinutes("LIGHT"),
      awake,
      sessions: session.every(Number.isFinite) ? [session] : []
    };
  }).filter(item => item.date && item.minutes !== null));
}

export function normalizeWorkouts(points) {
  return points.map(point => {
    const payload = point.exercise || {}, interval = payload.interval || {}, metrics = payload.metricsSummary || {};
    const start = Date.parse(interval.startTime);
    if (!Number.isFinite(start)) return null;
    const active = Number.parseFloat(payload.activeDuration);
    const millimeters = numeric(metrics.distanceMillimeters);
    return {
      date: new Date(start + (Number.parseFloat(interval.startUtcOffset) || 0) * 1000).toISOString().slice(0, 10),
      start: interval.startTime,
      title: payload.displayName || (payload.exerciseType || "Workout").toLowerCase().replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase()),
      minutes: Math.round((Number.isFinite(active) ? active : (Date.parse(interval.endTime) - start) / 1000) / 60) || 0,
      calories: numeric(metrics.caloriesKcal),
      miles: millimeters ? millimeters / 1609344 : null,
      heart: numeric(metrics.averageHeartRateBeatsPerMinute)
    };
  }).filter(Boolean).sort((left, right) => left.start.localeCompare(right.start));
}

function safe(result, fallback) {
  return result.status === "fulfilled" ? result.value : fallback;
}

export function normalizeHistoryDays(value) {
  const days = Number(value);
  return [7, 30, 90].includes(days) ? days : 30;
}

const HEART_RANGE_CONFIG = {
  "1h": { hours: 1, windowSize: "60s", points: 60 },
  "6h": { hours: 6, windowSize: "300s", points: 72 },
  "24h": { hours: 24, windowSize: "900s", points: 96 },
  "73h": { hours: 73, windowSize: "1800s", points: 146 },
  "7d": { hours: 7 * 24, windowSize: "3600s", points: 168 },
  "30d": { hours: 30 * 24, windowSize: "10800s", points: 240 }
};

export function normalizeHeartRange(value) {
  const range = String(value || "").toLowerCase();
  if (range in HEART_RANGE_CONFIG) return range;
  const legacyRange = `${Number(value)}h`;
  return legacyRange in HEART_RANGE_CONFIG ? legacyRange : "1h";
}

export async function fetchHistory(accessToken, requestedDays = 30) {
  const days = normalizeHistoryDays(requestedDays);
  const end = addDays(new Date(), 1);
  end.setHours(0, 0, 0, 0);
  const start = addDays(end, -days);
  const startIso = start.toISOString();
  const results = await Promise.allSettled([
    rollup(accessToken, "steps", start, end),
    rollup(accessToken, "distance", start, end),
    rollup(accessToken, "active-energy-burned", start, end),
    chunkedDailyRollup(accessToken, "heart-rate", start, end),
    listAll(accessToken, "sleep", `sleep.interval.end_time >= \"${startIso}\"`),
    listAll(accessToken, "daily-heart-rate-variability", `daily_heart_rate_variability.date >= \"${dateKey(start)}\"`),
    listAll(accessToken, "daily-oxygen-saturation", `daily_oxygen_saturation.date >= \"${dateKey(start)}\"`),
    listAll(accessToken, "daily-respiratory-rate", `daily_respiratory_rate.date >= \"${dateKey(start)}\"`)
  ]);
  const metricNames = ["steps", "distance", "active-energy", "heart-rate", "sleep", "hrv", "spo2", "respiratory-rate"];
  return {
    mode: "live",
    days,
    generatedAt: new Date().toISOString(),
    series: {
      steps: seriesFromRollup(safe(results[0], {}), "steps", ["countSum"]),
      distance: seriesFromRollup(safe(results[1], {}), "distance", ["distanceMillimetersSum", "millimetersSum", "millimeters"])
        .map(item => ({ ...item, value: item.value / 1609344 })),
      calories: seriesFromRollup(safe(results[2], {}), "activeEnergyBurned", ["kcalSum"]),
      heart: heartRollupSeries(safe(results[3], {})),
      sleep: normalizeSleep(safe(results[4], [])),
      hrv: sampleSeries(safe(results[5], []), "daily-heart-rate-variability", ["averageHeartRateVariabilityMilliseconds", "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds"]),
      spo2: sampleSeries(safe(results[6], []), "daily-oxygen-saturation", ["averagePercentage", "percentage", "average"]),
      respiratory: sampleSeries(safe(results[7], []), "daily-respiratory-rate", ["breathsPerMinute", "average"])
    },
    unavailable: results.flatMap((result, index) => result.status === "fulfilled" ? [] : [{
      metric: metricNames[index],
      status: result.reason?.status || null,
      reason: result.reason?.details?.error?.status || null,
      message: result.reason?.message || "Request failed"
    }])
  };
}

export async function fetchDashboard(accessToken, days = 14) {
  const now = new Date();
  const end = addDays(new Date(), 1);
  end.setHours(0, 0, 0, 0);
  const start = addDays(end, -days);
  const recentHeartStart = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const startIso = start.toISOString();
  const sleepFilter = `sleep.interval.end_time >= \"${startIso}\"`;

  const results = await Promise.allSettled([
    apiRequest(accessToken, "/identity"),
    apiRequest(accessToken, "/pairedDevices"),
    rollup(accessToken, "steps", start, end),
    rollup(accessToken, "distance", start, end),
    rollup(accessToken, "active-energy-burned", start, end),
    reconcileAll(accessToken, "heart-rate", `heart_rate.sample_time.physical_time >= "${recentHeartStart.toISOString()}"`),
    listAll(accessToken, "sleep", sleepFilter),
    listAll(accessToken, "daily-heart-rate-variability", `daily_heart_rate_variability.date >= \"${dateKey(start)}\"`),
    listAll(accessToken, "daily-oxygen-saturation", `daily_oxygen_saturation.date >= \"${dateKey(start)}\"`),
    listAll(accessToken, "daily-respiratory-rate", `daily_respiratory_rate.date >= \"${dateKey(start)}\"`),
    listAll(accessToken, "exercise", `exercise.interval.civil_start_time >= \"${dateKey(start)}\"`)
  ]);
  const metricNames = ["identity", "paired-devices", "steps", "distance", "active-energy", "heart-rate", "sleep", "hrv", "spo2", "respiratory-rate", "exercise"];

  const steps = seriesFromRollup(safe(results[2], {}), "steps", ["countSum"]);
  const distance = seriesFromRollup(safe(results[3], {}), "distance", ["distanceMillimetersSum", "millimetersSum", "millimeters"])
    .map(item => ({ ...item, value: item.value / 1609344 }));
  const calories = seriesFromRollup(safe(results[4], {}), "activeEnergyBurned", ["kcalSum"]);
  const heart = heartSamples(safe(results[5], []));

  return {
    mode: "live",
    generatedAt: new Date().toISOString(),
    identity: safe(results[0], null),
    devices: safe(results[1], {}).pairedDevices || [],
    series: {
      steps,
      distance,
      calories,
      heart,
      sleep: normalizeSleep(safe(results[6], [])),
      hrv: sampleSeries(safe(results[7], []), "daily-heart-rate-variability", ["averageHeartRateVariabilityMilliseconds", "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds"]),
      spo2: sampleSeries(safe(results[8], []), "daily-oxygen-saturation", ["averagePercentage", "percentage", "average"]),
      respiratory: sampleSeries(safe(results[9], []), "daily-respiratory-rate", ["breathsPerMinute", "average"]),
      exercise: safe(results[10], []).map(point => dataPayload(point, "exercise"))
    },
    unavailable: results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [];
      return [{
        metric: metricNames[index],
        status: result.reason?.status || null,
        reason: result.reason?.details?.error?.status || null,
        message: result.reason?.message || "Request failed"
      }];
    })
  };
}

export function sleepInsightSeries(sleep) {
  return {
    sleepDuration: sleep.map(item => ({ date: item.date, value: item.minutes / 60 })),
    sleepEfficiency: sleep.filter(item => Number.isFinite(item.efficiency)).map(item => ({ date: item.date, value: item.efficiency })),
    deepSleep: sleep.filter(item => Number.isFinite(item.deep)).map(item => ({ date: item.date, value: item.deep })),
    remSleep: sleep.filter(item => Number.isFinite(item.rem)).map(item => ({ date: item.date, value: item.rem }))
  };
}

export function temperatureSeries(points) {
  return points.map(point => {
    const payload = dataPayload(point, "daily-sleep-temperature-derivations");
    const nightly = numeric(payload.nightlyTemperatureCelsius);
    const baseline = numeric(payload.baselineTemperatureCelsius);
    return {
      date: sampleTime(payload)?.slice(0, 10),
      value: nightly === null ? null : nightly - (baseline ?? nightly),
      nightly,
      baseline
    };
  }).filter(item => item.date && item.value !== null).sort((a, b) => a.date.localeCompare(b.date));
}

export function cardioSeries(points) {
  return points.map(point => {
    const payload = dataPayload(point, "daily-vo2-max");
    return {
      date: sampleTime(payload)?.slice(0, 10),
      value: numeric(payload.vo2Max),
      level: payload.cardioFitnessLevel || null,
      estimated: Boolean(payload.estimated)
    };
  }).filter(item => item.date && item.value !== null).sort((a, b) => a.date.localeCompare(b.date));
}

function personalizedHeartZones(points) {
  return points.map(point => {
    const payload = dataPayload(point, "daily-heart-rate-zones");
    return {
      date: sampleTime(payload)?.slice(0, 10),
      zones: (payload.heartRateZones || []).map(zone => ({
        type: zone.heartRateZoneType,
        min: numeric(zone.minBeatsPerMinute),
        max: numeric(zone.maxBeatsPerMinute)
      }))
    };
  }).filter(item => item.date && item.zones.length).sort((a, b) => a.date.localeCompare(b.date));
}

// Google Health computes total calories from basal metabolic rate whenever a day
// has no device data, so the series extends back before the tracker existed. Those
// values are profile arithmetic rather than measurement, so keep total energy only
// for days some device actually recorded something.
const MEASURED_EVIDENCE_KEYS = ["steps", "activeEnergy", "activeMinutes", "zoneMinutes", "restingHeart", "hrv", "spo2", "respiratory", "sleepDuration"];

export function measuredDates(series) {
  const dates = new Set();
  for (const key of MEASURED_EVIDENCE_KEYS) {
    for (const item of series[key] || []) if (Number.isFinite(item.value)) dates.add(item.date);
  }
  return dates;
}

export function trimBasalOnlyEnergy(series) {
  const measured = measuredDates(series);
  return { ...series, totalCalories: (series.totalCalories || []).filter(item => measured.has(item.date)) };
}

export async function fetchInsights(accessToken, requestedDays = 90) {
  const days = normalizeHistoryDays(requestedDays);
  const end = addDays(new Date(), 1);
  end.setHours(0, 0, 0, 0);
  const start = addDays(end, -days);
  const startDate = dateKey(start);
  const startIso = start.toISOString();
  const requests = {
    steps: () => rollup(accessToken, "steps", start, end),
    activeEnergy: () => rollup(accessToken, "active-energy-burned", start, end),
    totalCalories: () => chunkedDailyRollup(accessToken, "total-calories", start, end),
    activeMinutes: () => chunkedDailyRollup(accessToken, "active-minutes", start, end),
    zoneMinutes: () => rollup(accessToken, "active-zone-minutes", start, end),
    floors: () => rollup(accessToken, "floors", start, end),
    altitude: () => rollup(accessToken, "altitude", start, end),
    restingHeart: () => listAll(accessToken, "daily-resting-heart-rate", `daily_resting_heart_rate.date >= "${startDate}"`),
    hrv: () => listAll(accessToken, "daily-heart-rate-variability", `daily_heart_rate_variability.date >= "${startDate}"`),
    spo2: () => listAll(accessToken, "daily-oxygen-saturation", `daily_oxygen_saturation.date >= "${startDate}"`),
    respiratory: () => listAll(accessToken, "daily-respiratory-rate", `daily_respiratory_rate.date >= "${startDate}"`),
    cardio: () => listAll(accessToken, "daily-vo2-max", `daily_vo2_max.date >= "${startDate}"`),
    temperature: () => listAll(accessToken, "daily-sleep-temperature-derivations", `daily_sleep_temperature_derivations.date >= "${startDate}"`),
    heartZones: () => listAll(accessToken, "daily-heart-rate-zones", `daily_heart_rate_zones.date >= "${startDate}"`),
    weight: () => rollup(accessToken, "weight", start, end),
    bodyFat: () => rollup(accessToken, "body-fat", start, end),
    bloodGlucose: () => rollup(accessToken, "blood-glucose", start, end),
    coreTemperature: () => rollup(accessToken, "core-body-temperature", start, end),
    sleep: () => listAll(accessToken, "sleep", `sleep.interval.end_time >= "${startIso}"`),
    workouts: () => listAll(accessToken, "exercise", `exercise.interval.civil_start_time >= "${startDate}"`)
  };
  const names = Object.keys(requests);
  const settled = await Promise.allSettled(names.map(name => requests[name]()));
  const result = Object.fromEntries(names.map((name, index) => [name, safe(settled[index], ["sleep", "heartZones", "workouts"].includes(name) || ["restingHeart", "hrv", "spo2", "respiratory", "cardio", "temperature"].includes(name) ? [] : {})]));
  const sleep = normalizeSleep(result.sleep);
  const series = {
    steps: seriesFromRollup(result.steps, "steps", ["countSum"]),
    activeEnergy: seriesFromRollup(result.activeEnergy, "activeEnergyBurned", ["kcalSum"]),
    totalCalories: seriesFromRollup(result.totalCalories, "totalCalories", ["kcalSum"]),
    activeMinutes: activeMinutesSeries(result.activeMinutes),
    zoneMinutes: activeZoneMinutesSeries(result.zoneMinutes),
    floors: seriesFromRollup(result.floors, "floors", ["countSum"]),
    altitude: seriesFromRollup(result.altitude, "altitude", ["gainMillimetersSum"]).map(item => ({ ...item, value: item.value / 304800 })),
    restingHeart: dailySeries(result.restingHeart, "daily-resting-heart-rate", ["beatsPerMinute"]),
    hrv: dailySeries(result.hrv, "daily-heart-rate-variability", ["averageHeartRateVariabilityMilliseconds", "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds"]),
    spo2: dailySeries(result.spo2, "daily-oxygen-saturation", ["averagePercentage"]),
    respiratory: dailySeries(result.respiratory, "daily-respiratory-rate", ["breathsPerMinute"]),
    cardio: cardioSeries(result.cardio),
    temperature: temperatureSeries(result.temperature),
    weight: seriesFromRollup(result.weight, "weight", ["weightGramsAvg"]).map(item => ({ ...item, value: item.value / 453.59237 })),
    bodyFat: seriesFromRollup(result.bodyFat, "bodyFat", ["bodyFatPercentageAvg"]),
    bloodGlucose: seriesFromRollup(result.bloodGlucose, "bloodGlucose", ["bloodGlucoseMilligramsPerDeciliterAvg"]),
    coreTemperature: seriesFromRollup(result.coreTemperature, "coreBodyTemperature", ["temperatureCelsiusAvg"]),
    ...sleepInsightSeries(sleep)
  };
  const trimmed = trimBasalOnlyEnergy(series);
  return {
    mode: "live",
    days,
    generatedAt: new Date().toISOString(),
    series: trimmed,
    heartZones: personalizedHeartZones(result.heartZones),
    nights: sleep.map(({ date, minutes, sessions }) => ({ date, minutes, sessions })),
    workouts: normalizeWorkouts(result.workouts),
    connections: buildConnections(trimmed),
    unavailable: settled.flatMap((item, index) => item.status === "fulfilled" ? [] : [{
      metric: names[index],
      status: item.reason?.status || null,
      reason: item.reason?.details?.error?.status || null,
      message: item.reason?.message || "Request failed"
    }])
  };
}

export async function fetchHeartRateWindow(accessToken, requestedRange = "1h") {
  const range = normalizeHeartRange(requestedRange);
  const { hours, windowSize } = HEART_RANGE_CONFIG[range];
  const end = new Date();
  const start = new Date(end.getTime() - hours * 60 * 60 * 1000);
  const response = await chunkedPhysicalRollup(accessToken, "heart-rate", start, end, windowSize);
  return heartWindowSeries(response);
}

export async function fetchRecentHeartRate(accessToken) {
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 60 * 1000);
  const points = await reconcileAll(accessToken, "heart-rate", `heart_rate.sample_time.physical_time >= "${start.toISOString()}"`);
  return heartSamples(points);
}

export function demoDashboard() {
  const today = new Date();
  const labels = Array.from({ length: 14 }, (_, index) => dateKey(addDays(today, index - 13)));
  const stepsValues = [6420, 8340, 7180, 11240, 9680, 5240, 10560, 12840, 7840, 9140, 10320, 6970, 11860, 8421];
  const sleepValues = [402, 438, 389, 451, 422, 476, 432, 410, 447, 395, 463, 428, 454, 437];
  return {
    mode: "demo",
    generatedAt: new Date().toISOString(),
    identity: { healthUserId: "demo" },
    devices: [{ deviceVersion: "Fitbit Air", batteryLevel: 82, batteryStatus: "High", lastSyncTime: new Date(Date.now() - 4 * 60000).toISOString() }],
    series: {
      steps: labels.map((date, i) => ({ date, value: stepsValues[i] })),
      distance: labels.map((date, i) => ({ date, value: Number((stepsValues[i] * 0.00043).toFixed(2)) })),
      calories: labels.map((date, i) => ({ date, value: Math.round(stepsValues[i] * 0.042 + 1460) })),
      sleep: labels.map((date, i) => ({ date, minutes: sleepValues[i], efficiency: 88 + (i % 5), deep: 64 + (i % 4) * 7, rem: 82 + (i % 3) * 9, light: 220 + (i % 4) * 8, awake: 34 + (i % 5) * 3 })),
      heart: Array.from({ length: 24 }, (_, hour) => ({ time: new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour).toISOString(), value: Math.round(66 + Math.sin(hour / 2) * 7 + (hour > 16 && hour < 19 ? 32 : 0)), min: 57, max: hour > 16 && hour < 19 ? 138 : 92 })),
      hrv: labels.map((date, i) => ({ time: `${date}T07:00:00Z`, value: 38 + (i * 5) % 21 })),
      spo2: labels.map((date, i) => ({ time: `${date}T07:00:00Z`, value: 96 + (i % 3) * 0.5 })),
      respiratory: labels.map((date, i) => ({ time: `${date}T07:00:00Z`, value: 14.2 + (i % 4) * 0.3 })),
      exercise: [{ exerciseType: "RUNNING", title: "Outdoor run" }, { exerciseType: "WALKING", title: "Evening walk" }]
    },
    unavailable: []
  };
}

export function demoHistory(requestedDays = 30) {
  const days = normalizeHistoryDays(requestedDays);
  const today = new Date();
  const labels = Array.from({ length: days }, (_, index) => dateKey(addDays(today, index - days + 1)));
  const wave = (index, base, spread, period) => base + Math.sin(index / period) * spread + ((index * 37) % 9 - 4) * spread * 0.08;
  return {
    mode: "demo",
    days,
    generatedAt: new Date().toISOString(),
    series: {
      steps: labels.map((date, index) => ({ date, value: Math.max(800, Math.round(wave(index, 8200, 3100, 3.8))) })),
      distance: labels.map((date, index) => ({ date, value: Math.max(0.2, Number(wave(index, 3.5, 1.3, 3.8).toFixed(2))) })),
      calories: labels.map((date, index) => ({ date, value: Math.round(wave(index, 1900, 280, 5.1)) })),
      heart: labels.map((date, index) => ({ date, value: Math.round(wave(index, 72, 5, 4.7)), min: Math.round(wave(index, 56, 4, 4.7)), max: Math.round(wave(index, 121, 13, 3.2)) })),
      sleep: labels.map((date, index) => ({ date, minutes: Math.round(wave(index, 425, 38, 3.3)), efficiency: Math.round(wave(index, 89, 3, 5)), deep: 70, rem: 90, light: 230, awake: 35 })),
      hrv: labels.map((date, index) => ({ time: `${date}T07:00:00Z`, value: Math.round(wave(index, 44, 9, 4.2)) })),
      spo2: labels.map((date, index) => ({ time: `${date}T07:00:00Z`, value: Number(wave(index, 96.8, 0.7, 5.5).toFixed(1)) })),
      respiratory: labels.map((date, index) => ({ time: `${date}T07:00:00Z`, value: Number(wave(index, 14.7, 0.8, 4.9).toFixed(1)) }))
    },
    unavailable: []
  };
}

export function demoInsights(requestedDays = 90) {
  const history = demoHistory(requestedDays);
  const labels = history.series.steps.map(item => item.date);
  const wave = (index, base, spread, period) => base + Math.sin(index / period) * spread + ((index * 29) % 7 - 3) * spread * .06;
  const series = {
    steps: history.series.steps,
    activeEnergy: history.series.calories.map(item => ({ ...item, value: Math.round(item.value * .28) })),
    totalCalories: history.series.calories,
    activeMinutes: labels.map((date, index) => ({ date, value: Math.round(wave(index, 54, 18, 4.1)) })),
    zoneMinutes: labels.map((date, index) => ({ date, value: Math.max(0, Math.round(wave(index, 32, 14, 3.7))) })),
    floors: labels.map((date, index) => ({ date, value: Math.max(0, Math.round(wave(index, 9, 5, 4.4))) })),
    altitude: labels.map((date, index) => ({ date, value: Math.max(0, Number(wave(index, 18, 9, 4.4).toFixed(1))) })),
    restingHeart: labels.map((date, index) => ({ date, value: Math.round(wave(index, 61, 4, 6.2)) })),
    hrv: history.series.hrv.map(item => ({ date: item.time.slice(0, 10), value: item.value })),
    spo2: history.series.spo2.map(item => ({ date: item.time.slice(0, 10), value: item.value })),
    respiratory: history.series.respiratory.map(item => ({ date: item.time.slice(0, 10), value: item.value })),
    cardio: labels.map((date, index) => ({ date, value: Number(wave(index, 43.5, 1.8, 10).toFixed(1)), level: "GOOD" })),
    temperature: labels.map((date, index) => ({ date, value: Number(wave(index, 0, .35, 5.2).toFixed(2)) })),
    weight: labels.filter((_, index) => index % 6 === 0).map((date, index) => ({ date, value: Number(wave(index, 171, 2.2, 5).toFixed(1)) })),
    bodyFat: labels.filter((_, index) => index % 6 === 0).map((date, index) => ({ date, value: Number(wave(index, 18.4, .8, 5).toFixed(1)) })),
    bloodGlucose: [],
    coreTemperature: [],
    sleepDuration: history.series.sleep.map(item => ({ date: item.date, value: item.minutes / 60 })),
    sleepEfficiency: history.series.sleep.map(item => ({ date: item.date, value: item.efficiency })),
    deepSleep: history.series.sleep.map(item => ({ date: item.date, value: item.deep })),
    remSleep: history.series.sleep.map(item => ({ date: item.date, value: item.rem }))
  };
  return {
    mode: "demo",
    days: history.days,
    generatedAt: new Date().toISOString(),
    series,
    heartZones: [],
    nights: history.series.sleep.map(({ date, minutes }, index) => {
      const bed = Math.round(wave(index, -25, 45, 2.6));
      return { date, minutes, sessions: index % 5 === 3 ? [[bed, bed + 130], [bed + 190, bed + minutes + 90]] : [[bed, bed + minutes + 25]] };
    }),
    workouts: labels.filter((_, index) => index % 3 === 1).map((date, index) => ({
      date, start: `${date}T22:10:00Z`, title: index % 2 ? "Run" : "Walk", minutes: 24 + (index * 7) % 31, calories: 140 + (index * 53) % 260, miles: 1.1 + (index * 7) % 30 / 10, heart: index % 2 ? 142 : 104
    })),
    connections: buildConnections(series),
    unavailable: []
  };
}

export function demoHeartHistory(requestedRange = "1h") {
  const range = normalizeHeartRange(requestedRange);
  const { hours, points: count } = HEART_RANGE_CONFIG[range];
  const end = Date.now();
  const interval = hours * 60 * 60000 / count;
  return Array.from({ length: count }, (_, index) => {
    const time = end - (count - index - 1) * interval;
    const activity = Math.sin(index / 8) * 6 + (index > count * 0.62 && index < count * 0.78 ? 28 : 0);
    const value = Math.round(72 + activity);
    return { time: new Date(time).toISOString(), value, min: value - 4, max: value + 5 };
  });
}
