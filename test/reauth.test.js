import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { saveSession } from "../lib/session-store.js";

const serverPath = fileURLToPath(new URL("../server.js", import.meta.url));

// Replaces Google inside the server process. The first token issued is always rejected.
const stub = refreshWorks => `
let issued = 0;
globalThis.fetch = async (url, options = {}) => {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (String(url).includes("oauth2.googleapis.com")) {
    issued += 1;
    if (issued > 1 && !${refreshWorks}) return json(400, { error: "invalid_grant" });
    return json(200, { access_token: "token-" + issued, expires_in: 3600 });
  }
  const auth = new Headers(options.headers).get("authorization") || "";
  if (auth.endsWith("token-1")) return json(401, { error: { status: "UNAUTHENTICATED", message: "Invalid credentials" } });
  return json(200, {});
};`;

async function withServer(refreshWorks, port, run) {
  const directory = await mkdtemp(join(tmpdir(), "health-reauth-"));
  const sessionFile = join(directory, "owner.enc");
  await saveSession(sessionFile, { refreshToken: "refresh", subject: "owner" }, "test-key");
  const child = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(stub(refreshWorks))}`, serverPath], {
    env: { ...process.env, PORT: String(port), PUBLIC_DASHBOARD: "true", OWNER_SESSION_FILE: sessionFile, SESSION_ENCRYPTION_KEY: "test-key", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    stdio: ["ignore", "pipe", "ignore"]
  });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.once("data", resolve);
      child.once("exit", code => reject(new Error(`Server exited with ${code}`)));
    });
    await run(async path => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      return { status: response.status, body: await response.json() };
    }, port);
  } finally {
    child.kill();
    await rm(directory, { recursive: true, force: true });
  }
}

test("a revoked owner grant asks for a new Google connection on every feed", async () => {
  await withServer(false, 18931, async get => {
    for (const path of ["/api/dashboard", "/api/heart-rate", "/api/heart-history?range=1h", "/api/history?days=30", "/api/insights?days=30", "/api/timeline?metric=steps", "/api/timeline?metric=heart"]) {
      const { status, body } = await get(path);
      assert.ok(status === 503 || status === 401, `${path} returned ${status}`);
      assert.equal(body.needsConnection, true, path);
    }
    const { body } = await get("/api/status");
    assert.equal(body.needsConnection, true);
    assert.equal(body.publicOwnerConnected, false);
  });
});

test("a rejected access token is refreshed and retried without a new sign-in", async () => {
  await withServer(true, 18932, async get => {
    const { status, body } = await get("/api/dashboard");
    assert.equal(status, 200);
    assert.equal(body.mode, "live");
    assert.deepEqual(body.unavailable, []);
    assert.equal((await get("/api/status")).body.needsConnection, false);
  });
});

test("public day lookups are cached and rate limited", async () => {
  await withServer(true, 18933, async get => {
    const day = offset => {
      const start = Date.UTC(2026, 0, 1) + offset * 86400000;
      return get(`/api/moment?date=${new Date(start).toISOString().slice(0, 10)}&start=${start}&end=${start + 86400000}`);
    };
    const first = await day(0);
    assert.equal(first.status, 200);
    for (let offset = 1; offset < 60; offset += 1) assert.equal((await day(offset)).status, 200);
    assert.equal((await day(60)).status, 429);
    assert.equal((await day(0)).body.generatedAt, first.body.generatedAt);
    assert.equal((await get("/api/moment?date=nope")).status, 400);
    assert.equal((await get("/api/timeline?metric=nope")).status, 400);
  });
});

test("the BIOS view has its own address", async () => {
  await withServer(true, 18934, async (get, port) => {
    const page = async path => { const response = await fetch(`http://127.0.0.1:${port}${path}`); return [response.status, response.headers.get("content-type"), await response.text()]; };
    const home = await page("/");
    assert.equal(home[0], 200);
    assert.deepEqual(await page("/bios"), home);
    assert.deepEqual(await page("/bios/"), home);
    assert.equal((await page("/biosx"))[0], 404);
  });
});
