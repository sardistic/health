import assert from "node:assert/strict";
import test from "node:test";
import { ahead, aspect, balance, BIRTH, houseOf, links, moonEffect, PLACEMENTS, signOf, SIGNS, transits } from "../public/chart.js";

test("angles are found on either side and across the start of Aries", () => {
  assert.equal(aspect(350, 80, 3).name, "square"); assert.equal(aspect(80, 350, 3).name, "square");
  assert.equal(aspect(359, 2, 4).name, "conjunct"); assert.equal(aspect(10, 57, 3), null);
});
test("houses count from the rising sign", () => {
  assert.equal(houseOf(BIRTH.rising), 0); assert.equal(houseOf(BIRTH.rising + 30), 1); assert.equal(houseOf(BIRTH.rising - 30), 11);
});
test("the hand-written readings match the chart", () => {
  assert.deepEqual(["sun", "moon", "rising"].map(key => SIGNS[signOf(BIRTH[key])]), ["Leo", "Pisces", "Scorpio"]);
  assert.deepEqual(balance(), [1, 5, 1, 3]); assert.equal(links().length, 11); assert.equal(Object.keys(PLACEMENTS).length, 10);
});
test("transits and coming dates agree with the almanac", () => {
  const events = ahead(Date.UTC(2026, 11, 27)), day = title => new Date(events.find(event => event.title === title)?.at || 0).toISOString().slice(0, 10);
  assert.equal(day("New moon in Capricorn"), "2027-01-07"); assert.equal(day("Full moon in Leo"), "2027-01-22");
  assert.ok(transits(Date.UTC(2026, 11, 27)).every(link => link.off <= 4));
});
test("a full-moon gap counts only when it beats the noise", () => {
  const days = Array.from({ length: 90 }, (_, index) => new Date(Date.UTC(2026, 8, 20) + index * 86400000).toISOString().slice(0, 10));
  const flat = moonEffect(days.map((date, index) => ({ date, value: 60 + index % 3 })), "2027-01-01"); assert.equal(flat.real, false); assert.ok(flat.days > 10);
  assert.equal(moonEffect(days.slice(0, 5).map(date => ({ date, value: 1 })), "2027-01-01"), null);
});
