import assert from "node:assert/strict";
import test from "node:test";
import { ahead, aspect, balance, BIRTH, chapters, events, houseOf, links, moonEffect, signOf, SIGNS, transits, week, year, yearLord } from "../public/chart.js";
import { AREAS, PLANET_READINGS } from "../public/readings.js";

test("angles are found on either side and across the start of Aries", () => {
  assert.equal(aspect(350, 80, 3).name, "square"); assert.equal(aspect(80, 350, 3).name, "square");
  assert.equal(aspect(359, 2, 4).name, "conjunct"); assert.equal(aspect(10, 57, 3), null);
});
test("houses count from the rising sign", () => {
  assert.equal(houseOf(BIRTH.rising), 0); assert.equal(houseOf(BIRTH.rising + 30), 1); assert.equal(houseOf(BIRTH.rising - 30), 11);
});
test("the hand-written readings match the chart", () => {
  assert.deepEqual(["sun", "moon", "rising"].map(key => SIGNS[signOf(BIRTH[key])]), ["Leo", "Pisces", "Scorpio"]);
  assert.deepEqual(balance(), [1, 5, 1, 3]); assert.equal(links().length, 11); assert.equal(Object.keys(PLANET_READINGS).length, 10);
  /* Every sign and house a reading claims for a planet is where the chart puts it. */
  for (const [key, text] of Object.entries(PLANET_READINGS)) { assert.match(text, new RegExp(SIGNS[signOf(BIRTH[key])]), key); const house = text.match(/(\d+)(?:st|nd|rd|th) house/); if (house) assert.equal(Number(house[1]), houseOf(BIRTH[key]) + 1, key); }
  for (const { title, basis } of AREAS) for (const [, sign, number] of basis.matchAll(/(\w+) on the (\d+)/g)) if (SIGNS.includes(sign)) assert.equal((SIGNS.indexOf(sign) - signOf(BIRTH.rising) + 12) % 12 + 1, Number(number), title);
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
test("eclipses fall on the published dates", () => {
  const found = events(Date.UTC(2027, 0, 1), 1460).filter(event => /eclipse/.test(event.title)).map(event => `${event.title.slice(0, 1)} ${new Date(event.at).toISOString().slice(0, 10)}`);
  assert.deepEqual(found, ["S 2027-02-06", "S 2027-08-02", "L 2028-01-12", "S 2028-01-26", "L 2028-07-06", "S 2028-07-22", "L 2028-12-31", "S 2029-01-14", "S 2029-06-12", "L 2029-06-26", "S 2029-07-11", "S 2029-12-05", "L 2029-12-20", "S 2030-06-01", "L 2030-06-15", "S 2030-11-25"]);
});
test("forecasts cover their span, in order", () => {
  const at = Date.UTC(2026, 11, 27), months = year(at), long = chapters(at);
  assert.equal(week(at).length, 7); assert.equal(months.length, 12); assert.ok(months.every(month => month.events.length > 0 && month.events.length <= 5));
  assert.ok(long.every((item, index) => !index || item.from >= long[index - 1].from)); assert.ok(long.some(item => item.title === "Uranus opposition"));
  const lord = yearLord(at); assert.equal(lord.next.house, (lord.now.house + 1) % 12);
});
test("sign changes and stations land on the right hour, whatever hour the forecast starts", () => {
  for (const start of [0, 8, 19]) {
    const found = events(Date.UTC(2026, 11, 27, start), 60), hours = (title, at) => Math.abs(found.find(event => event.title === title).at - at) / 3600000;
    assert.ok(hours("Sun enters Aquarius", Date.UTC(2027, 0, 20, 7, 30)) < 1); assert.ok(hours("Mars turns retrograde", Date.UTC(2027, 0, 10, 12)) < 12);
  }
});
