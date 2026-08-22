import test from "node:test";
import assert from "node:assert/strict";
import { dateKey, demoDashboard, heartSamples, HEALTH_SCOPES } from "../lib/health.js";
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
