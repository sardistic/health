import test from "node:test";
import assert from "node:assert/strict";
import { bests, dailySummary, matchedPairs, metricKind, nightQuality, readiness, shiftDate, sleepTimes, standing, usualRange, weekRecap, withoutStrays } from "../public/analysis.js";
import { buildConnections, normalizeSleep, normalizeWorkouts } from "../lib/health.js";

const today = "2026-12-26";
const past = (make, count = 30) => Array.from({ length: count }, (_, index) => ({ date: shiftDate(today, index - count), value: make(index) }));
const wobble = base => index => base + (index % 5) - 2;

test("a broken night becomes one total with both stretches in tracker-local time", () => {
  const session = (startTime, endTime, minutes) => ({ sleep: { interval: { startTime, endTime, startUtcOffset: "-18000s", endUtcOffset: "-18000s", civilEndTime: { date: { year: 2026, month: 12, day: 26 } } }, summary: { stagesSummary: [{ type: "LIGHT", minutes }, { type: "AWAKE", minutes: 10 }], minutesAsleep: minutes } } });
  const [night, ...rest] = normalizeSleep([session("2026-12-26T08:22:00Z", "2026-12-26T12:43:00Z", 220), session("2026-12-26T04:12:00Z", "2026-12-26T05:56:00Z", 97)]);
  assert.equal(rest.length, 0);
  assert.equal(night.minutes, 317);
  assert.deepEqual(night.sessions, [[-48, 56], [202, 463]]);
});

test("sleep quality rewards long, unbroken, restful nights and skips what was not recorded", () => {
  assert.equal(nightQuality({ hours: null, efficiency: 99, deep: 90, rem: 100 }), null);
  assert.equal(nightQuality({ hours: 8, efficiency: 98, deep: 100, rem: 120 }).score, 100);
  assert.equal(nightQuality({ hours: 3, efficiency: 70, deep: 10, rem: 10 }).score, 0);
  assert.equal(nightQuality({ hours: 6, efficiency: null, deep: null, rem: null }).score, 50);
  const short = nightQuality({ hours: 5, efficiency: 90, deep: 50, rem: 60 }), long = nightQuality({ hours: 7.5, efficiency: 97, deep: 80, rem: 100 });
  assert.ok(short.score < long.score);
  assert.equal(long.parts, "7h 30m asleep, 97% of time in bed asleep, 40% of it deep or REM sleep");
});

test("workouts use the date where they happened", () => {
  const [workout] = normalizeWorkouts([{ exercise: { interval: { startTime: "2026-12-27T01:00:00Z", endTime: "2026-12-27T01:40:00Z", startUtcOffset: "-18000s" }, exerciseType: "TRAIL_RUN", activeDuration: "1470s", metricsSummary: { distanceMillimeters: 1609344, averageHeartRateBeatsPerMinute: "103" } } }]);
  assert.deepEqual(workout, { date: "2026-12-26", start: "2026-12-27T01:00:00Z", title: "Trail run", minutes: 25, calories: null, miles: 1, heart: 103 });
});

test("usual ranges need a week and exclude the day being judged", () => {
  assert.equal(usualRange(past(() => 5, 6), today), null);
  const usual = usualRange([...past(index => index), { date: today, value: 9999 }], today);
  assert.ok(usual.high < 30 && usual.low > 0);
  assert.equal(standing("hrv", 9999, usual), "above");
  assert.equal(standing("steps", 0, usual, true), "pending");
  assert.equal(standing("steps", 0, usual, false), "below");
});

test("readiness is centred on the person's own baseline and moves the right way", () => {
  const series = (sleep, hrv, heart) => ({
    sleepDuration: [...past(wobble(6)), { date: today, value: sleep }],
    hrv: [...past(wobble(26)), { date: today, value: hrv }],
    restingHeart: [...past(wobble(70)), { date: today, value: heart }]
  });
  assert.equal(readiness(series(6, 26, 70), today).score, 70);
  assert.ok(readiness(series(8, 28, 68), today).score > 80);
  assert.ok(readiness(series(4, 24, 73), today).score < 60);
  assert.equal(readiness({ hrv: series(6, 26, 70).hrv }, today), null);
  assert.equal(readiness(series(6, 26, 70), shiftDate(today, 1)).date, today);
  assert.equal(readiness(series(6, 26, 70), shiftDate(today, 2)), null);
});

