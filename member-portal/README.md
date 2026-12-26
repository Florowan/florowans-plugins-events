# Florowans member portal (prepared, not deployed)

This separate Cloudflare Worker will handle Discord sign-in and show a visitor's current server-boost status. The server owner can page through the full member list and see current boosters. GitHub Pages continues to serve the existing public website until this portal is configured and deployed. Netlify is not used.

## Access rules

- Planned order: Premium, then active Discord boosters, then public.
- Exact timing is undecided. The portal does not grant early downloads yet.
- Premium checkout is not implemented. No purchase button is shown.
- Plugin files and private download hosting are not configured. Do not put early-access JARs in public GitHub Releases.

## What is needed before deployment

1. A Cloudflare account on its Free plan. Confirm the current Free plan limits in Cloudflare before deploying.
2. In the Discord application whose client ID is in `wrangler.jsonc`, register the exact redirect URI `https://<worker-host>/api/auth/callback`. Replace `<worker-host>` with the actual Cloudflare Workers hostname after it is known.
3. Ensure the bot is in Discord server `1283030823104282657`. Enable the **Server Members Intent** (`GUILD_MEMBERS`) in the Discord Developer Portal for the full booster list.
4. Configure `ADMIN_DISCORD_ID` to the owner's Discord user ID. Only that ID can open the private full booster list.
5. Add `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, and a random 32+ character `SESSION_SECRET` as Cloudflare Worker secrets. Enter them in Cloudflare or through an interactive secret command. Never place secrets in this repository or chat.
6. Deploy the portal, verify a real Discord login, a nonbooster account, a booster account, owner-only booster listing, and logout. Only after these checks should the public website link to it.

`wrangler.jsonc` contains only the public Discord application and server IDs. The Worker uses a short-lived, signed, HttpOnly cookie; it never stores the Discord OAuth access token or bot token in the browser. The member status is checked with Discord on each account request. The owner booster list requires a bot that can list guild members and may require multiple pages for large servers.

## Local checks

From this directory, run `npm test` with Node.js 22 or newer. No packages need to be installed for the tests.
