import test from "node:test";
import assert from "node:assert/strict";
import { trimBasalOnlyEnergy, seriesFromRollup, activeMinutesSeries, activeZoneMinutesSeries, buildConnections, correlation, dateKey, demoDashboard, demoHeartHistory, demoHistory, demoInsights, heartRollupSeries, heartSamples, heartWindowSeries, HEALTH_SCOPES, normalizeHeartRange, normalizeHistoryDays } from "../lib/health.js";
import { openSession, sealSession } from "../lib/session-store.js";

test("demo dashboard has aligned 14-day series", () => {
  const data = demoDashboard();
  assert.equal(data.mode, "demo");
  assert.equal(data.series.steps.length, 14);
  assert.equal(data.series.sleep.length, 14);
  assert.equal(data.devices[0].deviceVersion, "Fitbit Air");
});

test("OAuth scopes are read-only", () => {
  assert.ok(HEALTH_SCOPES.some(scope => scope.includes("activity_and_fitness.readonly")));
  assert.ok(HEALTH_SCOPES.some(scope => scope.includes("sleep.readonly")));
  assert.ok(HEALTH_SCOPES.some(scope => scope.includes("settings.readonly")));
  assert.equal(HEALTH_SCOPES.some(scope => scope.includes("writeonly")), false);
});

test("dateKey emits an API date", () => {
  assert.equal(dateKey(new Date("2026-08-22T10:00:00Z")), "2026-08-22");
});

test("history periods are limited to supported views", () => {
  assert.equal(normalizeHistoryDays("90"), 90);
  assert.equal(normalizeHistoryDays("30"), 30);
  assert.equal(normalizeHistoryDays("7"), 7);
  assert.equal(normalizeHistoryDays("365"), 30);
  assert.equal(demoHistory(90).series.steps.length, 90);
});

test("heart-rate ranges are constrained, granular, and timestamped", () => {
  assert.equal(normalizeHeartRange("6"), "6h");
  assert.equal(normalizeHeartRange("73h"), "73h");
  assert.equal(normalizeHeartRange("7d"), "7d");
  assert.equal(normalizeHeartRange("30d"), "30d");
  assert.equal(normalizeHeartRange("48"), "1h");
  const samples = demoHeartHistory("1h");
  assert.equal(samples.length, 60);
  assert.ok(samples.every(sample => sample.time && Number.isFinite(sample.value)));
  assert.equal(demoHeartHistory("73h").length, 146);
  assert.equal(demoHeartHistory("7d").length, 168);
  assert.equal(demoHeartHistory("30d").length, 240);
});

test("physical-time heart rollups preserve timestamps and ranges", () => {
  const response = { rollupDataPoints: [{
    startTime: "2026-08-22T10:00:00Z",
    endTime: "2026-08-22T10:01:00Z",
    heartRate: { beatsPerMinuteAvg: 75, beatsPerMinuteMin: 68, beatsPerMinuteMax: 91 }
  }] };
  assert.deepEqual(heartWindowSeries(response), [{ time: "2026-08-22T10:00:00Z", value: 75, min: 68, max: 91 }]);
});

test("daily heart rollups preserve average and range", () => {
  const response = { rollupDataPoints: [{
    civilStartTime: { date: { year: 2026, month: 8, day: 22 } },
    heartRate: { beatsPerMinuteAvg: 73, beatsPerMinuteMin: 54, beatsPerMinuteMax: 132 }
  }] };
  assert.deepEqual(heartRollupSeries(response), [{ date: "2026-08-22", value: 73, min: 54, max: 132 }]);
});

test("raw heart samples are parsed and ordered by measurement time", () => {
  const points = [
    { heartRate: { sampleTime: { physicalTime: "2026-08-22T10:01:00Z" }, beatsPerMinute: "82", metadata: { sensorLocation: "WRIST" } } },
    { heartRate: { sampleTime: { physicalTime: "2026-08-22T10:00:00Z" }, beatsPerMinute: "78" } }
  ];
  assert.deepEqual(heartSamples(points), [
    { time: "2026-08-22T10:00:00Z", value: 78, motion: null, sensor: null },
    { time: "2026-08-22T10:01:00Z", value: 82, motion: null, sensor: "WRIST" }
  ]);
});

