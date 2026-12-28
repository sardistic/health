# Architecture decisions

## 2026-08-22 — Public beta deployment

- Build production from the public repository's `main` branch using the checked-in Dockerfile.
- Run the application as an unprivileged user with a read-only root filesystem, dropped Linux capabilities, and no directly published host port.
- Keep OAuth credentials and production environment configuration outside the repository.
- Keep Google access and refresh tokens in server memory for the beta. A process restart intentionally signs users out rather than persisting health credentials to disk.
- Use reconciled raw Google Health heart-rate samples for cloud mode and the standard Bluetooth LE Heart Rate Service for optional device-direct mode.
- Treat Google cloud freshness and device measurement time as separate concepts in the interface.

## 2026-08-22 — Public owner dashboard

- Serve the owner's complete dashboard metrics to unauthenticated visitors when `PUBLIC_DASHBOARD=true`; keep demo data disabled while that public mode is waiting for owner setup.
- Persist only the OAuth refresh token and stable Google subject needed to maintain the public feed. Encrypt the persisted record with AES-256-GCM using a deployment-only key and never expose Google identity or OAuth credentials through public API responses.
- Let the first successful Google OAuth connection claim the public feed, and accept later replacements only from the same stable Google account subject.
- Cache full-dashboard reads for 60 seconds and current heart-rate reads for 10 seconds. Cache 1/6/24-hour physical-time heart rollups for 15 seconds, and cache the denser 73-hour/7-day/30-day heart rollups for 5 minutes so public traffic does not multiply Google Health API calls.
- Render heart history from physical-time rollups at 1-minute (1h), 5-minute (6h), 15-minute (24h), 30-minute (73h), 1-hour (7d), and 3-hour (30d) granularity. Split physical heart-rate ranges into at most 14-day Google Health requests and merge them; retain daily heart aggregates for the 90-day view.

## 2026-08-22 — Windscape ambient theme

- Reuse the locally authored Wind over the Foothills canvas and terrain plate as a fixed ambient layer behind Health.
- Pin the canvas time to the visitor's local wall clock and pause its accelerated clock; keep autonomous weather animation active.
- Expose the scene's daylight, night, golden-hour, weather, and sky values as CSS custom properties so dashboard surfaces respond to the same atmospheric model while preserving readable contrast.
- Treat Windscape as decorative and subordinate to foreground media: stop its render loop whenever the Health window is hidden or unfocused, cap focused animation at 12 FPS (8 FPS on modest/mobile hardware), and keep health-data polling independent of canvas activity.

## 2026-08-27 — Signal Atlas and matched-day connections

- Load the comprehensive 7/30/90-day metrics view through a separate `/api/insights` endpoint so the core dashboard and live heart feed remain responsive.
- Query every useful quantitative data type covered by the existing activity, sleep, and health-measurement read-only scopes; do not silently expand OAuth access into nutrition, reproductive health, ECG, or irregular-rhythm data.
- Hide unsupported or unsynced metric cards while reporting how many supported signals have data, since availability varies by device, account, and logging behavior.
- Cache public insight responses for five minutes and tolerate individual Google Health request failures without dropping the full atlas.
- Rank only predefined, interpretable matched-day relationships with at least five overlapping observations. Present Pearson correlation as association rather than causation or medical guidance.
- Score both same-day and one-day-lagged pairs so that training load can be related to the following day's recovery, and rank the eight strongest. Lagged pairs are labelled "next day" so the direction of the comparison stays explicit.
- Label any pair backed by fewer than eight observations "Tentative" and say so in its summary, rather than calling a high coefficient on five or six points "Strong". Early accounts have only days of device history, so an unqualified strength label would overstate the evidence.
- Keep total energy only for days on which some device actually recorded something. Google Health derives total calories from basal metabolic rate whenever a day has no device data, so the series otherwise runs back before the tracker was owned - roughly 1,837 kcal drifting about +0.06/day - and presents profile arithmetic as measured history. Every other metric already self-limits to real readings.
- Show a short-term trend on each atlas card by comparing the most recent readings against the equal-length period before them, using absolute change for baseline-relative signals where a percentage would be meaningless.

## 2026-12-26 — Recover from rejected Google tokens

- Treat Google's 401 as authoritative even when the stored access token has not reached its recorded expiry: refresh once and retry, and if that also fails, answer `needsConnection` instead of an empty live dashboard. Never cache a rejected response.
- Offer "Connect Google" whenever `needsConnection` is set, including to signed-out visitors, because the owner has no session at that point. The stable-subject check still prevents another account from claiming the public feed.
- Hold off for five minutes after a rejection, then try the stored grant again, so a temporary Google fault does not require a new sign-in.

## 2026-12-26 — Full-history timeline

