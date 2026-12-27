import assert from "node:assert/strict";
import test from "node:test";
import { almanac, backward, meridian, moonFace, moonPlace, phaseName, zodiac } from "../public/sky.js";

const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual}, expected ${expected}`);
const HOUR = 3600000;

test("moon matches the worked example in Meeus, chapter 47", () => {
  const moon = moonPlace(Date.UTC(1992, 3, 12) - 70000);
  near(((moon.lon % 360) + 360) % 360, 133.1627, .05, "longitude"); near(moon.lat, -3.2291, .05, "latitude"); near(moon.km, 368409.7, 100, "distance");
});

test("day length follows the seasons at 40 degrees north", () => {
  const length = date => { const day = almanac(Date.parse(`${date}T05:00:00Z`), -75); return day.sunset - day.sunrise; };
  near(length("2026-06-21"), 15.02, .05, "June"); near(length("2026-12-21"), 9.33, .05, "December"); near(length("2026-03-20"), 12.14, .05, "March");
});

test("the moon's phase, height and side of the sky agree", () => {
  const full = moonFace(Date.UTC(2026, 7, 28, 4, 18), -75), fresh = moonFace(Date.UTC(2026, 7, 12, 17, 37), -75);
  assert.equal(phaseName(full), "Full moon"); assert.equal(phaseName(fresh), "New moon");
  near(almanac(Date.UTC(2026, 7, 28, 4), -75).trail(0), 12, .5, "full moon stands opposite the sun");
  /* A waxing evening crescent is lit on the side facing the sunset: down and to the right. */
  const evening = Date.UTC(2026, 7, 16, 23, 30), crescent = moonFace(evening, -75), turn = crescent.facing * Math.PI / 180;
  assert.ok(crescent.waxing && crescent.lit < .3); assert.ok(-Math.sin(turn) > 0 && Math.cos(turn) < 0);
  assert.ok(moonFace(Date.UTC(2026, 7, 20, 2, 46), -75).glow < .15, "a half moon is far dimmer than half as bright");
});

test("summer clocks do not move the ground", () => {
  assert.equal(meridian(-5 * HOUR, Date.UTC(2026, 0, 10)), -75); assert.equal(meridian(-4 * HOUR, Date.UTC(2026, 6, 10)), -75); assert.equal(meridian(HOUR, Date.UTC(2026, 6, 10)), 15);
});

test("planets sit in the right signs", () => {
  near((zodiac("sun", Date.UTC(2026, 2, 20, 14, 46)) + 180) % 360, 180, .05, "equinox");
  /* Jupiter and Saturn met at the start of Aquarius on 21 December 2020. */
  const meeting = Date.UTC(2020, 11, 21, 18); near(zodiac("jupiter", meeting), 300.5, .15, "Jupiter"); near(zodiac("saturn", meeting), 300.5, .15, "Saturn");
  assert.equal(backward("sun", meeting), false); assert.equal(backward("mars", Date.UTC(2020, 9, 13)), true); assert.equal(backward("mars", meeting), false);
});
