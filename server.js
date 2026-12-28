import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { demoDashboard, demoHeartHistory, demoHistory, demoInsights, fetchDashboard, fetchHeartRateWindow, fetchHistory, fetchInsights, fetchRecentHeartRate, HEALTH_SCOPES, normalizeHeartRange, normalizeHistoryDays } from "./lib/health.js";
import { RIDGE_DAYS, demoMoment, demoRidges, demoTimeline, fetchMoment, fetchRidges, fetchTimeline, isTimelineMetric, parseMoment, parseRidgeBlock } from "./lib/timeline.js";
import { loadSession, saveSession } from "./lib/session-store.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicRoot = join(root, "public");
await loadEnv(join(root, ".env"));

const port = Number(process.env.PORT || 8787);
const redirectUri = process.env.GOOGLE_REDIRECT_URI || `http://localhost:${port}/auth/callback`;
const secureCookie = process.env.COOKIE_SECURE === "true";
const publicDashboardEnabled = process.env.PUBLIC_DASHBOARD === "true";
const ownerSessionPath = process.env.OWNER_SESSION_FILE || join(root, "data", "owner-session.enc");
const sessionEncryptionKey = process.env.SESSION_ENCRYPTION_KEY || "";
const sessions = new Map();
const pendingAuth = new Map();
let lastAuthIssue = null;
let lastAuthEvent = "not_started";
let ownerSession = null;
const publicCaches = new Map();
const REAUTH_RETRY_MS = 5 * 60000;
const PUBLIC_CACHE_LIMIT = 400;
const PUBLIC_MOMENTS_PER_MINUTE = 60;
let momentWindow = { startedAt: 0, count: 0 };

async function loadEnv(path) {
  try {
    const text = await readFile(path, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
    }
  } catch {}
}

const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".gif": "image/gif", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };
const cookies = req => Object.fromEntries((req.headers.cookie || "").split(";").filter(Boolean).map(value => value.trim().split(/=(.*)/s).slice(0, 2).map(decodeURIComponent)));
const encode = value => Buffer.from(value).toString("base64url");
const sessionCookie = id => `health_session=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secureCookie ? "; Secure" : ""}`;

function googleIdentity(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
    return { subject: payload.sub || null, email: payload.email || null };
  } catch {
    return { subject: null, email: null };
  }
}

function persistentSession(session) {
  return { refreshToken: session.refreshToken, subject: session.subject || null, email: session.email || null };
}

async function persistOwnerSession(session) {
  await saveSession(ownerSessionPath, persistentSession(session), sessionEncryptionKey);
}

// Visitors choose which day to load, so the cache needs an upper bound.
function trimPublicCaches() {
  for (const [name, entry] of publicCaches) {
    if (publicCaches.size <= PUBLIC_CACHE_LIMIT) return;
    if (!entry.promise) publicCaches.delete(name);
  }
}

// Each uncached day costs over a dozen Google calls; protect the owner's quota.
function takeMomentSlot() {
  if (Date.now() - momentWindow.startedAt > 60000) momentWindow = { startedAt: Date.now(), count: 0 };
  momentWindow.count += 1;
  if (momentWindow.count <= PUBLIC_MOMENTS_PER_MINUTE) return;
  const error = new Error("Too many days requested at once. Try again in a minute.");
  error.status = 429;
  throw error;
}

async function cachedPublicData(cacheName, maxAge, fetcher) {
  const current = publicCaches.get(cacheName);
  if (current?.value && current.expiresAt > Date.now()) return current.value;
  if (current?.promise) return current.promise;
  const promise = fetcher().then(value => {
    publicCaches.set(cacheName, { value, expiresAt: Date.now() + maxAge });
    trimPublicCaches();
    return value;
  }).finally(() => {
    if (publicCaches.get(cacheName)?.promise) publicCaches.delete(cacheName);
  });
  publicCaches.set(cacheName, { promise, expiresAt: 0 });
  return promise;
}