- Load one metric's entire daily history at a time through `/api/timeline`, and a single day's detail through `/api/moment`, so neither the dashboard nor the atlas waits on years of data.
- Find the start of history by walking back a year at a time and stopping after two empty years (never before 2014). Heart rate, active minutes, and total energy accept only 14-day requests, so begin those at the first day with steps, resting heart rate, or sleep.
- The browser sends midnight-to-midnight bounds because only it knows the viewer's time zone. The server validates them and limits uncached public lookups to 60 per minute to protect the owner's Google quota.
- Cache timelines for 30 minutes, settled days for an hour, and the last two days for a minute, with a 400-entry ceiling.
- Follow the existing public-dashboard rule: with `PUBLIC_DASHBOARD=true`, visitors can browse the full history and any day's 5-minute heart rate, sleep times, and exercises.

## 2026-12-26 — Personal baselines and page redesign

- Merge sleep sessions that share a date inside `normalizeSleep`, so every total, average, and correlation counts a broken night once. Bedtimes use the tracker's UTC offset.
- Define "usual" as the middle 80% of the previous 30 days, excluding the day being judged, and require seven readings. Do not call cumulative metrics "below usual" on an unfinished day.
- Score readiness against the person's own baseline: 70 means like the last 30 days, and each signal shows its effect. This replaces fixed population-style thresholds. It is a comparison with oneself, not a medical judgement.
- Keep these calculations in `public/analysis.js`, free of DOM access, because the browser knows the viewer's date and Node can test them.
- Show at most three connections, drop steps against total energy as near-certain, keep one version of each pair, and omit pairs below roughly two standard errors. This supersedes ranking the eight strongest.
- Color signals by group (heart, sleep, activity, body) instead of one color per metric. The three hues passed the color-vision check with group headings as labels.
- On phones, hide the vital-signals panel because the same signals appear in the atlas.
- Write the page for visitors reading about the owner: third person, no "you" or "your", no guessed pronouns, and no advice aimed at the reader.
- Use square corners throughout; only true circles are round.
- Call the owner "Sard" in the page title, heading, and summary.
- Keep the pixel landscape, with its toggle, in any redesign. Serve it as WebP (`windswept-foothills.webp`, same pixel size as the PNG master, because scene geometry is measured from it) and download it only when the background is on.
- Send a weak ETag on static files so an unchanged file costs a 304 on later visits.

## 2026-12-26 — The landscape is the page

- The first screen is only the pixel landscape: no header. Controls live in the first section below it. When Google needs a new sign-in, a "Connect Google" tag appears in the scene.
- Each element shows one metric: ridgeline = heart rate, midnight to now (paler range = yesterday); stars = hours asleep; flowers = steps per hour; pines = workouts; campfire = active energy; river glints = HRV against usual; valley mist = breathing rate; cabin window = resting heart rate; clouds = readiness; sun or moon = current time. Every element carries a tag that links to its section.
- Light follows the current time across the whole scene; each past hour keeps a little of its own light. Day length is approximated at 40° north so the page does not reveal a location.
- The scene uses the tracker's UTC offset, so visitors elsewhere see Sard's day.
- Scrolling moves the camera back over a ground plane made from the original painting. Text scrolls normally and stays readable; it passes behind the horizon.
- `public/landscape.js` replaces `windscape.js` and `theme-cycle.js`, which are no longer loaded.
- One typeface, Archivo (OFL), self-hosted because the CSP allows only same-origin fonts.
- Below the landscape: no boxes, only space and thin rules. Chart colour follows the metric: heart coral, sleep violet, activity gold (`metricKind`), matching the scene. The three pass the colour-vision check on the page background.

## 2026-12-26 — A sundial moves the landscape through time

- The dial sits top right, noon up, morning left, evening right. One turn is one day, so turning back past midnight reaches earlier days; arrows step a day and the date opens a picker. "Now" returns to the present.
- The scene holds only what had happened by the chosen time. Active energy, overnight readings and readiness exist only per day, so they keep the day's value at every hour.
- The sections beside the landscape follow the chosen day. Movement, Timeline and everything below keep showing the full record.
- Days load through `/api/moment` once the dial rests for 260 ms, to stay inside the public lookup limit. The earliest day comes from the steps timeline.
- Usual ranges and readiness need the 90 days loaded by `/api/insights`, so older days show readings without them.
- The sun and moon pass below the dial rather than behind it.

## 2026-12-26 — Graphs stand on the landscape

