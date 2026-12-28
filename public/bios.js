import { bests, dailySummary, nightQuality, readiness, shiftDate, sleepTimes, standing, usualRange, valueOn, weekRecap } from "/analysis.js?v=4";
import { ahead, balance, BIRTH, BODIES, chapters, ELEMENTS, HOUSES, houseOf, links, ordinal, POINTS, signOf, SIGNS, skyAtMoment, transits, week, year, yearLord } from "/chart.js?v=4";
import { AREAS, GUIDE, PLANET_READINGS } from "/readings.js?v=1";
import { almanac, meridian, phaseName } from "/sky.js?v=3";

/* The whole site as an old BIOS setup screen: text only, worked by keyboard, mouse or finger.
   Every line is one of a few kinds, made by the small functions under "Lines". */

const DAY = 86400000, HOUR = 3600000;
const TABS = ["Main", "Heart", "Sleep", "Activity", "Body", "History", "Trends", "Stars", "Exit"];
const STATE = { above: "above usual", below: "below usual", usual: "usual", pending: "so far today" };
const READINGS = ["Sky now", "Birth chart", "Year ahead", "Long view", "Areas of life", "Guide"];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const two = number => String(number).padStart(2, "0");
const fixed = (value, digits = 0) => Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const duration = hours => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}h ${two(minutes % 60)}m`; };
const clock = minutes => { const at = ((Math.round(minutes) % 1440) + 1440) % 1440, hour = Math.floor(at / 60); return `${hour % 12 || 12}:${two(at % 60)} ${hour < 12 ? "AM" : "PM"}`; };
const dateOf = wall => new Date(wall).toISOString().slice(0, 10);
const day = (date, options = { weekday: "short", month: "short", day: "2-digit" }) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
const place = degrees => `${SIGNS[signOf(degrees)]} ${Math.floor(degrees % 30)}°`;

export function initBios({ specs, groups, zone, startOf, refresh, leave }) {
  const root = document.querySelector("#bios");
  const make = (tag, name, text) => { const node = document.createElement(tag); if (name) node.className = name; if (text !== undefined) node.textContent = text; return node; };
  const title = make("h1", "b-title", "HEALTH SETUP UTILITY"), menu = make("div", "b-menu"), panel = make("div", "b-panel"), side = make("aside", "b-side"), help = make("p", "b-help"), keys = make("dl", "b-keys"), foot = make("footer", "b-foot");
  menu.setAttribute("role", "tablist"); menu.setAttribute("aria-label", "Screens"); panel.id = "biosPanel"; panel.setAttribute("role", "tabpanel"); help.setAttribute("aria-live", "off");
  for (const [key, does] of [["←→", "Select Screen"], ["↑↓", "Select Item"], ["+-", "Change Option"], ["Enter", "Open"], ["PgUp", "Scroll"], ["F10", "Exit to Landscape"]]) keys.append(make("dt", "", key), make("dd", "", does));
  side.append(help, keys); const body = make("div", "b-body"); body.append(panel, side); root.append(title, menu, body, foot);
  const tabs = TABS.map((name, index) => { const tab = make("button", "", name); tab.type = "button"; tab.setAttribute("role", "tab"); tab.setAttribute("aria-controls", panel.id); tab.addEventListener("click", () => choose(index)); menu.append(tab); return tab; });

  let open = false, at = 0, chosen = null, dashboard = null, insights = null, heart = null, metric = "steps", reading = 0, asked = 0, minute = 0, columns = 80;
  const days = new Map(), histories = new Map();
  const today = () => dateOf(Date.now() + zone()), shown = () => chosen || today();

  /* ---- Data ---- */

  async function get(path) { const response = await fetch(path); if (!response.ok) throw new Error("could not be loaded"); return response.json(); }
  /* One day's readings, by its own clock. Today's are asked for again each minute. */
  async function loadDay(date) {
    const start = startOf(date), known = days.get(date);
    if (known && (known.loading || Date.now() - known.asked < (date === today() ? 60000 : Infinity))) return;
    days.set(date, { ...known, loading: true, asked: Date.now() }); if (!known) render();
    try {
      const data = await get(`/api/moment?date=${date}&start=${start}&end=${start + DAY}`), when = time => (Date.parse(time) - start) / HOUR;
      days.set(date, { asked: data.unavailable?.length ? 0 : Date.now(), ready: true, daily: data.daily || {},
        heart: data.series.heart.map(item => [when(item.time), item.value, item.min ?? item.value, item.max ?? item.value]).filter(item => item[0] >= 0 && item[0] < 24),
        steps: data.series.steps.map(item => [Math.round(when(item.time)), item.value]).filter(item => item[0] >= 0 && item[0] < 24),
        sleep: data.series.sleep.map(item => [when(item.start), when(item.end)]),
        moves: data.series.exercise.map(item => ({ from: when(item.start), to: when(item.end || item.start), title: item.title })) });
    } catch { days.set(date, { ...known, loading: false, failed: true, asked: 0 }); }
    if (shown() === date) render();
  }
  async function loadHistory(key) {
    if (histories.get(key)?.items || histories.get(key)?.loading) return;
    histories.set(key, { loading: true });
    try { histories.set(key, { items: (await get(`/api/timeline?metric=${key}`)).items }); } catch { histories.set(key, { failed: true }); }
    render();
  }

  const amount = (key, value) => { const { digits, signed } = specs[key], text = fixed(Math.abs(value), digits); return `${Number(value.toFixed(digits)) < 0 ? "-" : signed && Number(value.toFixed(digits)) > 0 ? "+" : ""}${text}`; };
  const say = (key, value, unit = true) => key === "sleepDuration" ? duration(value) : `${amount(key, value)}${unit ? `${specs[key].unit === "%" ? "" : " "}${specs[key].unit}` : ""}`;
  const value = (key, date) => { const own = days.get(date)?.daily?.[key]; return Number.isFinite(own) ? own : valueOn(insights?.series[key], date); };
  const seriesOn = date => { const series = { ...insights?.series }, daily = days.get(date)?.daily || {}; for (const key of Object.keys(daily)) if (Number.isFinite(daily[key]) && valueOn(series[key], date) === null) series[key] = [...(series[key] || []), { date, value: daily[key] }].sort((a, b) => a.date.localeCompare(b.date)); return series; };

  /* ---- Lines ---- */

  let lines = [];
  const add = (...nodes) => { lines.push(...nodes); return nodes[0]; };
  const head = text => add(make("h2", "", text));
  const text = (words, tone) => add(make("p", tone, words));
  const gap = () => add(make("div", "b-gap"));
  /* A label, its value, and a remark. With `act` it can be chosen; with `turn` its value can be changed with + and -. */
  function item(label, shownValue, note = "", { id, act, turn, about, tone } = {}) {
    const row = make("div", `b-row${tone ? ` ${tone}` : ""}`), chooses = act || turn;
    row.append(make("span", "b-name", `${act && !turn ? "► " : ""}${label}`));
    const cell = make("span", "b-value"); row.append(cell);
    if (turn) {
      const less = make("button", "", "-"), more = make("button", "", "+"); for (const [button, by] of [[less, -1], [more, 1]]) { button.type = "button"; button.tabIndex = -1; button.setAttribute("aria-label", `${label}: ${by < 0 ? "previous" : "next"}`); button.addEventListener("click", event => { event.stopPropagation(); turn(by); }); }
      cell.append(less, make("b", "", `[${shownValue}]`), more);
    } else if (shownValue) cell.textContent = shownValue;
    if (note) row.append(make("span", "b-note", note));
    if (chooses) {
      row.dataset.item = id || label; row.tabIndex = -1; row.setAttribute("role", turn ? "group" : "button"); row.setAttribute("aria-label", `${label} ${shownValue || ""} ${note}`.trim());
      row.act = act; row.turn = turn; row.about = about || ""; row.addEventListener("click", () => { row.focus(); act?.(); });
    }
    return add(row);
  }
  const bar = (share, most) => { const wide = Math.min(most, Math.max(8, columns - 27)); return "█".repeat(clamp(Math.round(share * wide), 0, wide)) + "░".repeat(wide - clamp(Math.round(share * wide), 0, wide)); };
  /* A graph in block characters, two steps to a row. `values` run midnight to midnight; NaN leaves a gap. */
  function graph(name, values, { low = 0, high, rows = 6, marks = [] }) {
    const wide = values.length, box = make("pre", "b-graph"), out = [];
    for (let row = rows - 1; row >= 0; row -= 1) {
      const mark = marks.find(level => Math.floor((level - low) / (high - low) * rows) === row);
      out.push(`${String(mark === undefined ? "" : fixed(mark)).padStart(5)} │${values.map(each => { const steps = each === each ? Math.max(1, Math.round((each - low) / (high - low) * rows * 2)) : 0; return steps >= row * 2 + 2 ? "█" : steps === row * 2 + 1 ? "▄" : " "; }).join("")}`);
    }
    out.push(`      └${"─".repeat(wide)}`);
    const axis = Array(wide + 8).fill(" "); for (const [hour, word] of [[0, "12AM"], [6, "6AM"], [12, "Noon"], [18, "6PM"]]) [...word].forEach((char, index) => { axis[7 + Math.round(hour / 24 * wide) + index] = char; });
    box.textContent = `${out.join("\n")}\n${axis.join("").trimEnd()}`; box.setAttribute("role", "img"); box.setAttribute("aria-label", name); return add(box);
  }
  const wide = () => [72, 48, 36, 24].find(size => size <= columns - 9) || 24;
  const spread = (points, count) => { const sums = new Float64Array(count), counts = new Uint16Array(count); for (const [hour, each] of points) { const slot = Math.floor(hour / 24 * count); sums[slot] += each; counts[slot] += 1; } return Array.from(sums, (sum, slot) => counts[slot] ? sum / counts[slot] : NaN); };

  /* A day is asked for once the date rests on it, so stepping past days does not request each one. */
  let resting = 0;
  const setDate = (date, tab) => { const last = today(); chosen = date >= last ? null : date; if (tab !== undefined) at = tab; render(tab !== undefined); clearTimeout(resting); resting = setTimeout(() => loadDay(shown()), 350); };
  const dateItem = () => {
    const date = shown();
    item("System Date", `${day(date, { weekday: "short" })} ${date.slice(5, 7)}/${date.slice(8)}/${date.slice(0, 4)}`, chosen ? "" : "Today", { id: "date", turn: by => setDate(shiftDate(shown(), by)), about: "The day every screen shows. Use + and - to go to a later or earlier day." });
    if (chosen) item("Return to today", "", "", { id: "today", act: () => setDate(today()), about: "Show the latest readings again." });
    const loaded = days.get(date); if (!loaded || loaded.loading && !loaded.ready) text("Reading the day...", "dim"); else if (loaded?.failed) text("This day's hourly readings could not be loaded.", "warn");
  };
  function reads(key, date) {
    const now = value(key, date);
    if (now === null) return;
    const usual = usualRange(insights?.series[key], date), state = standing(key, now, usual, date === today());
    const range = usual ? `${say(key, usual.low, false)} to ${say(key, usual.high, false)}` : "";
    item(specs[key].title, say(key, now), usual ? `${STATE[state]}, ${range}` : "", { id: key, tone: state === "above" || state === "below" ? "odd" : "", act: () => { metric = key; at = TABS.indexOf("History"); render(true); }, about: `${specs[key].subtitle}. Press Enter for every recorded day.` });
  }
  const group = (index, date) => { const before = lines.length; for (const key of groups[index].keys) reads(key, date); if (lines.length === before) text(date === today() ? "Nothing recorded yet today." : "Nothing recorded.", "dim"); };

  /* ---- Screens ---- */

  const SCREENS = {
    Main(date) {
      const own = days.get(date), live = !chosen, device = dashboard?.devices?.find(each => each.lastSyncTime) || dashboard?.devices?.[0];
      head("System Overview");
      item("Owner", "Sard");
      if (device) item("Tracker", device.deviceVersion || "Fitbit Air", [Number.isFinite(device.batteryLevel) && `battery ${device.batteryLevel}%`, device.lastSyncTime && `synced ${ago(device.lastSyncTime)}`].filter(Boolean).join(", "));
      gap();
      const row = item("System Time", nowText()); row.querySelector(".b-value").id = "biosClock"; dateItem();
      gap(); head(live ? "Today" : day(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
      if (live && heart) item("Heart rate", `${Math.round(heart.value)} bpm`, ago(heart.time)); else if (own?.heart?.length) item("Heart rate", `${Math.round(own.heart.reduce((sum, each) => sum + each[1], 0) / own.heart.length)} bpm`, "average for the day");
      const night = quality(date), slept = value("sleepDuration", date), series = seriesOn(date), ready = insights ? readiness(series, date) : null;
      if (slept !== null) item("Slept", duration(slept), night ? `sleep quality ${night.score}` : "");
      for (const key of ["steps", "distance", "activeEnergy", "activeMinutes", "restingHeart", "hrv"]) { const now = value(key, date); if (now !== null) item(specs[key].title, say(key, now)); }
      const moves = workoutsOn(date); item("Workouts", moves.length ? String(moves.length) : "None", moves.map(each => each.title).join(", "));
      if (ready) {
        gap(); head("Readiness"); item("Score", `${ready.score} of 100`, ready.label);
        for (const factor of ready.factors) item(specs[factor.key].title, say(factor.key, factor.value), `${factor.effect > 0 ? "+" : ""}${factor.effect} points`);
        text(`Starts at 70, in line with the last 30 days.${ready.date === date ? "" : ` From ${day(ready.date)}.`}`, "dim");
      }
      if (insights) { gap(); head("Summary"); text(dailySummary({ finished: !live, series, nights: insights.nights, workouts: insights.workouts, today: date, say, name: key => specs[key].title.toLowerCase() }).join(" ")); }
    },
    Heart(date) {
      const own = days.get(date); head("Heart"); dateItem(); gap(); group(0, date);
      if (own?.heart?.length) {
        const beats = own.heart, low = Math.min(...beats.map(each => each[2])), high = Math.max(...beats.map(each => each[3]));
        gap(); head("Heart Rate by Hour"); graph(`Heart rate through the day, from ${Math.round(low)} to ${Math.round(high)} beats a minute`, spread(beats, wide()), { low: 40, high: Math.max(130, Math.ceil(high / 10) * 10), rows: 8, marks: [60, 90, 120, 150] });
        item("Lowest", `${Math.round(low)} bpm`); item("Highest", `${Math.round(high)} bpm`); item("Average", `${Math.round(beats.reduce((sum, each) => sum + each[1], 0) / beats.length)} bpm`);
      }
      const zones = (insights?.heartZones || []).filter(each => each.date <= shiftDate(date, 1)).at(-1)?.zones;
      if (zones) { gap(); head("Heart Rate Zones"); for (const zone of zones) item(zone.type[0] + zone.type.slice(1).toLowerCase(), `${zone.min} to ${zone.max}`); }
      const effort = insights?.series.zoneMinutes?.find(each => each.date === date);
      if (effort) { gap(); head("Zone Minutes"); item("Fat burn", `${effort.fatBurn ?? 0} min`); item("Cardio", `${effort.cardio ?? 0} min`); item("Peak", `${effort.peak ?? 0} min`); }
    },
    Sleep(date) {
      const own = days.get(date), night = insights?.nights.find(each => each.date === date), stages = dashboard?.series.sleep?.find(each => each.date === date), score = quality(date);
      head("Sleep"); dateItem(); gap(); group(1, date);
      if (score) item("Sleep quality", `${score.score} of 100`, "this site's own estimate");
      if (night?.sessions.length) { gap(); head("The Night"); night.sessions.forEach(([from, to], index) => item(night.sessions.length > 1 ? `Stretch ${index + 1}` : "Asleep", `${clock(from)} to ${clock(to)}`, duration((to - from) / 60))); }
      else if (own?.sleep?.length) { gap(); head("The Night"); own.sleep.forEach(([from, to]) => item("Asleep", `${clock(from * 60)} to ${clock(to * 60)}`, duration(to - from))); }
      if (stages) { const most = stages.deep + stages.rem + stages.light + stages.awake || 1; gap(); head("Stages"); for (const [name, key] of [["Deep", "deep"], ["REM", "rem"], ["Light", "light"], ["Awake", "awake"]]) if (Number.isFinite(stages[key])) item(name, `${Math.round(stages[key])} min`, bar(stages[key] / most, 20)); }
      const nights = (insights?.nights || []).filter(each => each.date <= date && each.sessions.length), times = sleepTimes(nights.slice(-30));
      if (times) { gap(); head("Usual Times, 30 Nights"); item("Falls asleep", clock(times.bed.median)); item("Wakes", clock(times.wake.median)); }
      if (nights.length) { gap(); head("Recent Nights"); for (const each of nights.slice(-14).reverse()) { const row = item(day(each.date), duration(each.minutes / 60), bar(each.minutes / 600, 20), { id: `night${each.date}`, act: () => setDate(each.date), about: "Press Enter to show this day on every screen." }); row.classList.add("plain"); } }
    },
    Activity(date) {
      const own = days.get(date); head("Activity"); dateItem(); gap(); reads("steps", date); reads("distance", date); group(2, date);
      const split = insights?.series.activeMinutes?.find(each => each.date === date); if (split) for (const key of ["light", "moderate", "vigorous"]) if (Number.isFinite(split[key])) item(`  ${key[0].toUpperCase()}${key.slice(1)}`, `${split[key]} min`);
      if (own?.steps?.length) { const count = wide(), most = Math.max(...own.steps.map(each => each[1])), values = Array(count).fill(NaN); for (const [hour, each] of own.steps) if (each) for (let slot = Math.round(hour / 24 * count); slot < Math.round((hour + 1) / 24 * count); slot += 1) values[slot] = each; gap(); head("Steps by Hour"); graph(`Steps in each hour, at most ${fixed(most)}`, values, { high: Math.max(200, most), rows: 6, marks: [Math.max(200, most) * .99] }); }
      const moves = workoutsOn(date); gap(); head("Workouts This Day"); if (moves.length) for (const each of moves) item(each.title, each.minutes ? `${each.minutes} min` : "", each.note); else text("None recorded.", "dim");
      const past = (insights?.workouts || []).filter(each => each.date <= date), month = past.filter(each => each.date > shiftDate(date, -30));
      if (past.length) { gap(); head("Recent Workouts"); item("In 30 days", String(month.length), `${duration(month.reduce((sum, each) => sum + each.minutes, 0) / 60)} in total`); for (const each of past.slice(-12).reverse()) item(day(each.date), `${each.minutes} min`, `${each.title}${details(each)}`, { id: `w${each.start}`, act: () => setDate(each.date), about: "Press Enter to show this day on every screen." }).classList.add("plain"); }
    },
    Body(date) { head("Body"); dateItem(); gap(); group(3, date); const absent = groups.flatMap(each => each.keys).filter(key => insights && !(insights.series[key] || []).length); if (absent.length) { gap(); head("Not Recorded"); for (const key of absent) item(specs[key].title, "Not present"); } },
    History() {
      const list = ["steps", "distance", "workouts", ...groups.flatMap(each => each.keys)].filter(key => key === "workouts" || !insights || !insights.series[key] || insights.series[key].length), name = key => key === "workouts" ? "Workouts" : specs[key].title;
      if (!list.includes(metric)) metric = list[0];
      head("History"); item("Reading", name(metric), "", { id: "metric", turn: by => { metric = list[(list.indexOf(metric) + by + list.length) % list.length]; render(); }, about: "Use + and - to choose which reading is listed." });
      loadHistory(metric); const found = histories.get(metric); gap();
      if (found.loading) return text("Reading history...", "dim"); if (found.failed) return text("History could not be loaded.", "warn");
      const items = found.items.filter(each => Number.isFinite(each.value)); if (!items.length) return text("Nothing recorded.", "dim");
      const values = items.map(each => each.value), low = Math.min(...values), high = Math.max(...values), speak = (each, unit = true) => metric === "workouts" ? duration(each / 60) : say(metric, each, unit), floor = low > 0 && (high - low) / high < .5 ? low - (high - low) * .2 : Math.min(0, low);
      item("Days recorded", String(items.length), `since ${day(items[0].date, { month: "short", day: "numeric", year: "numeric" })}`); item("Average", speak(values.reduce((sum, each) => sum + each, 0) / values.length)); item("Lowest", speak(low)); item("Highest", speak(high)); gap();
      for (const each of [...items].reverse()) item(day(each.date, { month: "short", day: "2-digit", year: "numeric" }), speak(each.value, false), bar((each.value - floor) / (high - floor || 1), 20), { id: `d${each.date}`, act: () => setDate(each.date, 0), about: "Press Enter to open this day." }).classList.add("plain");
    },
    Trends() {
      head("Last 7 Days"); if (!insights) return text("Reading...", "dim");
      const recap = weekRecap(insights.series, insights.workouts, today()); text(`${day(recap.from)} to ${day(recap.to)}, against the 7 days before.`, "dim");
      for (const { key, now, before } of recap.rows) { const change = before ? Math.round((now - before) / before * 100) : 0; item(specs[key].title, say(key, now), `${change ? `${change > 0 ? "▲" : "▼"} ${Math.abs(change)}%` : "same"}, was ${say(key, before)}`); }
      item("Workouts", String(recap.workouts.now), `was ${recap.workouts.before}`);
      gap(); head("Best in 90 Days"); const names = { steps: "Most steps", sleepDuration: "Longest sleep", restingHeart: "Lowest resting heart", hrv: "Highest HRV" };
      for (const each of bests(insights.series, insights.workouts)) item(names[each.key] || "Longest workout", names[each.key] ? say(each.key, each.value) : `${each.value} min`, `${day(each.date)}${names[each.key] ? "" : `, ${each.title}`}`, { id: `best${each.key}`, act: () => setDate(each.date, 0), about: "Press Enter to open that day." });
      gap(); head("Patterns"); if (insights.connections.length) for (const each of insights.connections) { text(each.summary); text(`${each.strength}, ${each.samples} days compared.`, "dim"); } else text("No clear patterns yet.", "dim");
      if (insights.connections.length) text("Moving together does not show that one causes the other.", "dim");
    },
    Stars(date) {
      const start = startOf(date), moment = chosen ? start + DAY / 2 : Date.now(), sky = almanac(start, meridian(zone())), face = sky.face(chosen ? 12 : (Date.now() - start) / HOUR);
      head("Sky"); dateItem(); const rises = hour => hour === null ? "None" : clock(hour * 60);
      item("Sunrise", rises(sky.sunrise)); item("Sunset", rises(sky.sunset)); if (sky.sunrise !== null && sky.sunset !== null) item("Daylight", duration(sky.sunset - sky.sunrise)); item("Moonrise", rises(sky.moonrise)); item("Moonset", rises(sky.moonset)); item("Moon", phaseName(face), `${Math.round(face.lit * 100)}% lit`);
      gap(); head("Astrology"); item("Reading", READINGS[reading], "", { id: "reading", turn: by => { reading = (reading + by + READINGS.length) % READINGS.length; render(); }, about: "Use + and - to choose a reading. These are traditions, not predictions that have been shown to work." }); gap();
      const entry = (name, aside, words) => { text(`${name}${aside ? `  (${aside})` : ""}`, "lead"); text(words); }, event = each => entry(each.title, day(dateOf(each.at + zone()), { month: "short", day: "numeric", year: "numeric" }), each.text);
      if (reading === 0) {
        for (const { key, degrees, back } of skyAtMoment(moment)) item(BODIES[key].name, place(degrees), `${ordinal(houseOf(degrees) + 1)} house${back ? ", moving backward" : ""}`);
        gap(); head("Strongest Influences"); for (const each of transits(moment).slice(0, 9)) entry(`${BODIES[each.key].name} ${each.name} birth ${POINTS[each.point].name}`, each.off < .15 ? "exact" : each.building ? "building" : "fading", each.text);
        gap(); head("Next 7 Days"); for (const each of week(moment)) item(day(dateOf(each.at + zone())), `Moon in ${SIGNS[signOf(each.degrees)]}`, HOUSES[each.house]);
        gap(); head("Next 45 Days"); ahead(moment).forEach(event);
      } else if (reading === 1) {
        item("Rising", place(BIRTH.rising)); item("Midheaven", place(BIRTH.midheaven)); for (const [key, words] of Object.entries(PLANET_READINGS)) entry(`${BODIES[key].name} in ${place(BIRTH[key])}`, `${ordinal(houseOf(BIRTH[key]) + 1)} house`, words);
        gap(); head("Balance"); const parts = balance(); ELEMENTS.forEach((name, index) => { const share = Number(Array.isArray(parts) ? parts[index] : parts[name]); if (Number.isFinite(share)) item(name[0].toUpperCase() + name.slice(1), String(share), bar(share / 10, 10)); });
        gap(); head("Links Between Planets"); for (const each of links()) entry(`${POINTS[each.a].name} ${each.name} ${POINTS[each.b].name}`, "", each.text);
      } else if (reading === 2) {
        const { now } = yearLord(moment); text(`A year for the ${ordinal(now.house + 1)} house, ${HOUSES[now.house]}, in ${SIGNS[now.sign]}, with ${BODIES[now.ruler].name} in charge.`);
        for (const month of year(moment)) { gap(); head(new Date(month.at).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })); text(`Attention sits with ${HOUSES[month.first]}${month.turn && month.first !== month.second ? `, then with ${HOUSES[month.second]}` : ""}.`); month.events.forEach(event); }
      } else if (reading === 3) for (const each of chapters(moment)) { const named = when => new Date(when).toLocaleDateString(undefined, { month: "short", year: "numeric" }); entry(each.title, each.to - each.from > 45 * DAY ? `${named(each.from)} to ${named(each.to)}` : named(each.from), each.text); }
      else if (reading === 4) for (const area of AREAS) { head(area.title); text(area.basis, "dim"); area.text.forEach(words => text(words)); gap(); }
      else for (const [term, words] of GUIDE) entry(term, "", words);
    },
    Exit() {
      const connect = document.querySelector("#connectButton"), bluetooth = document.querySelector("#bluetoothButton"), href = connect.getAttribute("href");
      head("Exit Options"); item("Exit to Landscape", "", "", { id: "exit", act: leave, about: "Return to the landscape." });
      item("Load Latest Readings", "", document.querySelector("#syncText").textContent, { id: "refresh", act: () => { days.clear(); histories.clear(); loadDay(shown()); refresh(); }, about: "Ask Google Health for anything new." });
      item(bluetooth.textContent, "", "", { id: "bluetooth", act: () => bluetooth.click(), about: "Read heart rate straight from a nearby tracker." });
      if (href) item(connect.textContent, "", "", { id: "connect", act: () => { location.href = href; }, about: "Google account connection." }); else item("Access", connect.textContent);
      gap(); head("About"); text("Personal health readings from Sard's tracker, through Google Health."); item("Source code", "", "", { id: "source", act: () => window.open("https://github.com/sardistic/health", "_blank", "noopener"), about: "github.com/sardistic/health" }); item("sardistic.com", "", "", { id: "home", act: () => { location.href = "https://sardistic.com"; }, about: "Sard's website." });
      text("Typeface: IBM VGA 8x16 by VileR, int10h.org, CC BY-SA 4.0.", "dim");
    }
  };
  const quality = date => { const stages = insights?.nights.find(each => each.date === date); return nightQuality({ hours: value("sleepDuration", date) ?? (stages ? stages.minutes / 60 : null), efficiency: value("sleepEfficiency", date), deep: value("deepSleep", date), rem: value("remSleep", date) }); };
  const details = each => [Number.isFinite(each.heart) && `${each.heart} bpm`, each.miles >= .1 && `${fixed(each.miles, 1)} mi`, each.calories && `${fixed(each.calories)} kcal`].filter(Boolean).map(part => `, ${part}`).join("");
  const workoutsOn = date => { const own = (insights?.workouts || []).filter(each => each.date === date); return own.length ? own.map(each => ({ title: each.title, minutes: each.minutes, note: `${clock((Date.parse(each.start) - startOf(date)) / 60000)}${details(each)}` })) : (days.get(date)?.moves || []).map(each => ({ title: each.title, minutes: Math.round((each.to - each.from) * 60), note: clock(each.from * 60) })); };
  const ago = time => { const minutes = Math.max(0, Math.round((Date.now() - Date.parse(time)) / 60000)); return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.round(minutes / 60)} hours ago` : `${Math.round(minutes / 1440)} days ago`; };
  const nowText = () => { const wall = new Date(Date.now() + zone()); return `[${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}:${two(wall.getUTCSeconds())}]`; };

  /* ---- Drawing and keys ---- */

  const measure = () => { const probe = make("span", "", "0".repeat(20)); panel.append(probe); const each = probe.getBoundingClientRect().width / 20 || 8; probe.remove(); const style = getComputedStyle(panel); columns = Math.floor((panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / each); };
  function render(fresh = false) {
    if (!open) return;
    const held = panel.contains(document.activeElement) ? document.activeElement.closest("[data-item]")?.dataset.item : null, down = panel.scrollTop;
    lines = []; measure(); SCREENS[TABS[at]](shown()); panel.replaceChildren(...lines);
    tabs.forEach((tab, index) => { tab.setAttribute("aria-selected", index === at); tab.tabIndex = index === at ? 0 : -1; });
    const items = choices(); if (items[0]) items[0].tabIndex = 0; else panel.tabIndex = 0;
    panel.scrollTop = fresh ? 0 : down; const again = !fresh && held && items.find(each => each.dataset.item === held); if (again) again.focus({ preventScroll: true }); else if (held) (items[0] || tabs[at]).focus({ preventScroll: true });
    if (!held) explain(null);
    foot.textContent = chosen ? `Showing ${day(chosen, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}` : `Sard's health · ${document.querySelector("#syncText").textContent}`;
  }
  const choices = () => [...panel.querySelectorAll("[data-item]")];
  const explain = row => { help.textContent = row?.about || { Main: "Sard's readings at a glance.", Heart: "Readings against the usual range of the 30 days before.", Sleep: "Last night, its stages, and the nights before.", Activity: "Movement, steps by hour and workouts.", Body: "Recorded measurements.", History: "Every recorded day of one reading.", Trends: "This week, best days, and readings that move together.", Stars: "The sky that day, and Sard's birth chart.", Exit: "Leave setup, or load the latest readings." }[TABS[at]]; };
  panel.addEventListener("focusin", event => explain(event.target.closest("[data-item]")));
  function choose(index, focus = true) { at = (index + TABS.length) % TABS.length; render(true); tabs[at].scrollIntoView({ block: "nearest", inline: "center" }); if (focus) tabs[at].focus({ preventScroll: true }); if (TABS[at] !== "Exit") loadDay(shown()); }
  document.addEventListener("keydown", event => {
    if (!open || event.ctrlKey || event.altKey || event.metaKey) return;
    const row = event.target.closest?.("#bios [data-item]"), items = choices(), spot = items.indexOf(row), { key } = event;
    if (event.target.closest?.("#biosToggle") && (key === "Enter" || key === " ")) return;
    if (key === "ArrowRight" || key === "ArrowLeft") choose(at + (key === "ArrowRight" ? 1 : -1));
    else if (key === "ArrowDown" || key === "ArrowUp") {
      const next = items[row ? spot + (key === "ArrowDown" ? 1 : -1) : key === "ArrowDown" ? 0 : items.length - 1], view = panel.getBoundingClientRect(), box = next?.getBoundingClientRect(), step = panel.clientHeight * .3;
      /* Long stretches of plain text scroll past before the next item is taken. */
      if (!next || box.top > view.bottom + step || box.bottom < view.top - step) panel.scrollBy(0, key === "ArrowDown" ? step : -step);
      if (next && !(box.top > view.bottom + step || box.bottom < view.top - step)) next.focus(); else if (!next && key === "ArrowUp" && spot === 0) tabs[at].focus();
    } else if (["+", "=", "-", "_"].includes(key)) (row?.turn || items.find(each => each.turn)?.turn)?.(key === "+" || key === "=" ? 1 : -1);
    else if ((key === "Enter" || key === " ") && row) { if (row.act) row.act(); else if (key === "Enter") row.turn(1); }
    else if (key === "Enter" && event.target.closest?.("#bios [role=tab]")) items[0]?.focus();
    else if (key === "PageDown" || key === "PageUp") panel.scrollBy(0, (key === "PageDown" ? .9 : -.9) * panel.clientHeight);
    else if (key === "Home" || key === "End") panel.scrollTo(0, key === "Home" ? 0 : panel.scrollHeight);
    else if (key === "F10") leave();
    else if (key === "Escape") choose(TABS.length - 1);
    else return;
    event.preventDefault();
  });
  let resized = 0;
  addEventListener("resize", () => { clearTimeout(resized); resized = setTimeout(() => render(), 150); });
  setInterval(() => {
    if (!open || document.hidden) return;
    const face = document.querySelector("#biosClock"); if (face) face.textContent = nowText();
    const now = Math.floor(Date.now() / 60000); if (now !== minute) { minute = now; if (!chosen) loadDay(shown()); }
  }, 1000);

  return {
    /* While shown, the rest of the page is hidden; `date` is the day the landscape was on, null for the present. */
    show(next, date = null) { open = next; root.hidden = !next; if (next) { chosen = date; loadDay(shown()); render(true); document.fonts?.ready.then(() => render()); } },
    setDashboard(data) { dashboard = data; render(); },
    setInsights(data) { insights = data; render(); },
    setHeart(items) { const last = items.reduce((newest, each) => !newest || Date.parse(each.time) > Date.parse(newest.time) ? each : newest, null); if (last && last.time !== heart?.time) { heart = last; if (TABS[at] === "Main" && !chosen) render(); } },
    get date() { return chosen; }
  };
}
