// app.team2714.com: doPost in Apps Script, the Cloudflare proxy (web/lib/proxy.js) and the static build.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MGR = 'dana@team2714.com';
const post = (e, body) => { e.fresh(); const out = e.g.doPost({ postData: { contents: JSON.stringify(body) } }); assert.strictEqual(out.mime, 'json'); return JSON.parse(out.text); };

function setup() {
  const e = fake('2026-12-14T12:00:00-06:00');
  e.seed('_config', [{ key: 'season', value: '2027' }]);
  e.seed('People', [{ person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'K', status: 'active', team_email: MGR, screening_expires: '2028-08-01' }]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }]);
  e.signIn(MGR);
  return e;
}

test('doPost runs api_ endpoints with their own session checks', () => {
  const e = setup();
  const me = post(e, { fn: 'api_me', args: [MGR] }).result;
  assert.strictEqual(me.ok, true);
  assert.strictEqual(me.data.email, MGR);
  assert.strictEqual(post(e, { fn: 'api_me', args: ['nobody'] }).result.error, 'SESSION_EXPIRED');
});

test('doPost refuses anything that is not an api_ endpoint', () => {
  const e = setup();
  for (const fn of ['db_all', 'doGet', 'api_wrap_', 'api_me.constructor', '__proto__', '']) {
    assert.deepStrictEqual(post(e, { fn, args: [] }), { error: 'bad_request' }, fn);
  }
  assert.deepStrictEqual(post(e, { fn: 'api_me', args: 'x' }), { error: 'bad_request' });
  e.fresh();
  assert.deepStrictEqual(JSON.parse(e.g.doPost({ postData: { contents: 'not json' } }).text), { error: 'bad_request' });
});

test('sign-in links only go back to our own two addresses', () => {
  const e = setup();
  e.props.GIS_CLIENT_ID = 'client.apps.googleusercontent.com';
  const link = post(e, { fn: 'api_signInUrl', args: ['https://app.team2714.com/'] }).result;
  assert.match(link, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  assert.strictEqual(new URL(link).searchParams.get('redirect_uri'), 'https://app.team2714.com/');
  assert.ok(new URL(link).searchParams.get('nonce'));
  assert.strictEqual(post(e, { fn: 'api_signInUrl', args: ['https://evil.example/'] }).result, '');
});

test('links in emails and Discord use app_url once it is set', () => {
  const e = setup();
  e.fresh();
  assert.match(e.g.mem_appUrl_(), /\/exec$/);
  e.seed('_config', [{ key: 'app_url', value: 'https://app.team2714.com/' }]);
  e.fresh();
  assert.strictEqual(e.g.mem_appUrl_(), 'https://app.team2714.com/');
});

// The proxy, with Apps Script's POST-then-redirect answer faked.
function fakeFetch(result, calls) {
  return async (url, opts) => {
    calls.push({ url, method: opts.method, body: opts.body });
    if (opts.method === 'POST') return new Response(null, { status: 302, headers: { Location: 'https://script.googleusercontent.com/macros/echo?user_content_key=k' } });
    return new Response(JSON.stringify(result), { status: 200 });
  };
}

test('the proxy follows Apps Script\'s redirect and passes the answer back', async () => {
  const { callAppsScript, handleApi } = await import('../web/lib/proxy.js');
  const calls = [];
  const out = await callAppsScript('https://script.google.com/macros/s/x/exec', 'api_me', ['s1'], fakeFetch({ result: { ok: true } }, calls));
  assert.deepStrictEqual(out, { result: { ok: true } });
  assert.deepStrictEqual(calls.map((c) => c.method), ['POST', 'GET']);
  assert.deepStrictEqual(JSON.parse(calls[0].body), { fn: 'api_me', args: ['s1'] });

  const req = (body, headers = {}) => new Request('https://app.team2714.com/api', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
  const seen = [];
  const up = async (fn, args) => { seen.push(fn); return { result: args.length }; };
  assert.deepStrictEqual(await (await handleApi(req({ fn: 'api_me', args: [1, 2] }), up)).json(), { result: 2 });
  assert.strictEqual((await handleApi(req({ fn: 'db_all', args: [] }), up)).status, 400);
  assert.strictEqual((await handleApi(req({ fn: 'api_me' }), up)).status, 400);
  assert.strictEqual((await handleApi(req({ fn: 'api_me', args: [] }, { Origin: 'https://evil.example' }), up)).status, 403);
  assert.strictEqual((await handleApi(new Request('https://app.team2714.com/api'), up)).status, 405);
  assert.deepStrictEqual(seen, ['api_me']);
  const down = async () => { throw new Error('boom'); };
  const err = console.error; console.error = () => {};
  try { assert.strictEqual((await handleApi(req({ fn: 'api_me', args: [] }), down)).status, 502); } finally { console.error = err; }
});

test('the proxy will not follow a redirect away from Google', async () => {
  const { callAppsScript } = await import('../web/lib/proxy.js');
  const evil = async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/x' } });
  await assert.rejects(callAppsScript('https://script.google.com/x', 'api_me', [], evil), /unexpected redirect/);
});

test('/signin sends people to Google, or explains when it cannot', async () => {
  const { handleSignIn } = await import('../web/lib/proxy.js');
  const got = [];
  const ok = await handleSignIn(new Request('https://app.team2714.com/signin'), async (fn, args) => { got.push([fn, args]); return { result: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' }; });
  assert.strictEqual(ok.status, 302);
  assert.strictEqual(ok.headers.get('Location'), 'https://accounts.google.com/o/oauth2/v2/auth?x=1');
  assert.deepStrictEqual(got, [['api_signInUrl', ['https://app.team2714.com/']]]);
  const bad = await handleSignIn(new Request('https://app.team2714.com/signin'), async () => ({ result: '' }));
  assert.strictEqual(bad.status, 503);
});

test('the static build has every client part, the shim first, and no template tags', () => {
  const html = require('../scripts/build-web').page();
  assert.ok(!/<\?/.test(html));
  assert.ok(html.indexOf('window.google = {') < html.indexOf('function api(name)'));
  assert.match(html, /signInUrl: "\/signin", autoSession: "", me: ""/);
  assert.match(html, /VIEWS\.settings/);
});