test("the week recap ignores the unfinished day", () => {
  const steps = [...past(index => index >= 23 ? 8000 : 6000), { date: today, value: 1 }];
  const recap = weekRecap({ steps }, [{ date: today }, { date: shiftDate(today, -1) }, { date: shiftDate(today, -9) }], today);
  assert.deepEqual(recap.rows, [{ key: "steps", now: 8000, before: 6000 }]);
  assert.deepEqual(recap.workouts, { now: 1, before: 1 });
});

test("the summary says what is unusual and never judges a partial step count", () => {
  const say = (key, value, unit = true) => `${Math.round(value)}${unit ? ` ${key}` : ""}`;
  const text = dailySummary({ today, say, name: key => key, nights: [{ date: today, sessions: [[0, 1], [2, 3]] }], series: {
    sleepDuration: [...past(wobble(6)), { date: today, value: 1 }], steps: [...past(() => 5000), { date: today, value: 10 }], restingHeart: [...past(wobble(70)), { date: today, value: 90 }]
  } }).join(" ");
  assert.doesNotMatch(text, /\byou/i);
  assert.match(text, /^Sard slept .* across 2 stretches, less than the usual/);
  assert.match(text, /So far today: 10 steps, against 5000 steps on a typical full day/);
  assert.match(text, /Out of the ordinary: restingHeart at 90/);
});

test("bedtimes ignore naps and bests pick the healthy direction", () => {
  const nights = Array.from({ length: 6 }, () => ({ sessions: [[-30, 100], [150, 420], [900, 960]] }));
  assert.equal(sleepTimes(nights).bed.median, -30);
  assert.equal(sleepTimes(nights).wake.median, 420);
  assert.equal(bests({ restingHeart: past(index => 60 + index) }, []).find(item => item.key === "restingHeart").value, 60);
});

test("connections drop near-certain, duplicate, and chance-level pairs", () => {
  const deep = past(index => (index * 7) % 11);
  const connections = buildConnections({ deepSleep: deep, restingHeart: deep.map(item => ({ ...item, value: 80 - item.value })), steps: past(index => index), totalCalories: past(index => index), spo2: past(index => index % 2), respiratory: past(index => Math.floor(index / 2) % 2) });
  assert.deepEqual(connections.map(item => `${item.leftKey}:${item.rightKey}:${item.lag}`), ["deepSleep:restingHeart:0"]);
  assert.equal(matchedPairs(deep, deep, 1).length, 29);
});

test("a metric's colour follows its part of the landscape", () => {
  assert.deepEqual(["steps", "sleepDuration", "restingHeart", "weight", "somethingNew"].map(metricKind), ["activity", "sleep", "heart", "body", "activity"]);
});

test("a finished day is described in the past tense", () => {
  const series = { steps: [...past(wobble(5000)), { date: today, value: 100 }], sleepDuration: past(wobble(7)) };
  const text = dailySummary({ series, today, finished: true, say: (key, value) => `${value} ${key}`, name: key => key }).join(" ");
  assert.match(text, /No sleep was recorded that night\. That day: 100 steps/);
  assert.doesNotMatch(text, /today|synced/);
});

test("a lone entry from years earlier does not stretch a graph", () => {
  const recent = past(() => 30);
  assert.deepEqual(withoutStrays([{ date: "2014-06-17", value: 30 }, ...recent]), recent);
  assert.equal(withoutStrays(recent).length, 30);
  const older = [1, 2, 3].map(day => ({ date: `2024-06-0${day}`, value: 5 }));
  assert.equal(withoutStrays([...older, ...recent]).length, 33);
});
