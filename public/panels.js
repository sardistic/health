import { CUMULATIVE, bests, dailySummary, matchedPairs, metricKind, readiness, sleepTimes, standing, usualRange, valueOn, weekRecap } from "/analysis.js?v=2";

const $ = selector => document.querySelector(selector);
const DAY = 86400000;
const NAMES = { sleepDuration: "sleep", hrv: "HRV", restingHeart: "resting heart rate", respiratory: "breathing rate", spo2: "blood oxygen", temperature: "skin temperature", steps: "steps" };
const STANDING = { above: "Above usual", below: "Below usual", usual: "Usual", pending: "So far today" };
const CALENDAR_METRICS = ["steps", "sleepDuration", "restingHeart", "hrv", "activeMinutes"];

const escape = text => String(text).replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);
const dateLabel = (date, options = { month: "short", day: "numeric" }) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
const fixed = (value, digits) => Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const clock = minutes => new Date(Date.UTC(2020, 0, 2, 0, Math.round(minutes))).toLocaleTimeString(undefined, { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
const duration = hours => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`; };

export function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// One tooltip for every mark that carries data-tip ("value|detail").
export function initTips() {
  const tip = document.createElement("div");
  tip.className = "mark-tip";
  tip.hidden = true;
  document.body.append(tip);
  document.addEventListener("pointermove", event => {
    const mark = event.target.closest?.("[data-tip]");
    tip.hidden = !mark;
    if (!mark) return;
    const [value, detail] = mark.dataset.tip.split("|");
    const strong = document.createElement("strong"), span = document.createElement("span");
    strong.textContent = value;
    span.textContent = detail || "";
    tip.replaceChildren(strong, span);
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, event.clientX - tip.offsetWidth / 2))}px`;
    tip.style.top = `${event.clientY - tip.offsetHeight - 14 < 8 ? event.clientY + 18 : event.clientY - tip.offsetHeight - 14}px`;
  });
}

