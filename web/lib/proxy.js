// Shared by the Cloudflare Pages Functions (web/functions) and the local test server (scripts/serve-web.js).
// The pages at app.team2714.com send every server call to /api; this passes it to the Apps Script web app's
// doPost and returns the answer. It holds no secrets: the session id travels inside the call, as before.

export const DEFAULT_EXEC_URL = 'https://script.google.com/macros/s/AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn/exec';
const ENDPOINT = /^api_[A-Za-z0-9]+$/;
const MAX_BODY = 30 * 1024 * 1024; // uploads (receipts, card photos) travel as base64 inside a call

// Calls doPost. Apps Script answers a POST with a 302 to a one-time googleusercontent.com URL that holds the
// result, so the redirect is followed by hand as a GET.
export async function callAppsScript(execUrl, fn, args, fetchImpl = fetch) {
  let res = await fetchImpl(execUrl, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ fn, args })
  });
  for (let hops = 0; res.status >= 300 && res.status < 400 && hops < 3; hops++) {
    const next = res.headers.get('Location');
    if (!next || !/^https:\/\/([a-z0-9-]+\.)*(google|googleusercontent)\.com\//.test(next)) throw new Error('unexpected redirect');
    res = await fetchImpl(next, { method: 'GET', redirect: 'manual' });
  }
  if (res.status !== 200) throw new Error('Apps Script answered ' + res.status);
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { throw new Error('Apps Script did not answer with JSON'); }
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

// POST /api with {fn, args}. upstream(fn, args) returns doPost's {result} or {error}.
export async function handleApi(request, upstream) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return json({ error: 'too_large' }, 413);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad_request' }, 400); }
  if (!body || !ENDPOINT.test(String(body.fn)) || !Array.isArray(body.args)) return json({ error: 'bad_request' }, 400);
  try {
    return json(await upstream(body.fn, body.args));
  } catch (e) {
    console.error('api ' + body.fn + ': ' + e.message);
    return json({ error: 'upstream' }, 502);
  }
}

// GET /signin: asks Apps Script for a fresh Google sign-in link (it issues the one-time nonce) and goes there.
// Google sends the person back to this site's root with the ID token in the URL fragment.
export async function handleSignIn(request, upstream) {
  const back = new URL(request.url).origin + '/';
  let link = '';
  try { link = (await upstream('api_signInUrl', [back])).result || ''; } catch (e) { console.error('signin: ' + e.message); }
  if (!/^https:\/\/accounts\.google\.com\//.test(link)) {
    return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div style="font:16px system-ui;max-width:520px;margin:40px auto;padding:0 16px">' +
      '<h1>Sign-in is not available</h1><p>Try again in a minute. If it keeps happening, email <a href="mailto:contact@team2714.com">contact@team2714.com</a>.</p><p><a href="/">Back</a></p></div>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  return new Response(null, { status: 302, headers: { Location: link, 'Cache-Control': 'no-store' } });
}
