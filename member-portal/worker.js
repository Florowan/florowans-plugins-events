const API = "https://discord.com/api/v10";
const SESSION_COOKIE = "__Host-fw_session";
const STATE_COOKIE = "__Host-fw_oauth_state";
const SESSION_SECONDS = 24 * 60 * 60;

const encoder = new TextEncoder();

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function getCookie(request, name) {
  const entry = (request.headers.get("Cookie") || "").split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : null;
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid encoding");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
  if (base64url(bytes) !== value) throw new Error("Noncanonical encoding");
  return bytes;
}

function secureEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

async function makeSession(user, secret) {
  const payload = base64url(encoder.encode(JSON.stringify({ id: user.id, name: user.global_name || user.username, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  return `${payload}.${base64url(await hmac(secret, payload))}`;
}

async function readSession(request, secret) {
  const value = getCookie(request, SESSION_COOKIE);
  if (!value || !secret) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra) return null;
  try {
    if (!secureEqual(decodeBase64url(signature), await hmac(secret, payload))) return null;
    const user = JSON.parse(new TextDecoder().decode(decodeBase64url(payload)));
    if (!/^\d{16,22}$/.test(user.id) || typeof user.name !== "string" || user.exp <= Math.floor(Date.now() / 1000)) return null;
    return user;
  } catch {
    return null;
  }
}

function configured(env, needBot = false) {
  return /^\d{16,22}$/.test(env.DISCORD_CLIENT_ID || "") &&
    /^\d{16,22}$/.test(env.DISCORD_GUILD_ID || "") &&
    typeof env.DISCORD_CLIENT_SECRET === "string" && !!env.DISCORD_CLIENT_SECRET &&
    typeof env.SESSION_SECRET === "string" && env.SESSION_SECRET.length >= 32 &&
    (!needBot || !!env.DISCORD_BOT_TOKEN);
}

function callbackUrl(request) {
  return `${new URL(request.url).origin}/api/auth/callback`;
}

function redirectHome(error, cookies = []) {
  const response = new Response(null, { status: 303, headers: { Location: error ? `/?error=${error}` : "/" } });
  for (const value of cookies) response.headers.append("Set-Cookie", value);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function startLogin(request, env) {
  if (!configured(env)) return json({ error: "Login is not configured yet." }, 503);
  const random = new Uint8Array(32);
  crypto.getRandomValues(random);
  const state = base64url(random);
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: "code", redirect_uri: callbackUrl(request), scope: "identify", state }).toString();
  return new Response(null, { status: 302, headers: { Location: url.href, "Set-Cookie": cookie(STATE_COOKIE, state, 600), "Cache-Control": "no-store" } });
}

async function finishLogin(request, env, fetcher) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const expected = getCookie(request, STATE_COOKIE);
  const clearState = cookie(STATE_COOKIE, "", 0);
  if (!configured(env) || !state || !expected || !secureEqual(encoder.encode(state), encoder.encode(expected)) || !code || (url.searchParams.has("iss") && url.searchParams.get("iss") !== "https://discord.com")) {
    return redirectHome("login_failed", [clearState]);
  }
  try {
    const tokenResponse = await fetcher(`${API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: callbackUrl(request) }),
    });
    if (!tokenResponse.ok) throw new Error("Discord token exchange failed");
    const token = await tokenResponse.json();
    if (typeof token.access_token !== "string" || !token.access_token) throw new Error("Discord token missing");
    const userResponse = await fetcher(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!userResponse.ok) throw new Error("Discord user lookup failed");
    const user = await userResponse.json();
    if (!/^\d{16,22}$/.test(user.id || "") || typeof user.username !== "string") throw new Error("Invalid Discord user");
    const session = await makeSession(user, env.SESSION_SECRET);
    return redirectHome(null, [clearState, cookie(SESSION_COOKIE, session, SESSION_SECONDS)]);
  } catch {
    return redirectHome("login_unavailable", [clearState]);
  }
}

async function discordMember(env, userId, fetcher) {
  const response = await fetcher(`${API}/guilds/${env.DISCORD_GUILD_ID}/members/${userId}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Discord member lookup failed: ${response.status}`);
  return response.json();
}

async function getAccount(request, env, fetcher) {
  if (!configured(env, true)) return json({ error: "Member status is not configured yet." }, 503);
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return json({ error: "Sign in with Discord to continue." }, 401);
  try {
    const member = await discordMember(env, user.id, fetcher);
    return json({ user: { id: user.id, name: user.name }, member: !!member, booster: !!member?.premium_since, boostedSince: member?.premium_since || null, tier: member?.premium_since ? "booster" : "public", premiumAvailable: false, admin: user.id === env.ADMIN_DISCORD_ID });
  } catch {
    return json({ error: "Discord status is temporarily unavailable. Please try again." }, 503);
  }
}

async function listBoosters(request, env, fetcher) {
  if (!configured(env, true) || !/^\d{16,22}$/.test(env.ADMIN_DISCORD_ID || "")) return json({ error: "Booster list is not configured yet." }, 503);
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return json({ error: "Sign in with Discord to continue." }, 401);
  if (user.id !== env.ADMIN_DISCORD_ID) return json({ error: "Not authorized." }, 403);
  const after = new URL(request.url).searchParams.get("after");
  if (after && !/^\d{16,22}$/.test(after)) return json({ error: "Invalid page cursor." }, 400);
  const url = new URL(`${API}/guilds/${env.DISCORD_GUILD_ID}/members`);
  url.searchParams.set("limit", "1000");
  if (after) url.searchParams.set("after", after);
  try {
    const response = await fetcher(url.href, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
    if (!response.ok) throw new Error(`Discord member list failed: ${response.status}`);
    const members = await response.json();
    if (!Array.isArray(members)) throw new Error("Invalid Discord member list");
    const boosters = members.filter((member) => member.premium_since && /^\d{16,22}$/.test(member.user?.id || "")).map((member) => ({ id: member.user.id, name: member.nick || member.user.global_name || member.user.username, boostedSince: member.premium_since }));
    const lastId = members.at(-1)?.user?.id;
    return json({ boosters, nextCursor: members.length === 1000 && /^\d{16,22}$/.test(lastId || "") ? lastId : null });
  } catch {
    return json({ error: "Booster list is temporarily unavailable. Check the bot and GUILD_MEMBERS intent." }, 503);
  }
}

function logout() {
  return new Response(null, { status: 204, headers: { "Set-Cookie": cookie(SESSION_COOKIE, "", 0), "Cache-Control": "no-store" } });
}

export async function handleRequest(request, env, fetcher = fetch) {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/auth/start" && request.method === "GET") return startLogin(request, env);
  if (pathname === "/api/auth/callback" && request.method === "GET") return finishLogin(request, env, fetcher);
  if (pathname === "/api/me" && request.method === "GET") return getAccount(request, env, fetcher);
  if (pathname === "/api/admin/boosters" && request.method === "GET") return listBoosters(request, env, fetcher);
  if (pathname === "/api/auth/logout" && request.method === "POST") return logout();
  if (pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, headers });
}

export default { fetch: handleRequest };
