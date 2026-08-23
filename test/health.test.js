import test from "node:test";
import assert from "node:assert/strict";
import { dateKey, demoDashboard, demoHeartHistory, demoHistory, heartRollupSeries, heartSamples, heartWindowSeries, HEALTH_SCOPES, normalizeHeartHours, normalizeHistoryDays } from "../lib/health.js";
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

test("short heart-rate windows are constrained and timestamped", () => {
  assert.equal(normalizeHeartHours("6"), 6);
  assert.equal(normalizeHeartHours("48"), 1);
  const samples = demoHeartHistory(1);
  assert.equal(samples.length, 60);
  assert.ok(samples.every(sample => sample.time && Number.isFinite(sample.value)));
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

test("owner sessions are encrypted and authenticated", () => {
  const session = { refreshToken: "test-refresh-token", subject: "owner-123" };
  const encrypted = sealSession(session, "test-encryption-secret");
  assert.equal(encrypted.includes(session.refreshToken), false);
  assert.deepEqual(openSession(encrypted, "test-encryption-secret"), session);
  assert.throws(() => openSession(encrypted, "wrong-secret"));
});
