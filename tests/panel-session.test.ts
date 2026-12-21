import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadConfig } from "../src/config.js";
import { createPanelServer } from "../src/panel/panel-server.js";
import {
  createPanelSessions,
  sessionCookieName,
} from "../src/panel/panel-session.js";

const DAY = 24 * 60 * 60 * 1000;

describe("panel sessions", () => {
  it("accepts its own tokens until they expire", () => {
    let now = 1_000_000;
    const sessions = createPanelSessions("admin", "secret", () => now);
    const token = sessions.issue();
    expect(sessions.verify(token)).toBe(true);
    now += 7 * DAY - 1;
    expect(sessions.verify(token)).toBe(true);
    now += 1;
    expect(sessions.verify(token)).toBe(false);
  });

  it("survives a restart but not a new user or password", () => {
    const token = createPanelSessions("admin", "secret").issue();
    expect(createPanelSessions("admin", "secret").verify(token)).toBe(true);
    expect(createPanelSessions("admin", "other").verify(token)).toBe(false);
    expect(createPanelSessions("root", "secret").verify(token)).toBe(false);
  });

  it("rejects edited, malformed and signed-out tokens", () => {
    const sessions = createPanelSessions("admin", "secret");
    const token = sessions.issue();
    const [expiry, nonce, signature] = token.split(".");
    for (const bad of [
      undefined,
      "",
      "a.b.c",
      `${Number(expiry) + DAY}.${nonce}.${signature}`,
      `${expiry}.${nonce}.${"A".repeat(43)}`,
      `${token}x`,
    ]) {
      expect(sessions.verify(bad)).toBe(false);
    }
    const other = sessions.issue();
    sessions.revoke(token);
    expect(sessions.verify(token)).toBe(false);
    expect(sessions.verify(other)).toBe(true);
  });

  it("names the cookie after the port in the address bar", () => {
    expect(sessionCookieName("localhost:8080")).toBe("rhapsod_session_8080");
    expect(sessionCookieName("[::1]:9000")).toBe("rhapsod_session_9000");
    expect(sessionCookieName(undefined)).toBe("rhapsod_session_80");
  });
});

describe("panel login", () => {
  const PORT = 23690;
  const base = `http://127.0.0.1:${PORT}`;
  const cookieName = `rhapsod_session_${PORT}`;
  let dir = "";
  let panel: ReturnType<typeof createPanelServer>;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "panel-login-"));
    const envFilePath = join(dir, ".env");
    writeFileSync(envFilePath, "");
    panel = createPanelServer({
      config: loadConfig({
        RHAPSOD_PANEL_ENABLED: "true",
        RHAPSOD_PANEL_PASSWORD: "secret",
        RHAPSOD_PANEL_PORT: String(PORT),
        RHAPSOD_PANEL_USER: "admin",
        RHAPSOD_TS3_HOST: "ts.example.com",
      }),
      envFilePath,
      executeCommand: () => Promise.resolve("OK"),
      failedLoginDelayMs: 100,
      logger: { error() {}, info() {}, warn() {} } as never,
      queue: () => [],
      restart: () => undefined,
      status: () => ({ connected: true, queueLength: 0, version: "1.0.0" }),
    });
  });
  afterAll(async () => {
    await panel.close();
    rmSync(dir, { force: true, recursive: true });
  });

  async function call(
    path: string,
    init: RequestInit = {},
  ): Promise<{ res: Response; text: string }> {
    const res = await fetch(base + path, { redirect: "manual", ...init });
    // Node's fetch asserts when a closed connection left a body unread.
    return { res, text: await res.text() };
  }
  const login = (body: unknown, headers: Record<string, string> = {}) =>
    call("/api/login", {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
      method: "POST",
    });
  async function signIn(): Promise<string> {
    const { res } = await login({ password: "secret", user: "admin" });
    expect(res.status).toBe(200);
    return res.headers.get("set-cookie") ?? "";
  }

  it("sends a browser without a session to the login page", async () => {
    const headers = { accept: "text/html,*/*" };
    const home = await call("/", { headers });
    expect(home.res.status).toBe(302);
    expect(home.res.headers.get("location")).toBe("/login");
    const settings = await call("/settings", { headers });
    expect(settings.res.headers.get("location")).toBe(
      "/login?next=%2Fsettings",
    );
    const page = await call("/login", { headers });
    expect(page.res.status).toBe(200);
    expect(page.res.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(page.text).toContain('autocomplete="current-password"');
  });

  it("keeps everything else closed without credentials", async () => {
    for (const path of [
      "/api/state",
      "/api/env",
      "/api/health",
      "/api/metrics",
      "/login/x",
      "/unknown",
    ]) {
      const { res } = await call(path, { headers: { accept: "text/html" } });
      expect(res.status, path).toBe(401);
    }
    const write = await call("/api/command", {
      body: '{"command":"skip"}',
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(write.res.status).toBe(401);
  });

  it("still answers scripts and the desktop app with a Basic challenge", async () => {
    // node:http, because fetch adds the sec-fetch-mode header of a page.
    const challenge = await new Promise((resolve, reject) => {
      get(`${base}/api/health`, (res) => {
        res.resume();
        resolve([res.statusCode, res.headers["www-authenticate"]]);
      }).on("error", reject);
    });
    expect(challenge).toEqual([401, 'Basic realm="Secure Area"']);
  });

  it("does not open the browser prompt over a page whose session ended", async () => {
    const { res } = await call("/api/state", {
      headers: { "sec-fetch-mode": "cors" },
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBeNull();
  });

  it("signs in with a protected cookie and out for good", async () => {
    const setCookie = await signIn();
    expect(setCookie).toContain(`${cookieName}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    const headers = { cookie: setCookie.split(";")[0]! };

    expect((await call("/api/state", { headers })).res.status).toBe(200);
    const again = await call("/login", { headers });
    expect(again.res.headers.get("location")).toBe("/");

    const out = await call("/api/logout", {
      body: "{}",
      headers: { ...headers, "content-type": "application/json" },
      method: "POST",
    });
    expect(out.res.status).toBe(200);
    expect((await call("/api/state", { headers })).res.status).toBe(401);
  });

  it("refuses wrong and malformed credentials without a cookie", async () => {
    const started = Date.now();
    const wrong = await login({ password: "nope", user: "admin" });
    expect(wrong.res.status).toBe(401);
    expect(wrong.res.headers.get("set-cookie")).toBeNull();
    expect(wrong.res.headers.get("www-authenticate")).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(90);
    for (const body of [null, {}, { password: 1, user: "admin" }]) {
      expect((await login(body)).res.status).toBe(400);
    }
  });

  it("holds sign-in and cookie writes to the same-origin rules", async () => {
    const foreign = { origin: "https://evil.example" };
    const crossLogin = await login(
      { password: "secret", user: "admin" },
      foreign,
    );
    expect(crossLogin.res.status).toBe(403);
    const cookie = (await signIn()).split(";")[0]!;
    const crossWrite = await call("/api/command", {
      body: '{"command":"skip"}',
      headers: { "content-type": "application/json", cookie, ...foreign },
      method: "POST",
    });
    expect(crossWrite.res.status).toBe(403);
  });

  it("does not fall back to the cookie when a Basic header is wrong", async () => {
    const cookie = (await signIn()).split(";")[0]!;
    const { res } = await call("/api/state", {
      headers: {
        authorization: `Basic ${Buffer.from("admin:nope").toString("base64")}`,
        cookie,
      },
    });
    expect(res.status).toBe(401);
  });
});
