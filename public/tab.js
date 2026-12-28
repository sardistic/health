/* The browser tab: sardistic.com's live eye in the shape of a heart, and a title where "health" holds still
   while the rest of the address washes away and comes back. Runs before the shared transit.js, which leaves
   the tab alone when `__sgsTab` is set. */
(() => {
  window.__sgsTab = true;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = () => performance.now(), clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  /* Looks toward the cursor, else the way the phone leans, else wherever it drifts. */
  const look = { x: 0, y: 0, at: -1e9, dart: 0 }, eye = { x: 0, y: 0, blink: now() + 2000 };
  addEventListener("pointermove", event => { if (event.pointerType === "mouse") { look.x = clamp(event.clientX / innerWidth * 2 - 1, -1, 1); look.y = clamp(event.clientY / innerHeight * 2 - 1, -1, 1); look.at = now(); } }, { passive: true });
  addEventListener("deviceorientation", event => { if (event.gamma !== null) { look.x = clamp(event.gamma / 30, -1, 1); look.y = clamp((event.beta - 45) / 30, -1, 1); look.at = now(); } }, { passive: true });

  const canvas = document.createElement("canvas"), c = canvas.getContext("2d"), heart = new Path2D("M32 61C12 46 2 34 2 20.5C2 10 9.5 3 18.5 3C24.5 3 29.5 6 32 11C34.5 6 39.5 3 45.5 3C54.5 3 62 10 62 20.5C62 34 52 46 32 61Z");
  canvas.width = canvas.height = 64;
  const shade = (x, y, from, to, ...stops) => { const fill = c.createRadialGradient(x, y, from, x, y, to); for (const [at, color] of stops) fill.addColorStop(at, color); return fill; };
  const round = (x, y, radius, light, dark) => { c.fillStyle = shade(x - radius * .2, y - radius * .24, 1, radius * 1.24, [0, light], [1, dark]); c.beginPath(); c.arc(x, y, radius, 0, 7); c.fill(); };
  let link = null, drawn = "";
  function icon() {
    const time = now();
    if (time - look.at > 3500 && time > look.dart) { look.x = Math.random() * 1.6 - .8; look.y = Math.random() * 1.2 - .6; look.dart = time + 1200 + Math.random() * 2600; }
    eye.x += (look.x - eye.x) * .45; eye.y += (look.y - eye.y) * .45;
    const blink = (time - eye.blink) / 190, lid = blink > 0 && blink < 2 ? Math.sin(blink / 2 * Math.PI) : 0;
    if (blink >= 2) eye.blink = time + 2600 + Math.random() * 4200;
    c.clearRect(0, 0, 64, 64); c.save(); c.clip(heart);
    c.fillStyle = shade(24, 18, 2, 44, [0, "#fbf8f2"], [.7, "#ebe5da"], [1, "#d9d2c4"]); c.fillRect(0, 0, 64, 64);
    round(32 + eye.x * 5, 29 + eye.y * 4, 16.5, "#f7cf5a", "#d6921a"); round(32 + eye.x * 9, 29 + eye.y * 7, 8, "#f06a52", "#ad2416");
    if (lid > .01) { c.fillStyle = "#d8cfbf"; c.fillRect(0, 0, 64, 2 + lid * 30); c.fillRect(0, 62 - lid * 30, 64, 64); c.fillStyle = "#16141b"; c.fillRect(0, 1 + lid * 30, 64, 2); }
    c.fillStyle = shade(17, 14, 0, 22, [0, "rgb(255 255 255 / .8)"], [.35, "rgb(255 255 255 / .2)"], [1, "rgb(255 255 255 / 0)"]); c.fillRect(0, 0, 64, 64);
    c.restore(); c.strokeStyle = "rgb(22 20 27 / .34)"; c.lineWidth = 1.4; c.stroke(heart);
    const next = canvas.toDataURL("image/png");
    if (next === drawn) return;
    if (!link) { document.querySelectorAll('link[rel~="icon"]').forEach(old => old.remove()); link = document.createElement("link"); link.rel = "icon"; link.type = "image/png"; document.head.append(link); }
    link.href = drawn = next;
  }

  /* The same waves of foam as the other sites, over the end of the address only. */
  const STILL = "health", REST = ".sardistic.com", FOAM = "~≈∿≋", DUST = "·.·:˙", CYCLE = 9800;
  const pick = (from, index, turn) => from[(index * 7 + turn * 13 + index * turn % 5) % from.length];
  let began = 0, shown = "";
  function title() {
    const time = now(), since = time - began - 3200; let out = REST;
    if (since >= 0 && since % CYCLE < 7000) {
      const phase = since % CYCLE, cycle = Math.floor(since / CYCLE), tick = Math.floor(time / 140), leaving = phase < 2600, away = phase < 4400;
      const front = -2 + (leaving ? phase : phase - 4400) / 2600 * (REST.length + 5);
      out = [...REST].map((char, index) => {
        if (!leaving && away) return pick(DUST, index, cycle + Math.floor(time / 600));
        const past = front - index;
        if (past < -.5) return leaving ? char : pick(DUST, index, cycle);
        if (past < 1.5) return pick(FOAM, index, tick);
        return !leaving ? char : past < 3 ? pick("~-·", index, tick) : pick(DUST, index, cycle);
      }).join("");
    }
    if (out !== shown) { shown = out; document.title = STILL + out; }
  }
  addEventListener("load", () => { began = now(); icon(); title(); setInterval(icon, 120); setInterval(title, 110); });
})();