function sendJson(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

function redirect(res, location, cookie) {
  res.writeHead(302, { Location: location, ...(cookie ? { "Set-Cookie": cookie } : {}) });
  res.end();
}

function oauthReady() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

async function refreshTokens(session) {
  if (!session?.refreshToken) return false;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: session.refreshToken, grant_type: "refresh_token" })
  });
  const result = await response.json();
  if (!response.ok) {
    if (result.error === "invalid_grant") session.rejectedAt = Date.now();
    return false;
  }
  session.accessToken = result.access_token;
  if (result.refresh_token) session.refreshToken = result.refresh_token;
  session.expiresAt = Date.now() + result.expires_in * 1000;
  if (session === ownerSession && result.refresh_token) await persistOwnerSession(session);
  return true;
}

// Google can revoke a token before its recorded expiry. Hold off for a few minutes
// after a rejection, then try again in case it was temporary.
function authRejected(session) {
  return Boolean(session?.rejectedAt && Date.now() - session.rejectedAt < REAUTH_RETRY_MS);
}

function tokenRejected(data) {
  return Boolean(data?.unavailable?.some(item => item.status === 401))
    && Object.values(data.series || {}).every(items => !items.length);
}

async function fetchWithSession(session, fetcher) {
  const attempt = async () => {
    try {
      const data = await fetcher(session.accessToken);
      return tokenRejected(data) ? { rejected: true } : { data };
    } catch (error) {
      if (error.status === 401) return { rejected: true };
      throw error;
    }
  };
  let result = await attempt();
  if (result.rejected && await refreshTokens(session)) result = await attempt();
  if (!result.rejected) {
    session.rejectedAt = null;
    return result.data;
  }
  session.rejectedAt = Date.now();
  const error = new Error("Google sign-in has expired. Connect Google again to resume syncing.");
  error.status = 503;
  error.needsConnection = true;
  throw error;
}

async function readySession(session) {
  if (!session || authRejected(session)) return null;
  if (session.expiresAt < Date.now() + 60000 && !(await refreshTokens(session))) return null;
  return session;
}

async function resolveSession(req) {
  const id = cookies(req).health_session;
  const viewer = await readySession(sessions.get(id));
  if (!viewer) sessions.delete(id);
  return viewer || await readySession(ownerSession);
}

function loadTimeline(session, metric) {
  const load = () => fetchWithSession(session, token => fetchTimeline(token, metric, other => loadTimeline(session, other)));
  return session === ownerSession ? cachedPublicData(`timeline:${metric}`, 30 * 60000, load) : load();
}

function loadMoment(session, moment) {
  const load = () => fetchWithSession(session, token => fetchMoment(token, moment));
  if (session !== ownerSession) return load();
  // Recent days still change as the tracker syncs; older ones rarely do.
  const maxAge = Date.now() - moment.end < 2 * 86400000 ? 60000 : 60 * 60000;
  return cachedPublicData(`moment:${moment.date}:${moment.start}:${moment.end}`, maxAge, async () => {
    takeMomentSlot();
    return load();
  });
}

function loadRidges(session, block) {
  const load = () => fetchWithSession(session, token => fetchRidges(token, block));
  if (session !== ownerSession) return load();
  const settled = Date.now() - (block + 1) * RIDGE_DAYS * 86400000 > 2 * 86400000;
  return cachedPublicData(`ridges:${block}`, settled ? 24 * 3600000 : 10 * 60000, async () => {
    takeMomentSlot();
    return load();
  });
}