- The separate sleep, heart, overnight, steps and energy sections are gone, as is the 14-day movement panel. One graph ("Day by day") covers them all; picking a metric changes both the numbers and what is drawn. This supersedes "Movement, Timeline and everything below keep showing the full record" and the page order in "The landscape is the page".
- Each metric has its own artwork in `public/art.js`: pines = workouts, flowers = steps and active time, reeds = distance, flames = energy, starry columns = sleep, mountains = heart rate, water = HRV and blood oxygen, mist = breathing. "Plain" shows ordinary bars and lines. The choice is remembered in the browser.
- Everything below the summary sits on the ground with no background. The ground darkens on the way down so text stays readable at midday.
- One date for the whole page: the sundial, the graph, the calendar and the day detail all move together.
- Behind today's ridge stand the 30 days before it as blue ranges, nearest darkest. They use half-hour heart rate from `/api/ridges`, in fixed 14-day blocks so finished blocks can be cached for a day.
- `/api/timeline?metric=workouts` gives total minutes per day and names the workouts. Weekly and 30-day bins add workouts up instead of averaging them.

## 2026-12-26 — Scrolling up crosses the ranges, a day at a time

- From the top of the page, scrolling up (or pulling down on a touch screen, or the up arrow key) travels back in time: the front ridge sinks and the previous day's range comes forward to replace it. A push always lands on a whole day. Scrolling down reverses only while still moving; at rest it scrolls the page, which shows that day's numbers.
- Only a gesture that starts at the top counts, so scrolling back up the page cannot overshoot into yesterday.
- Days reached this way, or from the arrows, date picker, graph or calendar, show the whole day. Turning the dial still cuts the day off at the chosen minute.
- With reduced motion the day changes without the travel.

## 2026-12-26 — Colour from the scene, one pixel size, a forest for training

- Text is no longer white on black. Labels take the colour of what they name: dark ink with a pale outline by day, light by night. Controls are the sundial's sandstone. Text on the ground is cream and moss, numbers the metric's colour. All in `public/palette.css`.
- One pixel size for scene, graphs, dial, icons, ring, sparklines and dots: `PIXEL` in `public/art.js`, set by the landscape from the screen height and mirrored in CSS as `--px`.
- Jersey 10 (OFL, self-hosted) for labels, headings and numbers; Archivo for sentences. Pixelify Sans was rejected because its 5 reads as S and its 7 as 1.
- Workouts are a forest on the ridge instead of a pine on the summit. The treeline follows workout minutes over the last 30 days (full at 640, about 150 a week) and climbs higher at the hours of that day's workouts. In the graph, pines still mean workout minutes per day.

## 2026-12-26 — Tilting a phone travels and steers

- Holding a lean of about ten degrees moves through time on its own: left or forward (top edge down) to earlier days, right or back (top edge toward the holder) toward today. It starts slowly and speeds up the longer it is held, and goes faster when the sideways and forward leans agree. It never passes three days a second, so nothing flashes.
- Levelling the phone lands on a whole day. Touching the screen stops it until the phone is level again, or after five seconds accepts the new angle as level.
- Leaning also drifts the far ranges and slides a passing ridge to one side. The front ridge stays put at rest because its position is its hour.
- Only at the top of the page, on touch devices; off with reduced motion, with the landscape off, and with a dialog open.
- iPhones require a tap before sharing motion, so they show a "Tilt to travel" button until answered. Readings stay in the browser.

## 2026-12-27 — Real sun and moon, scrolling through hours, and a timeline

- `public/sky.js` computes the sun, moon and planets (Meeus; JPL approximate orbits). Checked against PyEphem on 500 dates: sunrise and sunset within 4 seconds, moonrise and moonset within 16 seconds. This supersedes the 40° approximation of day length.
- The place is 40° north on the middle meridian of the tracker's time zone, so the page still does not reveal a location. Times there can differ from Sard's by some minutes.
- The sun sits at its hour; the moon sits beside it by hour angle, as seen facing south. Both rise and set behind the ranges. The moon shows its true phase and tilt, and its light brightens the night by height and phase. The dial carries both.
- Scrolling up, pulling down, arrow keys and tilt now move continuously through time instead of a whole day per push. A first notch is about an hour and a half; pushes in a row speed up to days, at most 2.9 a second. A pause resets it. The page rests at whatever moment it stops on, with that day's complete record. This supersedes "A push always lands on a whole day". The arrows by the date and Page Up/Down still move exactly one day.
- Above roughly one day a second, day and night blend into one steady light so the screen never flashes.
- The timeline under the sundial appears away from the present and fades as the page scrolls down, where it would cover the graphs. Earlier is up. Its wide band is the sky's colour at each moment, its narrow band the moon's light.

## 2026-12-27 — Astrology: a full birth chart, and the dial shows true day length

