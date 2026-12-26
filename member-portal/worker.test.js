import assert from "node:assert/strict";
import { test } from "node:test";
import { handleRequest } from "./worker.js";

const origin = "https://florowans-members.example";
const adminId = "123456789012345678";
const otherId = "223456789012345678";

function environment() {
  return {
    DISCORD_CLIENT_ID: "1585424964369125507",
    DISCORD_GUILD_ID: "1283030823104282657",
    DISCORD_CLIENT_SECRET: "test-secret",
    DISCORD_BOT_TOKEN: "test-bot-token",
    SESSION_SECRET: "a-test-session-secret-with-more-than-32-characters",
    ADMIN_DISCORD_ID: adminId,
    ASSETS: { fetch: async () => new Response("portal", { headers: { "Content-Type": "text/html" } }) },
  };
}

function discordUser(id) {
  return { id, username: id === adminId ? "owner" : "visitor", global_name: id === adminId ? "Florowan" : "Visitor" };
}

async function login(env, id = adminId) {
  const start = await handleRequest(new Request(`${origin}/api/auth/start`), env);
  assert.equal(start.status, 302);
  const authorize = new URL(start.headers.get("Location"));
  assert.equal(authorize.hostname, "discord.com");
  assert.equal(authorize.searchParams.get("scope"), "identify");
  const stateCookie = start.headers.get("Set-Cookie").split(";")[0];
  const state = authorize.searchParams.get("state");
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/oauth2/token")) return Response.json({ access_token: "test-access-token" });
    if (url.endsWith("/users/@me")) return Response.json(discordUser(id));
    throw new Error(`Unexpected Discord URL: ${url}`);
  };
  const callback = await handleRequest(new Request(`${origin}/api/auth/callback?code=example&state=${state}&iss=https%3A%2F%2Fdiscord.com`, { headers: { Cookie: stateCookie } }), env, fetcher);
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("Location"), "/");
  assert.equal(calls.length, 2);
  const sessionCookie = callback.headers.getSetCookie().find((value) => value.startsWith("__Host-fw_session=")).split(";")[0];
  assert.match(sessionCookie, /^__Host-fw_session=[A-Za-z0-9._-]+$/);
  return sessionCookie;
}

test("unconfigured portal never starts an OAuth login", async () => {
  const response = await handleRequest(new Request(`${origin}/api/auth/start`), {});
  assert.equal(response.status, 503);
  assert.match(await response.text(), /not configured/);
});

test("OAuth callback rejects a mismatched state before contacting Discord", async () => {
  const response = await handleRequest(new Request(`${origin}/api/auth/callback?code=example&state=wrong`, { headers: { Cookie: "__Host-fw_oauth_state=expected" } }), environment(), () => { throw new Error("Discord must not be called"); });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/?error=login_failed");
});

test("signed login shows a verified active booster and owner-only list", async () => {
  const env = environment();
  const sessionCookie = await login(env);
  const fetcher = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bot test-bot-token");
    if (url.endsWith(`/members/${adminId}`)) return Response.json({ premium_since: "2026-12-01T12:00:00Z" });
    if (url.includes("/members?")) return Response.json([
      { user: discordUser(adminId), premium_since: "2026-12-01T12:00:00Z" },
      { user: discordUser(otherId), premium_since: null },
    ]);
    throw new Error(`Unexpected Discord URL: ${url}`);
  };
  const accountResponse = await handleRequest(new Request(`${origin}/api/me`, { headers: { Cookie: sessionCookie } }), env, fetcher);
  assert.equal(accountResponse.status, 200);
  const account = await accountResponse.json();
  assert.equal(account.booster, true);
  assert.equal(account.tier, "booster");
  assert.equal(account.premiumAvailable, false);
  assert.equal(account.admin, true);
  const listResponse = await handleRequest(new Request(`${origin}/api/admin/boosters`, { headers: { Cookie: sessionCookie } }), env, fetcher);
  assert.equal(listResponse.status, 200);
  const list = await listResponse.json();
  assert.deepEqual(list.boosters.map((booster) => booster.id), [adminId]);
  assert.equal(list.nextCursor, null);
});

test("tampered session is rejected and nonowners cannot list boosters", async () => {
  const env = environment();
  const otherCookie = await login(env, otherId);
  const forbidden = await handleRequest(new Request(`${origin}/api/admin/boosters`, { headers: { Cookie: otherCookie } }), env, () => { throw new Error("Discord must not be called"); });
  assert.equal(forbidden.status, 403);
  const tampered = `${otherCookie.slice(0, -1)}${otherCookie.endsWith("a") ? "b" : "a"}`;
  const unauthorized = await handleRequest(new Request(`${origin}/api/me`, { headers: { Cookie: tampered } }), env, () => { throw new Error("Discord must not be called"); });
  assert.equal(unauthorized.status, 401);
});

test("missing member is public; Discord failures do not falsely report public status", async () => {
  const env = environment();
  const cookie = await login(env, otherId);
  const request = new Request(`${origin}/api/me`, { headers: { Cookie: cookie } });
  const missing = await handleRequest(request, env, async () => new Response(null, { status: 404 }));
  assert.deepEqual({ member: (await missing.json()).member, status: missing.status }, { member: false, status: 200 });
  const failure = await handleRequest(request, env, async () => new Response(null, { status: 429 }));
  assert.equal(failure.status, 503);
});

test("owner booster list paginates without exposing nonboosters", async () => {
  const env = environment();
  const cookie = await login(env);
  const members = Array.from({ length: 1000 }, (_, index) => ({
    user: { id: String(300000000000000000n + BigInt(index)), username: `member-${index}` },
    premium_since: index === 3 ? "2026-12-01T12:00:00Z" : null,
  }));
  const response = await handleRequest(new Request(`${origin}/api/admin/boosters`, { headers: { Cookie: cookie } }), env, async () => Response.json(members));
  const result = await response.json();
  assert.equal(result.boosters.length, 1);
  assert.equal(result.nextCursor, members.at(-1).user.id);
});

test("logout clears the signed session cookie", async () => {
  const response = await handleRequest(new Request(`${origin}/api/auth/logout`, { method: "POST" }), environment());
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Set-Cookie"), /__Host-fw_session=; Path=\/; Max-Age=0; HttpOnly; Secure; SameSite=Lax/);
});
