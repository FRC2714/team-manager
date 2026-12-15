# Discord relay runbook

## Why it exists
Discord refuses guild and channel requests that come from Google's servers (HTTP 403, Discord code 40333
"internal network error"). Only `GET /users/@me` gets through. Apps Script cannot avoid Google's servers, so
every Discord call goes through a small Cloudflare Worker, the relay.

## What it is
- Code: `relay/worker.mjs` in this repo. Tests: `test/relay.test.js` (`npm test`).
- Cloudflare account: manager@team2714.com (free plan). Worker name `team2714-discord-relay`.
- Address: https://team2714-discord-relay.manager-33d.workers.dev (in `_config` as `discord_relay_url`).
- It holds **no secrets** and has no variables or bindings. Apps Script sends the bot token (and, for
  Connect Discord, the OAuth client secret) with each request, exactly as it would send them to Discord.
- It forwards only: requests signed with our bot's token (the bot id is read from the token) to
  `/users/@me`, `/users/@me/channels`, `/channels/...` and `/guilds/(guild id)/...`; the OAuth code
  exchange for our application id; and `GET /users/@me` with a member's own OAuth token. Everything else gets 403.
- Cloudflare logging (Observability > Logs) is **off** so request headers are never stored. Keep it off.

## Check it
- Open the address in a browser: it should say "2714 Discord relay".
- In the Apps Script editor run `discordSmokeTest`: it logs "Sending through the relay", the roles, and
  "Discord OK: posted and deleted message ...".

## Change or redeploy the code
1. Edit `relay/worker.mjs`, run `npm test`, commit and push.
2. Cloudflare dashboard (signed in as manager@) > Workers & Pages > team2714-discord-relay > Edit code.
3. Replace all of `worker.js` with the file contents, put the real `APP_ID` and `GUILD_ID` in (from the
   Settings page: discord_app_id and discord_guild_id; they are kept out of this public repo), click Deploy.
   (The dashboard editor was set to no auto-close and no autocomplete so typed code comes through exactly.)

## If the relay is down
Discord posts, reactions, nudges and cutoffs fail and the posts are marked `failed`; nothing is lost.
Fix the relay, then use Rerun on the Attendance page. To try Discord directly, clear `discord_relay_url`
on the Settings page (expect 40333 errors from Google's servers).

## If the bot token is rotated
Nothing changes here. Paste the new token in Script Properties as `DISCORD_BOT_TOKEN` only.
