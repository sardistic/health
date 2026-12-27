import test from "node:test";
import assert from "node:assert/strict";
import { demoRidges, demoTimeline, fetchMoment, fetchTimeline, isTimelineMetric, parseMoment, parseRidgeBlock, workoutDays } from "../lib/timeline.js";
import { mergeSleep } from "../lib/health.js";

const civil = date => { const [year, month, day] = date.split("-").map(Number); return { date: { year, month, day } }; };
const toKey = ({ date }) => `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
const daysAgo = count => { const date = new Date(); date.setDate(date.getDate() - count); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };

async function withGoogle(handler, run) {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: decodeURIComponent(String(url)).replaceAll("+", " "), body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    return new Response(JSON.stringify(handler(call) || {}), { status: 200 });
  };
  try { return await run(calls); } finally { globalThis.fetch = original; }
}

test("a timeline reaches past a year-long gap and respects Google's range limits", async () => {
  const dates = [daysAgo(1), daysAgo(700)];
  await withGoogle(({ url, body }) => url.includes("/steps/") && {
    rollupDataPoints: dates.filter(date => date >= toKey(body.range.start) && date < toKey(body.range.end)).map(date => ({ civilStartTime: civil(date), steps: { countSum: "5000" } }))
  }, async calls => {
    const { items } = await fetchTimeline("token", "steps");
    assert.deepEqual(items, dates.reverse().map(date => ({ date, value: 5000 })));
    for (const { body } of calls) {
      const span = (Date.parse(toKey(body.range.end)) - Date.parse(toKey(body.range.start))) / 86400000;
      assert.ok(span > 0 && span <= 90, `${span} days`);
    }
  });
});

test("heart history starts at the first evidence of a device, in blocks of 14 days", async () => {
  const first = daysAgo(40);
  await withGoogle(({ url, body }) => url.includes("/heart-rate/") && {
    rollupDataPoints: [{ civilStartTime: body.range.start, heartRate: { beatsPerMinuteAvg: 70, beatsPerMinuteMin: 50, beatsPerMinuteMax: 120 } }]
  }, async calls => {
    const { items } = await fetchTimeline("token", "heart", async metric => ({ items: metric === "steps" ? [{ date: first, value: 1 }] : [] }));
    assert.equal(items[0].date, first);
    assert.equal(items[0].max, 120);
    assert.equal(calls.length, 3);
  });
});

test("total energy keeps only days with device evidence across the timeline", async () => {
  const measured = daysAgo(3);
  await withGoogle(() => ({ rollupDataPoints: [daysAgo(3), daysAgo(2)].map(date => ({ civilStartTime: civil(date), totalCalories: { kcalSum: 1840 } })) }), async () => {
    const { items } = await fetchTimeline("token", "totalCalories", async () => ({ items: [{ date: measured, value: 1 }] }));
    assert.deepEqual([...new Set(items.map(item => item.date))], [measured]);
  });
});

test("naps are added to the night they share a date with", () => {
  const [day] = mergeSleep([{ date: "2026-09-01", minutes: 400, awake: 40, deep: 60, efficiency: 91 }, { date: "2026-09-01", minutes: 50, awake: 10, deep: null, efficiency: 83 }]);
  assert.deepEqual(day, { date: "2026-09-01", minutes: 450, awake: 50, deep: 60, efficiency: 90 });
});

test("moment bounds accept real local days and reject everything else", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const parse = (date, start, end) => parseMoment(new URLSearchParams({ date, start: Date.parse(start), end: Date.parse(end) }), now);
  assert.ok(parse("2026-09-01", "2026-09-01T04:00:00Z", "2026-09-02T04:00:00Z"));
  assert.ok(parse("2026-11-01", "2026-11-01T04:00:00Z", "2026-11-02T05:00:00Z"), "25-hour day");
  assert.ok(parse("2026-09-01", "2026-08-31T18:15:00Z", "2026-09-01T18:15:00Z"), "Nepal");
  assert.equal(parse("2026-09-01", "2026-09-01T04:00:00Z", "2026-09-09T04:00:00Z"), null);
  assert.equal(parse("2026-09-01", "2026-09-05T04:00:00Z", "2026-09-06T04:00:00Z"), null);
  assert.equal(parse("2026-02-31", "2026-03-03T04:00:00Z", "2026-03-04T04:00:00Z"), null);
  assert.equal(parse("2027-01-05", "2027-01-05T04:00:00Z", "2027-01-06T04:00:00Z"), null);
  assert.equal(parseMoment(new URLSearchParams({ date: "2026-09-01\" OR x" }), now), null);
});

test("a moment combines the day's detail and survives one failed signal", async () => {
  const start = Date.parse("2026-09-01T04:00:00Z"), end = start + 86400000;
  await withGoogle(({ url, body }) => {
    if (url.includes("/oxygen") || url.includes("daily-oxygen")) throw new Error("offline");
    if (url.includes("/heart-rate/")) return { rollupDataPoints: [{ startTime: body.range.startTime, heartRate: { beatsPerMinuteAvg: 61 } }] };
    if (url.includes("/steps/") && body.windowSize) return { rollupDataPoints: [{ startTime: body.range.startTime, steps: { countSum: "12" } }] };
    if (url.includes("/steps/")) return { rollupDataPoints: [{ civilStartTime: body.range.start, steps: { countSum: "4321" } }] };
    if (url.includes("/sleep/")) return { dataPoints: [{ sleep: { interval: { startTime: "2026-09-01T04:30:00Z", endTime: "2026-09-01T11:30:00Z", civilEndTime: civil("2026-09-01") }, summary: { minutesAsleep: "390" } } }] };
  }, async () => {
    const data = await fetchMoment("token", { date: "2026-09-01", start, end });
    assert.equal(data.series.heart[0].value, 61);
    assert.equal(data.series.steps[0].value, 12);
    assert.equal(data.daily.steps, 4321);
    assert.equal(data.daily.sleepDuration, 6.5);
    assert.deepEqual(data.unavailable.map(item => item.metric), ["spo2"]);
  });
});

test("demo timelines cover known metrics only", () => {
  assert.ok(demoTimeline("steps").items.length > 800);
  assert.ok(isTimelineMetric("heart"));
  assert.equal(isTimelineMetric("constructor"), false);
});

test("ridge blocks are whole 14-day stretches that have begun", () => {
  const now = Date.parse("2026-12-26T12:00:00Z"), current = Math.floor(now / (14 * 86400000));
  assert.equal(parseRidgeBlock(new URLSearchParams({ block: String(current) }), now), current);
  for (const block of [String(current + 1), "0", "-1", "1.5", "x", ""]) assert.equal(parseRidgeBlock(new URLSearchParams({ block }), now), null);
  const { values, step } = demoRidges(1400);
  assert.equal(values.length * step, 14 * 86400000);
  assert.ok(values.every(Number.isInteger));
});

test("workouts on one day become one entry naming each kind once", () => {
  const exercise = (startTime, displayName, seconds) => ({ exercise: { displayName, activeDuration: `${seconds}s`, interval: { startTime, endTime: startTime, startUtcOffset: "-18000s" } } });
  assert.deepEqual(workoutDays([exercise("2026-12-26T19:00:00Z", "Walk", 1200), exercise("2026-12-27T01:00:00Z", "Walk", 600), exercise("2026-12-26T14:00:00Z", "Golf", 3600), exercise("2026-12-24T14:00:00Z", "Bike", 1800)]),
    [{ date: "2026-12-24", value: 30, note: "Bike" }, { date: "2026-12-26", value: 90, note: "Golf, Walk" }]);
});