test("activity rollups preserve daily intensity breakdowns", () => {
  const civilStartTime = { date: { year: 2026, month: 8, day: 22 } };
  assert.deepEqual(activeMinutesSeries({ rollupDataPoints: [{ civilStartTime, activeMinutes: { activeMinutesRollupByActivityLevel: [
    { activityLevel: "LIGHT", activeMinutesSum: "30" },
    { activityLevel: "MODERATE", activeMinutesSum: "12" },
    { activityLevel: "VIGOROUS", activeMinutesSum: "8" }
  ] } }] }), [{ date: "2026-08-22", value: 50, light: 30, moderate: 12, vigorous: 8 }]);
  assert.deepEqual(activeZoneMinutesSeries({ rollupDataPoints: [{ civilStartTime, activeZoneMinutes: {
    sumInFatBurnHeartZone: "20", sumInCardioHeartZone: "16", sumInPeakHeartZone: "4"
  } }] }), [{ date: "2026-08-22", value: 40, fatBurn: 20, cardio: 16, peak: 4 }]);
});

test("connections require overlap and rank matched-day associations", () => {
  const left = Array.from({ length: 8 }, (_, index) => ({ date: `2026-08-${String(index + 1).padStart(2, "0")}`, value: index }));
  const right = left.map(item => ({ ...item, value: item.value * -2 }));
  assert.deepEqual(correlation(left.slice(0, 4), right.slice(0, 4)), null);
  assert.equal(correlation(left, right).value, -1);
  const insights = demoInsights(30);
  assert.ok(insights.series.restingHeart.length === 30);
  assert.ok(buildConnections(insights.series).every(item => item.samples >= 5));
});

test("rollup series are ordered oldest first regardless of API order", () => {
  const point = (day, steps) => ({ civilStartTime: { date: { year: 2026, month: 8, day } }, steps: { countSum: String(steps) } });
  // Google returns each rollup newest-first, and chunked requests concatenate those blocks.
  const series = seriesFromRollup({ rollupDataPoints: [point(27, 3452), point(26, 5267), point(21, 794)] }, "steps", ["countSum"]);
  assert.deepEqual(series.map(item => item.date), ["2026-08-21", "2026-08-26", "2026-08-27"]);
  assert.equal(series.at(-1).value, 3452);
});

test("total energy keeps only days with device evidence", () => {
  const trimmed = trimBasalOnlyEnergy({
    // Google back-fills basal calories for the two days before the tracker synced.
    totalCalories: [
      { date: "2026-06-01", value: 1836.8 },
      { date: "2026-06-02", value: 1836.9 },
      { date: "2026-08-21", value: 2699 }
    ],
    steps: [{ date: "2026-08-21", value: 794 }],
    sleepDuration: [{ date: "2026-08-21", value: 7 }]
  });
  assert.deepEqual(trimmed.totalCalories, [{ date: "2026-08-21", value: 2699 }]);
  assert.deepEqual(trimmed.steps, [{ date: "2026-08-21", value: 794 }]);
  assert.deepEqual(trimBasalOnlyEnergy({ totalCalories: [{ date: "2026-06-01", value: 1836.8 }] }).totalCalories, []);
});

test("lagged correlation pairs each day with the following day", () => {
  const days = Array.from({ length: 9 }, (_, index) => `2026-08-${String(index + 1).padStart(2, "0")}`);
  const left = days.map((date, index) => ({ date, value: index }));
  const nextDay = days.map((date, index) => ({ date, value: index === 0 ? 99 : index - 1 }));
  assert.ok(correlation(left, nextDay, 0).value < 1);
  const lagged = correlation(left, nextDay, 1);
  assert.equal(lagged.value, 1);
  assert.equal(lagged.samples, 8);
  assert.ok(buildConnections(demoInsights(90).series).some(item => item.lag === 1));
});

test("owner sessions are encrypted and authenticated", () => {
  const session = { refreshToken: "test-refresh-token", subject: "owner-123" };
  const encrypted = sealSession(session, "test-encryption-secret");
  assert.equal(encrypted.includes(session.refreshToken), false);
  assert.deepEqual(openSession(encrypted, "test-encryption-secret"), session);
  assert.throws(() => openSession(encrypted, "wrong-secret"));
});