async function handleAuth(req, res, url) {
  if (!oauthReady()) {
    lastAuthIssue = "OAuth credentials are not configured.";
    lastAuthEvent = "configuration_missing";
    return redirect(res, "/?setup=required");
  }
  if (url.pathname === "/auth/login") {
    lastAuthEvent = "authorization_started";
    const state = encode(randomBytes(24));
    const verifier = encode(randomBytes(48));
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    pendingAuth.set(state, { verifier, expiresAt: Date.now() + 10 * 60000 });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: HEALTH_SCOPES.join(" "),
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256"
    });
    return redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }

  if (url.searchParams.get("error")) {
    lastAuthIssue = `Google authorization was not completed: ${url.searchParams.get("error_description") || url.searchParams.get("error")}`;
    lastAuthEvent = "google_returned_error";
    return redirect(res, "/?auth=failed");
  }
  const state = url.searchParams.get("state") || "";
  const pending = pendingAuth.get(state);
  pendingAuth.delete(state);
  if (!pending || pending.expiresAt < Date.now() || !url.searchParams.get("code")) {
    lastAuthIssue = "The OAuth callback was missing or its temporary state expired.";
    lastAuthEvent = "callback_state_invalid";
    return redirect(res, "/?auth=failed");
  }
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      code: url.searchParams.get("code"),
      code_verifier: pending.verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri
    })
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok) {
    lastAuthIssue = `Google token exchange failed: ${tokens.error_description || tokens.error || tokenResponse.status}`;
    lastAuthEvent = "token_exchange_failed";
    return redirect(res, `/?auth=failed`);
  }
  const id = encode(randomBytes(32));
  const identity = googleIdentity(tokens.id_token || "");
  const session = { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000, ...identity };
  sessions.set(id, session);
  if (publicDashboardEnabled && session.refreshToken && session.subject) {
    if (!ownerSession || !ownerSession.subject || ownerSession.subject === session.subject) {
      ownerSession = session;
      await persistOwnerSession(ownerSession);
      publicCaches.clear();
    }
  } else if (publicDashboardEnabled && !session.subject) {
    lastAuthIssue = "Google did not return a stable owner identity; the public dashboard was not claimed.";
  }
  if (!lastAuthIssue?.includes("stable owner identity")) lastAuthIssue = null;
  lastAuthEvent = "authorization_succeeded";
  return redirect(res, "/", sessionCookie(id));
}

