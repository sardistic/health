(() => {
  "use strict";

  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function clockHour(date = new Date()) {
    return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  }

  function rgb(values) {
    return values.map(value => Math.round(value)).join(" ");
  }

  function updateTheme() {
    if (!window.windscape) return;
    const hour = clockHour();
    window.windscape.setTime(hour);
    window.windscape.pauseTime(true);

    const state = window.windscape.getState();
    const beforeNoon = hour < 12;
    const phase = state.sunElevation < -0.12
      ? "night"
      : state.sunElevation < 0.2
        ? beforeNoon ? "dawn" : "dusk"
        : "day";

    root.dataset.dayPhase = phase;
    root.dataset.ambientFps = String(state.targetFps);
    root.style.setProperty("--world-hour", hour.toFixed(3));
    root.style.setProperty("--world-daylight", state.daylight.toFixed(3));
    root.style.setProperty("--world-night", state.night.toFixed(3));
    root.style.setProperty("--world-golden", state.golden.toFixed(3));
    root.style.setProperty("--world-cloudiness", state.cloudiness.toFixed(3));
    root.style.setProperty("--world-rain", state.rain.toFixed(3));
    root.style.setProperty("--world-wind", state.wind.toFixed(3));
    root.style.setProperty("--world-sky-top", rgb(state.sky.top));
    root.style.setProperty("--world-sky-mid", rgb(state.sky.mid));
    root.style.setProperty("--world-sky-horizon", rgb(state.sky.bottom));
    themeColor?.setAttribute("content", `rgb(${rgb(state.sky.top).replaceAll(" ", ",")})`);
  }

  updateTheme();
  setInterval(updateTheme, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateTheme();
  });
})();
