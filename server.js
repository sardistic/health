import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { demoDashboard, demoHeartHistory, demoHistory, demoInsights, fetchDashboard, fetchHeartRateWindow, fetchHistory, fetchInsights, fetchRecentHeartRate, HEALTH_SCOPES, normalizeHeartRange, normalizeHistoryDays } from "./lib/health.js";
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

async function loadEnv(path) {
  try {
    const text = await readFile(path, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
    }
  } catch {}
}

const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".gif": "image/gif", ".png": "image/png" };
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

async function cachedPublicData(cacheName, maxAge, fetcher) {
  const current = publicCaches.get(cacheName);
  if (current?.value && current.expiresAt > Date.now()) return current.value;
  if (current?.promise) return current.promise;
  const promise = fetcher().then(value => {
    publicCaches.set(cacheName, { value, expiresAt: Date.now() + maxAge });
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
  if (!response.ok) return false;
  session.accessToken = result.access_token;
  if (result.refresh_token) session.refreshToken = result.refresh_token;
  session.expiresAt = Date.now() + result.expires_in * 1000;
  if (session === ownerSession && result.refresh_token) await persistOwnerSession(session);
  return true;
}

async function readySession(session) {
  if (!session) return null;
  if (session.expiresAt < Date.now() + 60000 && !(await refreshTokens(session))) return null;
  return session;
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

async function serveStatic(res, pathname) {
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = normalize(join(publicRoot, requested));
  if (!file.startsWith(publicRoot)) return sendJson(res, 404, { error: "Not found" });
  try {
    const content = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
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
        publicOwnerConnected: Boolean(ownerSession),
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
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health data is waiting for its owner to connect." });
      if (!session) return sendJson(res, 200, demoDashboard());
      const data = session === ownerSession
        ? await cachedPublicData("dashboard", 60000, () => fetchDashboard(session.accessToken))
        : await fetchDashboard(session.accessToken);
      const { identity: _identity, ...safeData } = data;
      return sendJson(res, 200, { ...safeData, publicDashboard: session === ownerSession, viewerAuthenticated: Boolean(viewerSession) });
    }
    if (url.pathname === "/api/heart-rate") {
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session) return sendJson(res, 401, { error: "Public heart rate is waiting for its owner to connect." });
      const heart = session === ownerSession
        ? await cachedPublicData("heart", 10000, () => fetchRecentHeartRate(session.accessToken))
        : await fetchRecentHeartRate(session.accessToken);
      return sendJson(res, 200, { heart, generatedAt: new Date().toISOString(), publicDashboard: session === ownerSession });
    }
    if (url.pathname === "/api/heart-history") {
      const range = normalizeHeartRange(url.searchParams.get("range") || url.searchParams.get("hours"));
      const cacheMs = ["1h", "6h", "24h"].includes(range) ? 15000 : 5 * 60000;
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public heart-rate history is waiting for its owner to connect." });
      const heart = !session
        ? demoHeartHistory(range)
        : session === ownerSession
          ? await cachedPublicData(`heart-history:${range}`, cacheMs, () => fetchHeartRateWindow(session.accessToken, range))
          : await fetchHeartRateWindow(session.accessToken, range);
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
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health history is waiting for its owner to connect." });
      if (!session) return sendJson(res, 200, demoHistory(days));
      const data = session === ownerSession
        ? await cachedPublicData(`history:${days}`, 5 * 60000, () => fetchHistory(session.accessToken, days))
        : await fetchHistory(session.accessToken, days);
      return sendJson(res, 200, { ...data, publicDashboard: session === ownerSession });
    }
    if (url.pathname === "/api/insights") {
      const days = normalizeHistoryDays(url.searchParams.get("days") || "90");
      const viewerSession = sessions.get(cookies(req).health_session);
      let session = await readySession(viewerSession);
      if (!session && viewerSession) sessions.delete(cookies(req).health_session);
      if (!session) session = await readySession(ownerSession);
      if (!session && publicDashboardEnabled) return sendJson(res, 503, { error: "Public health insights are waiting for its owner to connect." });
      if (!session) return sendJson(res, 200, demoInsights(days));
      const data = session === ownerSession
        ? await cachedPublicData(`insights:${days}`, 5 * 60000, () => fetchInsights(session.accessToken, days))
        : await fetchInsights(session.accessToken, days);
      return sendJson(res, 200, { ...data, publicDashboard: session === ownerSession });
    }
    return await serveStatic(res, url.pathname);
  } catch (error) {
    console.error(error);
    sendJson(res, error.status || 500, { error: error.message || "Unexpected server error" });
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