async function serveStatic(req, res, pathname) {
  const requested = ["/", "/bios", "/bios/"].includes(pathname) ? "index.html" : pathname.slice(1);
  const file = normalize(join(publicRoot, requested));
  if (!file.startsWith(publicRoot)) return sendJson(res, 404, { error: "Not found" });
  try {
    const content = await readFile(file);
    /* Still revalidated on every visit, but an unchanged file costs a 304
       rather than a second full download. Weak, so a proxy may compress. */
    const etag = `W/"${createHash("sha256").update(content).digest("base64url").slice(0, 22)}"`;
    const headers = { "Cache-Control": "no-cache", ETag: etag };
    if (String(req.headers["if-none-match"] || "").split(/,\s*/).includes(etag)) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, { ...headers, "Content-Type": mime[extname(file)] || "application/octet-stream" });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "bluetooth=(self), camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' https://analytics.sardistic.com https://sardistic.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://analytics.sardistic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  try {
    if (url.pathname === "/healthz") return sendJson(res, 200, { status: "ok" });
    if (url.pathname === "/auth/login" || url.pathname === "/auth/callback") return await handleAuth(req, res, url);
    if (url.pathname === "/auth/logout") {
      sessions.delete(cookies(req).health_session);
      return redirect(res, "/", `health_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    }
    if (url.pathname === "/api/status") {
      const receivedSessionCookie = Boolean(cookies(req).health_session);
      const session = sessions.get(cookies(req).health_session);
      const dataSession = session || ownerSession;
      return sendJson(res, 200, {
        connected: Boolean(dataSession),
        configured: oauthReady(),
        mode: dataSession ? "live" : publicDashboardEnabled ? "setup" : "demo",
        publicDashboard: publicDashboardEnabled,
        publicOwnerConnected: Boolean(ownerSession) && !authRejected(ownerSession),
        needsConnection: publicDashboardEnabled && (!dataSession || authRejected(dataSession)),
        viewerAuthenticated: Boolean(session),
        authIssue: lastAuthIssue,
        authEvent: lastAuthEvent,
        activeSessions: sessions.size,
        receivedSessionCookie
      });
    }
    if (url.pathname === "/api/dashboard") {
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health data is waiting for its owner to connect.", needsConnection: true });
      if (!session) return sendJson(res, 200, demoDashboard());
      const data = session === ownerSession
        ? await cachedPublicData("dashboard", 60000, () => fetchWithSession(session, token => fetchDashboard(token)))
        : await fetchWithSession(session, token => fetchDashboard(token));
      const { identity: _identity, ...safeData } = data;
      return sendJson(res, 200, { ...safeData, publicDashboard: session === ownerSession, viewerAuthenticated: Boolean(viewerSession) });
    }
    if (url.pathname === "/api/heart-rate") {
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session) return sendJson(res, 401, { error: "Public heart rate is waiting for its owner to connect.", needsConnection: true });
      const heart = session === ownerSession
        ? await cachedPublicData("heart", 10000, () => fetchWithSession(session, token => fetchRecentHeartRate(token)))
        : await fetchWithSession(session, token => fetchRecentHeartRate(token));
      return sendJson(res, 200, { heart, generatedAt: new Date().toISOString(), publicDashboard: session === ownerSession });
    }
    if (url.pathname === "/api/heart-history") {
      const range = normalizeHeartRange(url.searchParams.get("range") || url.searchParams.get("hours"));
      const cacheMs = ["1h", "6h", "24h"].includes(range) ? 15000 : 5 * 60000;
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public heart-rate history is waiting for its owner to connect.", needsConnection: true });
      const heart = !session
        ? demoHeartHistory(range)
        : session === ownerSession
          ? await cachedPublicData(`heart-history:${range}`, cacheMs, () => fetchWithSession(session, token => fetchHeartRateWindow(token, range)))
          : await fetchWithSession(session, token => fetchHeartRateWindow(token, range));
      return sendJson(res, 200, {
        mode: session ? "live" : "demo",
        range,
        generatedAt: new Date().toISOString(),
        series: { heart },
        unavailable: [],
        publicDashboard: session === ownerSession
      });
    }
    if (url.pathname === "/api/history") {
      const days = normalizeHistoryDays(url.searchParams.get("days"));
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health history is waiting for its owner to connect.", needsConnection: true });
      if (!session) return sendJson(res, 200, demoHistory(days));
      const data = session === ownerSession
        ? await cachedPublicData(`history:${days}`, 5 * 60000, () => fetchWithSession(session, token => fetchHistory(token, days)))
        : await fetchWithSession(session, token => fetchHistory(token, days));
      return sendJson(res, 200, { ...data, publicDashboard: session === ownerSession });
    }
    if (url.pathname === "/api/insights") {
      const days = normalizeHistoryDays(url.searchParams.get("days") || "90");
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health insights are waiting for its owner to connect.", needsConnection: true });
      if (!session) return sendJson(res, 200, demoInsights(days));
      const data = session === ownerSession
        ? await cachedPublicData(`insights:${days}`, 5 * 60000, () => fetchWithSession(session, token => fetchInsights(token, days)))
        : await fetchWithSession(session, token => fetchInsights(token, days));
      return sendJson(res, 200, { ...data, publicDashboard: session === ownerSession });
    }
    if (url.pathname === "/api/ridges") {
      const block = parseRidgeBlock(url.searchParams);
      if (block === null) return sendJson(res, 400, { error: "Unknown block of days." });
      const session = await resolveSession(req);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Health history is waiting for its owner to connect.", needsConnection: true });
      return sendJson(res, 200, session ? await loadRidges(session, block) : demoRidges(block));
    }
    if (url.pathname === "/api/timeline" || url.pathname === "/api/moment") {
      const metric = url.searchParams.get("metric") || "";
      const moment = url.pathname === "/api/moment" ? parseMoment(url.searchParams) : null;
      if (url.pathname === "/api/moment" ? !moment : !isTimelineMetric(metric)) return sendJson(res, 400, { error: "Unknown metric or date." });
      const session = await resolveSession(req);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Health history is waiting for its owner to connect.", needsConnection: true });
      if (!session) return sendJson(res, 200, moment ? demoMoment(moment) : demoTimeline(metric));
      return sendJson(res, 200, await (moment ? loadMoment(session, moment) : loadTimeline(session, metric)));
    }
    return await serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    sendJson(res, error.status || 500, { error: error.message || "Unexpected server error", ...(error.needsConnection ? { needsConnection: true } : {}) });
  }
});

if (publicDashboardEnabled) {
  if (!sessionEncryptionKey) {
    lastAuthIssue = "Public dashboard persistence is missing its encryption key.";
    console.error(lastAuthIssue);
  } else {
    try {
      const stored = await loadSession(ownerSessionPath, sessionEncryptionKey);
      if (stored?.refreshToken) ownerSession = { ...stored, accessToken: null, expiresAt: 0 };
    } catch (error) {
      lastAuthIssue = "The encrypted owner session could not be loaded.";
      console.error(lastAuthIssue, error.message);
    }
  }
}

server.listen(port, () => console.log(`Pulseboard is running at http://localhost:${port}`));