- The owner accepts that a birth date could be worked out, so the page shows birth degrees, planets, aspects, transits and coming dates. The date, year and time are still never written out, on the page, in code, in commits or in docs.
- `public/chart.js` holds the birth places as degrees (`BIRTH`) and all the readings; `public/stars.js` draws them. Rising, midheaven and houses rest on an estimated birth time at 40° north. To correct it, recompute `rising`, `midheaven` and `moon`; the paragraphs in `index.html` and the three lines in `stars.js` that name the signs are written by hand and need checking too.
- Meanings are labelled as tradition. The one claim that can be tested, that the full moon shows in sleep and heart readings, is tested on the last 90 days and says when there is no clear difference (two standard errors).
- The sundial's pale part runs exactly from sunrise to sunset, a dusky band covers civil twilight, and the rest is night. Hours still to come are no longer dimmed, because that hid the length of the day.

## 2026-12-27 — Astrology forecasts, in tabs

- Six tabs: Now (transits, seven days, 45 days, moon check), Year ahead (twelve months, year lord), Long view (fourteen years of slow transits and progressions), Areas of life, Birth chart, Guide. Each is worked out only when opened, and starts from the moment on the sundial.
- All hand-written text is in `public/readings.js`; the calculations are in `public/chart.js`. A test checks that every sign and house named in the planet and area readings matches the chart, so a corrected birth time will show which texts to rewrite. `PROGRESSED` in `chart.js` would need recomputing too.
- Never list the Sun returning to its birth place, an age, or a birthday date. "The next birthday" is as close as the text goes.
- Eclipses use the real size of Earth's shadow and match the published dates for 2027 to 2030.
- The guide says plainly that controlled tests have not found astrology to work better than chance. No health advice, and body folklore is labelled as folklore.

## 2026-12-27 — The whole day at speed, a draggable timeline, and a cabin sized by sleep

- Going faster than about a day a second, or holding the timeline, spreads the day's light across the screen: each column is lit as at its own hour, with the sun's path, its highest point, and the hours of daylight written out. This supersedes "day and night blend into one steady light"; the screen still never flashes, because neighbouring days differ by only minutes. The nearest ridges melt into slow outlines.
- The timeline then opens into a calendar, one row a day and midnight to midnight, with the moon's phase beside it. Clicking goes to that moment; dragging moves a day per row and keeps the hour.
- At that speed the dial drops its hand and the clock time, and shows the day's share of light with the sun and moon at their highest.
- The campfire and the cabin stay, with their labels, and follow each day passed. Fires are scaled against the middle of all days on record, so they can be compared with one another.
- The cabin's size is sleep quality, 0 to 100 (`nightQuality` in `public/analysis.js`): half for length (4 to 8 hours), a quarter for time in bed spent asleep (75 to 98%), a quarter for the share of deep and REM sleep (25 to 45%). It is this site's own estimate, not the tracker's score. Parts not recorded are left out; no sleep recorded means a middling cabin and no label. Its window still blinks at the resting heart rate.
- Labels in the scene are changed in place, never removed. A finger that came down on a removed label lost the rest of its swipe.

## 2026-12-27 — The BIOS view replaces "landscape off"

- A button floating at the top left swaps the whole page between the landscape and a screen modelled on an old BIOS setup utility. It supersedes the "Landscape on/off" button and the plain chart. The choice is kept under the old storage key, so anyone who had the landscape off now gets the BIOS view.
- `public/bios.js` draws it as text from the same data as the rest of the page, in nine screens: Main, Heart, Sleep, Activity, Body, History, Trends, Stars, Exit. Arrow keys, Enter, + and -, Page Up and Down, Esc and F10 work as they did in a BIOS; everything can also be clicked or tapped. The day being looked at carries over in both directions.
- While it is open the landscape stops drawing and ignores wheel, touch, keys and tilt.
- The birth date rule holds here too: degrees and readings only.
- It has its own address, `/bios`, and the address follows the toggle, with Back and Forward working. Opening a `/bios` link does not change the visitor's saved choice; only the toggle or leaving setup does.
- The typeface is WebPlus IBM VGA 8x16 by VileR (CC BY-SA 4.0), credited on the Exit screen and in `public/fonts/ibm-vga-LICENSE.txt`.

## 2026-12-27 — A heart-shaped eye in the tab, and readings that retry

- `public/tab.js` runs before the shared sardistic.com `transit.js` and sets `window.__sgsTab`, which makes that script leave this site's tab alone. It draws the same live eye, following the cursor and blinking, cut to a heart. `favicon.svg` is the still version, used until the script starts and under reduced motion.
- In the tab title "health" never changes; only ".sardistic.com" ripples. Under reduced motion the title is the plain page title.
- The script tag carries `data-cfasync="false"` so Cloudflare does not reorder it behind `transit.js`.
- The dashboard and the 90-day readings give up after 30 seconds and are asked for again after 5, 10, 20, 40, then 60 seconds, eight tries in all. Retries of the dashboard are silent. Nothing retries when the owner has to sign in.
