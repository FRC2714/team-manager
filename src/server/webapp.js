// Web app entry point and the server endpoints the client calls via google.script.run.
// Every endpoint takes the session id first and checks the caller's role.

// The production deployment's URL. It is also the sign-in redirect URI registered on the OAuth client,
// so it must not change: ship updates with `clasp update-deployment <id>`, never a new deployment.
var WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn/exec';

function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.state && (q.code || q.error)) return hdl_discordCallback_(q); // Discord account link
  var t = HtmlService.createTemplateFromFile('client/index');
  var clientId = cfg_secretOptional('GIS_CLIENT_ID');
  t.signInUrl = clientId ? buildSignInUrl({ clientId: clientId, redirectUri: WEBAPP_URL, nonce: auth_newNonce_() }) : '';
  t.autoSession = auth_autoSession_();
  t.me = auth_sessionMe_(t.autoSession); // saves the page asking who is signed in
  t.contactEmail = 'contact@team2714.com';
  return t.evaluate()
    .setTitle('2714 Team Manager')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// The team's own address for the app (docs/web-domain.md). Cloudflare Pages serves the same pages there
// and passes each server call to doPost. It is the second sign-in redirect URI on the OAuth client.
var APP_DOMAIN_URL = 'https://app.team2714.com/';

// Server calls from app.team2714.com: body {fn, args}. Only api_* endpoints can be called, the same ones
// the pages call with google.script.run, and each still checks the session and role itself.
function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = { result: web_call_(req.fn, req.args) };
  } catch (err) {
    console.error('doPost: ' + (err && err.message));
    out = { error: 'bad_request' };
  }
  return ContentService.createTextOutput(JSON.stringify(out === undefined ? {} : out)).setMimeType(ContentService.MimeType.JSON);
}

function web_call_(fn, args) {
  if (!/^api_[A-Za-z0-9]+$/.test(String(fn))) throw new Error('not an endpoint: ' + String(fn).slice(0, 40));
  var f = globalThis[fn];
  if (typeof f !== 'function') throw new Error('not an endpoint: ' + fn);
  if (args !== undefined && !Array.isArray(args)) throw new Error('args must be a list');
  return f.apply(null, args || []);
}

// A fresh Google sign-in link for app.team2714.com (its pages are static, so they ask for one).
function api_signInUrl(redirectUri) {
  var clientId = cfg_secretOptional('GIS_CLIENT_ID');
  if (!clientId || [WEBAPP_URL, APP_DOMAIN_URL].indexOf(redirectUri) < 0) return '';
  return buildSignInUrl({ clientId: clientId, redirectUri: redirectUri, nonce: auth_newNonce_() });
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

// Wraps an endpoint so errors come back as {ok:false, error} instead of a thrown stack trace.
// ms and reads (sheet tabs read, not counting cached ones) show up in the browser console for tuning.
function api_wrap_(fn) {
  var t0 = Date.now();
  try {
    var data = fn();
    return { ok: true, data: data, ms: Date.now() - t0, reads: DB_.reads };
  } catch (e) {
    var msg = String(e && e.message || e);
    var known = ['SESSION_EXPIRED', 'NOT_ON_ROSTER', 'FORBIDDEN'];
    // Errors thrown as 'USER: ...' are written for the person using the app and shown as-is.
    if (msg.indexOf('USER: ') === 0) return { ok: false, error: msg.slice(6) };
    if (known.indexOf(msg) < 0) { console.error(msg); msg = 'Something went wrong. Try again, or tell a manager.'; }
    return { ok: false, error: msg };
  }
}

function api_signIn(idToken) {
  try {
    return auth_signIn(idToken);
  } catch (e) {
    console.error('signIn: ' + e.message);
    return { ok: false, reason: 'server_error' };
  }
}

function api_signOut(sessionId) { auth_signOut(sessionId); return { ok: true }; }

function api_me(sessionId) {
  return api_wrap_(function () { return auth_publicAccess_(auth_require(sessionId)); });
}
