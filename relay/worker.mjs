// Discord relay for the 2714 Team Manager (Cloudflare Worker).
//
// Why: Discord answers guild and channel requests from Google's servers with 403 40333, so Apps Script
// cannot reach them directly. Apps Script sends the same request here and this Worker forwards it.
//
// This Worker holds NO secrets. Apps Script keeps the bot token and the OAuth client secret in Script
// Properties and sends them with each request, as it would to Discord. The Worker only forwards requests
// that belong to our bot and our server, and it never logs headers or bodies.
//
// Paste this whole file into the Cloudflare dashboard editor (Workers > Create > Hello World > Edit code).

export const APP_ID = 'YOUR_APP_ID';      // 2714 Team Manager application (and bot user) id
export const GUILD_ID = 'YOUR_GUILD_ID';  // BBQ Robotics server id
// The real ids are kept out of this public repo. Before pasting into Cloudflare, replace both with
// discord_app_id and discord_guild_id from the web app's Settings page.
const DISCORD = 'https://discord.com';

// The first dot-separated part of a bot token is the bot's user id in base64.
export function botIdFromToken(token) {
  const first = String(token || '').split('.')[0];
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(first)) return '';
  try {
    const b64 = first.replace(/-/g, '+').replace(/_/g, '/');
    return atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  } catch (e) {
    return '';
  }
}

// Pure decision: is this request one the relay may forward? Returns '' if allowed, else the reason.
export function checkRequest(method, path, authorization, formBody) {
  method = String(method || '').toUpperCase();
  if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) return 'method not allowed';
  if (!/^\/api\/v10\/[A-Za-z0-9_@%:.\/-]*(\?[A-Za-z0-9_=&%.-]*)?$/.test(path) || path.includes('..')) return 'bad path';
  const p = path.replace(/\?.*$/, '');
  const auth = String(authorization || '');

  // OAuth code exchange for "Connect Discord": only for our application.
  if (p === '/api/v10/oauth2/token') {
    if (method !== 'POST') return 'method not allowed';
    const params = new URLSearchParams(formBody || '');
    return params.get('client_id') === APP_ID ? '' : 'not our application';
  }
  // A linked member's own profile, with their short-lived OAuth token.
  if (auth.startsWith('Bearer ')) {
    return method === 'GET' && p === '/api/v10/users/@me' ? '' : 'bearer tokens may only read /users/@me';
  }
  if (!auth.startsWith('Bot ')) return 'missing bot token';
  if (botIdFromToken(auth.slice(4)) !== APP_ID) return 'not our bot';

  if (p === '/api/v10/users/@me' || p === '/api/v10/users/@me/channels') return '';
  if (p.startsWith('/api/v10/channels/')) return '';
  if (p === '/api/v10/guilds/' + GUILD_ID || p.startsWith('/api/v10/guilds/' + GUILD_ID + '/')) return '';
  return 'path not allowed';
}

const PASS_REQUEST = ['authorization', 'content-type', 'x-audit-log-reason'];
const PASS_RESPONSE = ['content-type', 'retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining',
  'x-ratelimit-reset', 'x-ratelimit-reset-after', 'x-ratelimit-bucket', 'x-ratelimit-global', 'x-ratelimit-scope'];

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname + url.search;
    if (url.pathname === '/' && request.method === 'GET') return new Response('2714 Discord relay\n');
    const body = ['GET', 'DELETE'].includes(request.method) ? undefined : await request.text();
    const reason = checkRequest(request.method, path, request.headers.get('authorization'),
      url.pathname === '/api/v10/oauth2/token' ? body : '');
    if (reason) {
      return new Response(JSON.stringify({ code: 0, message: 'relay: ' + reason }), {
        status: 403, headers: { 'content-type': 'application/json' } });
    }
    const headers = new Headers({ 'user-agent': 'DiscordBot (https://team2714.com, 1.0)' });
    for (const h of PASS_REQUEST) { const v = request.headers.get(h); if (v) headers.set(h, v); }
    const res = await fetch(DISCORD + path, { method: request.method, headers, body });
    const out = new Headers();
    for (const h of PASS_RESPONSE) { const v = res.headers.get(h); if (v) out.set(h, v); }
    return new Response(await res.text(), { status: res.status, headers: out });
  },
};