// Sparkline with the usual range shaded behind it.
export function rangeSpark(values, usual, width = 100, height = 30) {
  if (!values.length) return "";
  const low = Math.min(...values, usual?.low ?? Infinity), high = Math.max(...values, usual?.high ?? -Infinity), span = high - low || 1;
  const y = value => 3 + (high - value) / span * (height - 6);
  const band = usual ? `<rect class="usual-band" x="0" y="${y(usual.high)}" width="${width}" height="${Math.max(1, y(usual.low) - y(usual.high))}"/>` : "";
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${band}<path d="${values.map((value, index) => `${index ? "L" : "M"}${index / Math.max(values.length - 1, 1) * width},${y(value)}`).join("")}"/></svg>`;
}

export function initPanels({ specs, timeline }) {
  let data = null, viewed = null, calendarMetric = "steps", calendarItems = null, calendarStarted = false, calendarRequest = 0;

  const amount = (key, value) => {
    const { digits, signed } = specs[key], text = fixed(Math.abs(value), digits);
    return `${value < 0 && Number(value.toFixed(digits)) !== 0 ? "−" : signed && Number(value.toFixed(digits)) > 0 ? "+" : ""}${text}`;
  };
  const say = (key, value, unit = true) => key === "sleepDuration" ? duration(value) : `${amount(key, value)}${unit ? `${specs[key].unit === "%" ? "" : " "}${specs[key].unit}` : ""}`;
  const usualText = (key, usual) => `${say(key, usual.low, false)}–${say(key, usual.high, false)}`;

  // Days older than the loaded 90 still have their own readings, just no usual range.
  function seriesOn(date) {
    const daily = viewed?.date === date ? viewed.daily || {} : {}, series = { ...data?.series };
    for (const key of Object.keys(daily)) if (Number.isFinite(daily[key]) && valueOn(series[key], date) === null) series[key] = [...(series[key] || []), { date, value: daily[key] }].sort((left, right) => left.date.localeCompare(right.date));
    return series;
  }

  // Where the latest reading, or the one on `date`, sits against the 30 days before it.
  function status(key, date = null) {
    const items = ((date ? seriesOn(date) : data?.series || {})[key] || []).filter(item => Number.isFinite(item.value) && (!date || item.date <= date));
    if (date && items.at(-1)?.date !== date) return null;
    const latest = items.at(-1);
    if (!latest) return null;
    const usual = usualRange(items, latest.date);
    const state = standing(key, latest.value, usual, latest.date === localToday());
    return { latest, usual, state, label: STANDING[state] || "Learning", range: usual ? `${state === "above" || state === "below" ? "" : state === "pending" ? "Full day " : ""}${usualText(key, usual)}` : `${items.length} ${items.length === 1 ? "day" : "days"} so far` };
  }

  function renderOverview() {
    const today = viewed?.date || localToday(), series = viewed ? seriesOn(today) : data.series, result = readiness(series, today);
    const sentences = dailySummary({ finished: Boolean(viewed), series, nights: data.nights, workouts: data.workouts, today, say, name: key => NAMES[key] || specs[key].title.toLowerCase() });
    $("#daySummary").textContent = sentences.join(" ");
    $("#readinessScore").textContent = result ? result.score : "--";
    $("#readinessRing").style.setProperty("--score", result?.score ?? 0);
    $("#readinessLabel").textContent = result ? result.label : "Not enough data yet";
    $("#readinessReasons").innerHTML = result ? result.factors.map(factor => `<li><span>${escape(specs[factor.key].title)}</span><strong>${say(factor.key, factor.value)}</strong><small>${STANDING[factor.standing]} · ${usualText(factor.key, factor.usual)}</small><b title="Effect on readiness">${factor.effect > 0 ? "+" : factor.effect < 0 ? "−" : "±"}${Math.abs(factor.effect)}</b></li>`).join("") : "";
    $("#readinessBasis").textContent = result ? `Starts at 70, which means in line with the last 30 days.${result.date === today ? "" : ` Based on ${dateLabel(result.date)}; ${viewed ? "that day had too few readings" : "today hasn't synced yet"}.`}` : "Readiness needs a week of sleep and heart readings.";
    const lead = result && [...result.factors].sort((left, right) => left.effect - right.effect)[0];
    $("#recoveryMessage").textContent = !result ? "Recovery signals appear once there is a baseline to compare with."
      : lead.effect < -2 ? `${specs[lead.key].title} ${viewed ? "held" : "is holding"} recovery back most: ${say(lead.key, lead.value)}, against a usual ${usualText(lead.key, lead.usual)}.`
        : viewed ? "Nothing pulled recovery below normal." : "Nothing is pulling recovery below normal.";
  }

  function renderCards() {
    for (const [key, chip, sub] of [["sleepDuration", "#sleepTrend", "#sleepSub"], ["steps", "#stepsTrend", "#stepsSub"]]) {
      const current = status(key, viewed?.date);
      $(chip).textContent = current?.label || "—";
      if (!current) { if (viewed) $(sub).textContent = viewed.loading ? "Loading" : `Nothing recorded on ${dateLabel(viewed.date)}`; continue; }
      if (key === "steps") $(sub).textContent = current.usual ? `Typical full day ${say(key, current.usual.median, false)} · goal 10,000` : "of 10,000 goal";
      else {
        const stretches = data.nights?.find(night => night.date === current.latest.date)?.sessions.length || 1;
        const when = current.latest.date === localToday() ? "Last night" : dateLabel(current.latest.date);
        $(sub).textContent = `${when}${stretches > 1 ? `, ${stretches} stretches` : ""}${current.usual ? ` · Usual ${current.range}` : ""}`;
      }
    }
    for (const [name, key] of [["hrv", "hrv"], ["spo2", "spo2"], ["resp", "respiratory"]]) {
      const current = status(key, viewed?.date);
      if (!current) { if (viewed) { $(`#${name}Chart`).innerHTML = ""; $(`#${name}Usual`).textContent = "Not recorded"; } continue; }
      $(`#${name}Chart`).innerHTML = rangeSpark((viewed ? seriesOn(viewed.date) : data.series)[key].filter(item => !viewed || item.date <= viewed.date).slice(-14).map(item => item.value), current.usual);
      $(`#${name}Usual`).textContent = current.usual ? `${current.label} · ${usualText(key, current.usual)}` : current.range;
    }
  }

  function renderRecap() {
    const recap = weekRecap(data.series, data.workouts, localToday());
    $("#recapDates").textContent = `${dateLabel(recap.from)} – ${dateLabel(recap.to)}, against the 7 days before`;
    const row = (title, now, before, change) => `<tr><th scope="row">${escape(title)}</th><td>${now}</td><td>${before}</td><td>${change}</td></tr>`;
    const arrow = delta => delta > 0 ? "▲" : delta < 0 ? "▼" : "";
    const rows = recap.rows.map(({ key, now, before }) => {
      const delta = now - before, percent = before ? Math.round(delta / before * 100) : 0;
      return row(specs[key].title, say(key, now), say(key, before), percent ? `${arrow(delta)} ${Math.abs(percent)}%` : "Same");
    });
    const { now, before } = recap.workouts;
    if (data.workouts?.length) rows.push(row("Workouts", now, before, now === before ? "Same" : `${arrow(now - before)} ${Math.abs(now - before)}`));
    $("#recapRows").innerHTML = rows.join("") || '<tr><td colspan="4">Two weeks of data are needed for a comparison.</td></tr>';
  }

  function renderBests() {
    const titles = { steps: "Most steps", sleepDuration: "Longest sleep", restingHeart: "Lowest resting heart rate", hrv: "Highest HRV" };
    $("#bestsList").innerHTML = bests(data.series, data.workouts).map(item => `<li><button type="button" data-open-day="${item.date}"><span>${escape(titles[item.key] || `Longest workout (${item.title})`)}</span><strong>${item.key === "workout" ? `${item.value} min` : say(item.key, item.value)}</strong><small>${dateLabel(item.date)}</small></button></li>`).join("") || "<li>Bests appear after a week of data.</li>";
  }

  function renderWorkouts() {
    const workouts = data.workouts || [];
    const cutoff = new Date(Date.parse(`${localToday()}T00:00:00Z`) - 30 * DAY).toISOString().slice(0, 10);
    const recent = workouts.filter(item => item.date > cutoff);
    $("#workoutTotal").textContent = recent.length ? `${recent.length} in 30 days, ${duration(recent.reduce((sum, item) => sum + item.minutes, 0) / 60)} total` : "None in the last 30 days";
    $("#workoutList").innerHTML = workouts.slice(-6).reverse().map(item => {
      const details = [Number.isFinite(item.heart) && `${item.heart} bpm`, item.miles >= .1 && `${fixed(item.miles, 1)} mi`, item.calories && `${fixed(item.calories, 0)} kcal`].filter(Boolean).join(" · ");
      return `<li><button type="button" data-open-day="${item.date}"><span>${escape(item.title)}</span><strong>${item.minutes} min</strong><small>${dateLabel(item.date, { weekday: "short", month: "short", day: "numeric" })}</small><small>${details}</small></button></li>`;
    }).join("") || '<li class="panel-empty">No workouts recorded in the last 90 days.</li>';
  }

  function renderSchedule() {
    const host = $("#sleepSchedule"), width = host.clientWidth;
    const nights = (data?.nights || []).filter(night => night.sessions.length);
    const shown = nights.slice(-14);
    if (!shown.length) { host.innerHTML = '<p class="panel-empty">No nights recorded yet.</p>'; return; }
    if (!width) return;
    const times = sleepTimes(nights.slice(-30));
    $("#sleepAverage").textContent = `${duration(shown.reduce((sum, night) => sum + night.minutes, 0) / shown.length / 60)} avg`;
    $("#sleepPattern").textContent = times ? `Over the last ${Math.min(30, nights.length)} nights, sleep usually began around ${clock(times.bed.median)} and ended around ${clock(times.wake.median)}. Most bedtimes fell between ${clock(times.bed.early)} and ${clock(times.bed.late)}.` : "";
    const starts = shown.map(night => night.sessions[0][0]), ends = shown.map(night => Math.max(...night.sessions.map(session => session[1])));
    const low = Math.floor(Math.min(...starts) / 120) * 120, high = Math.ceil(Math.max(...ends) / 120) * 120;
    const left = width < 480 ? 50 : 84, right = 58, top = 6, row = 21, base = top + shown.length * row, height = base + 24;
    const x = minutes => left + (minutes - low) / (high - low) * (width - left - right);
    const step = [120, 240, 360, 480].find(size => (high - low) / size * 58 <= width - left - right) || 480;
    const marks = [];
    for (let time = Math.ceil(low / step) * step; time <= high; time += step) marks.push(time);
    const grid = marks.map(time => `<line class="grid" x1="${x(time)}" x2="${x(time)}" y1="${top}" y2="${base}"/><text x="${x(time)}" y="${height - 6}" text-anchor="middle">${new Date(Date.UTC(2020, 0, 2, 0, time)).toLocaleTimeString(undefined, { timeZone: "UTC", hour: "numeric" })}</text>`).join("");
    const rows = shown.map((night, index) => {
      const y = top + index * row, text = dateLabel(night.date, width < 480 ? { month: "numeric", day: "numeric" } : { weekday: "short", month: "short", day: "numeric" });
      const detail = night.sessions.map(([from, to]) => `${clock(from)}–${clock(to)}`).join(", ");
      const first = night.sessions[0][0], final = Math.max(...night.sessions.map(session => session[1]));
      return `<g data-open-day="${night.date}" data-tip="${duration(night.minutes / 60)} asleep|${escape(`${text} · ${detail}`)}"><rect class="hit" x="0" y="${y}" width="${width}" height="${row}"/><text x="0" y="${y + 14}">${text}</text>${night.sessions.length > 1 ? `<line class="awake" x1="${x(first)}" x2="${x(final)}" y1="${y + row / 2}" y2="${y + row / 2}"/>` : ""}${night.sessions.map(([from, to]) => `<rect class="night" x="${x(from)}" y="${y + 4}" width="${Math.max(2, x(to) - x(from))}" height="${row - 8}"/>`).join("")}<text class="value" x="${width}" y="${y + 14}" text-anchor="end">${duration(night.minutes / 60)}</text></g>`;
    }).join("");
    host.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="Sleep times for the last ${shown.length} nights">${grid}${rows}</svg>`;
  }

  async function loadCalendar() {
    const id = ++calendarRequest, host = $("#calendarGrid");
    host.classList.add("loading");
    try {
      $("#calendarPanel").dataset.kind = metricKind(calendarMetric);
      const items = await timeline.load(calendarMetric);
      if (id !== calendarRequest) return;
      calendarItems = items;
      renderCalendar(true);
    } catch (error) {
      if (id !== calendarRequest) return;
      const message = document.createElement("p");
      message.className = "panel-empty";
      message.textContent = error.message;
      host.replaceChildren(message);
    } finally {
      if (id === calendarRequest) host.classList.remove("loading");
    }
  }

  function renderCalendar(toEnd = false) {
    const host = $("#calendarGrid");
    if (!calendarItems) return;
    if (!calendarItems.length) { host.innerHTML = '<p class="panel-empty">No history recorded for this metric.</p>'; return; }
        const end = Math.round(Date.parse(`${localToday()}T00:00:00Z`) / DAY), weekday = day => (day + 4) % 7;
    const first = calendarItems[0].day - weekday(calendarItems[0].day), weeks = Math.floor((end - first) / 7) + 1;
    const gap = 3, left = 32, top = 20, cell = Math.max(17, Math.min(29, Math.floor((host.clientWidth - left) / weeks) - gap)), pitch = cell + gap;
    const values = new Map(calendarItems.map(item => [item.day, item.value]));
    const sorted = calendarItems.map(item => item.value).sort((a, b) => a - b);
    const cuts = [.2, .4, .6, .8].map(share => sorted[Math.floor((sorted.length - 1) * share)]);
    const level = value => cuts.filter(cut => value > cut).length + 1;
    const cells = [], months = [];
    let lastLabel = -99;
    for (let day = first; day <= end; day += 1) {
      const column = Math.floor((day - first) / 7), date = new Date(day * DAY), key = date.toISOString().slice(0, 10), value = values.get(day);
      if (date.getUTCDate() === 1 && column - lastLabel > 2) { months.push(`<text x="${left + column * pitch}" y="12">${date.toLocaleDateString(undefined, { timeZone: "UTC", month: "short", ...(date.getUTCMonth() ? {} : { year: "numeric" }) })}</text>`); lastLabel = column; }
      const known = value !== undefined;
      cells.push(`<rect class="${known ? `level-${level(value)}` : "empty"}" ${known ? `data-open-day="${key}"` : ""} data-tip="${known ? say(calendarMetric, value) : "No data"}|${dateLabel(key, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}" x="${left + column * pitch}" y="${top + weekday(day) * pitch}" width="${cell}" height="${cell}"/>`);
    }
    const width = left + (Math.floor((end - first) / 7) + 1) * pitch, height = top + 7 * pitch;
    host.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="${escape(specs[calendarMetric].title)} for every recorded day. Use the Timeline date picker to open a day by keyboard.">${months.join("")}${["Mon", "Wed", "Fri"].map((name, index) => `<text x="0" y="${top + (index * 2 + 1) * pitch + cell / 2 + 4}">${name}</text>`).join("")}${cells.join("")}</svg>`;
    $("#calendarScale").innerHTML = `<span>${say(calendarMetric, sorted[0])}</span>${[1, 2, 3, 4, 5].map(step => `<i class="level-${step}"></i>`).join("")}<span>${say(calendarMetric, sorted.at(-1))}</span>`;
    if (toEnd) host.scrollLeft = host.scrollWidth;
  }

  const lower = label => /^[A-Z]{2}/.test(label) ? label : label[0].toLowerCase() + label.slice(1);

  function connectionPlot(connection) {
    const pairs = matchedPairs(data.series[connection.leftKey], data.series[connection.rightKey], connection.lag);
    const bounds = list => { const low = Math.min(...list), high = Math.max(...list), pad = (high - low) * .06 || 1; return [low - pad, high + pad]; };
    const [x0, x1] = bounds(pairs.map(pair => pair.x)), [y0, y1] = bounds(pairs.map(pair => pair.y));
    const width = 300, height = 150, x = value => (value - x0) / (x1 - x0) * width, y = value => height - (value - y0) / (y1 - y0) * height;
    const mx = pairs.reduce((sum, pair) => sum + pair.x, 0) / pairs.length, my = pairs.reduce((sum, pair) => sum + pair.y, 0) / pairs.length;
    const slope = pairs.reduce((sum, pair) => sum + (pair.x - mx) * (pair.y - my), 0) / (pairs.reduce((sum, pair) => sum + (pair.x - mx) ** 2, 0) || 1);
    const dots = pairs.map(pair => `<circle cx="${x(pair.x)}" cy="${y(pair.y)}" r="4"/><circle class="hit" cx="${x(pair.x)}" cy="${y(pair.y)}" r="9" data-open-day="${pair.date}" data-tip="${say(connection.leftKey, pair.x)}, then ${say(connection.rightKey, pair.y)}|${dateLabel(pair.date, { month: "short", day: "numeric", year: "numeric" })}"/>`).join("");
    const axis = (key, low, high) => `<span>${say(key, low, false)}</span><b>${escape(specs[key].title)}${specs[key].unit && key !== "sleepDuration" ? ` (${specs[key].unit})` : ""}</b><span>${say(key, high, false)}</span>`;
    const actual = key => { const list = pairs.map(pair => pair[key]); return [Math.min(...list), Math.max(...list)]; };
    return `<div class="scatter"><div class="scatter-y">${axis(connection.rightKey, ...actual("y").reverse())}</div><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(connection.summary)}"><line class="fit" x1="0" x2="${width}" y1="${y(my + slope * (x0 - mx))}" y2="${y(my + slope * (x1 - mx))}"/>${dots}</svg><div class="scatter-x">${axis(connection.leftKey, ...actual("x"))}</div></div>`;
  }

  function renderConnections() {
    $("#connectionsGrid").innerHTML = data.connections.length ? data.connections.map(connection => `
      <article class="connection-card ${connection.tentative ? "tentative" : ""}">
        <h3>${escape(`More ${lower(connection.leftLabel)}, ${connection.score > 0 ? "higher" : "lower"} ${connection.rightLabel}`)}</h3>
        <p>${escape(connection.strength)} link (r ${connection.score > 0 ? "+" : "−"}${Math.abs(connection.score).toFixed(2)}) across ${connection.samples} ${connection.lag ? "day pairs" : "days"}.</p>
        ${connectionPlot(connection)}
      </article>`).join("") : '<div class="signal-loading">No pattern stands out from day-to-day noise right now.</div>';
  }

  document.addEventListener("click", event => {
    const target = event.target.closest?.("[data-open-day]");
    if (!target) return;
    event.stopPropagation();
    timeline.open(target.dataset.openDay);
  });
  $("#calendarMetric").replaceChildren(...CALENDAR_METRICS.map(key => new Option(specs[key].title, key)));
  $("#calendarMetric").addEventListener("change", event => { calendarMetric = event.target.value; loadCalendar(); });
  new IntersectionObserver((entries, observer) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    calendarStarted = true;
    loadCalendar();
  }, { rootMargin: "300px" }).observe($("#calendarGrid"));
  let lastWidth = 0;
  new ResizeObserver(() => {
    const width = $("#sleepSchedule").clientWidth;
    if (width === lastWidth) return;
    lastWidth = width;
    if (data) renderSchedule();
    renderCalendar(true);
  }).observe($("#sleepSchedule"));

  return {
    status,
    say,
    /* Points the sections beside the landscape at a past day; null returns to the latest. */
    showDay(next) { viewed = next; if (data) { renderOverview(); renderCards(); } },
    render(next) {
      data = next;
      renderOverview();
      renderCards();
      renderRecap();
      renderBests();
      renderWorkouts();
      renderSchedule();
      renderConnections();
    },
    unavailable() {
      if (data) return;
      $("#daySummary").textContent = "Today's summary couldn't be loaded. Try refreshing in a minute.";
      $("#readinessLabel").textContent = "Unavailable";
      $("#recapRows").innerHTML = '<tr><td colspan="4">Unavailable right now.</td></tr>';
      for (const selector of ["#sleepSchedule", "#workoutList", "#bestsList"]) $(selector).innerHTML = '<p class="panel-empty">Unavailable right now.</p>';
    },
    refresh() { if (calendarStarted) loadCalendar(); }
  };
}
