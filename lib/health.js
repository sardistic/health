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

function addDays(date, count) {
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

async function rollup(accessToken, dataType, start, end, daily = true, source = GOOGLE_SOURCES, windowSize = "3600s") {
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

async function chunkedPhysicalRollup(accessToken, dataType, start, end, windowSize, chunkDays = 14) {
  const requests = [];
  for (let cursor = new Date(start); cursor < end;) {
    const chunkEnd = new Date(Math.min(addDays(cursor, chunkDays).getTime(), end.getTime()));
    requests.push(rollup(accessToken, dataType, cursor, chunkEnd, false, WEARABLES, windowSize));
    cursor = chunkEnd;
  }
  const responses = await Promise.all(requests);
  return { rollupDataPoints: responses.flatMap(response => response.rollupDataPoints || []) };
}

async function listAll(accessToken, dataType, filter) {
  const points = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ page_size: "250" });
    if (filter) query.set("filter", filter);
    if (pageToken) query.set("page_token", pageToken);
    const result = await apiRequest(accessToken, `/dataTypes/${dataType}/dataPoints?${query}`);
    points.push(...(result.dataPoints || []));
    pageToken = result.nextPageToken || "";
  } while (pageToken && points.length < 3000);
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

function seriesFromRollup(response, dataType, keys) {
  return (response.rollupDataPoints || []).map(point => ({
    date: civilDate(point) || point.startTime?.slice(0, 10),
    value: findNumber(point[dataType] || point, keys)
  })).filter(item => item.date && item.value !== null);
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

function normalizeSleep(points) {
  return points.map(point => {
    const payload = point.sleep || {};
    const summaries = payload.summary?.stagesSummary || [];
    const stageMinutes = type => numeric(summaries.find(stage => stage.type === type)?.minutes);
    const minutes = durationMinutes(point);
    const awake = stageMinutes("AWAKE") ?? findNumber(payload.summary, ["minutesAwake"]);
    return {
      date: sleepDate(point),
      minutes,
      efficiency: minutes && awake !== null ? Math.round(minutes / (minutes + awake) * 100) : null,
      deep: stageMinutes("DEEP"),
      rem: stageMinutes("REM"),
      light: stageMinutes("LIGHT"),
      awake
    };
  }).filter(item => item.date && item.minutes !== null).sort((a, b) => a.date.localeCompare(b.date));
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
