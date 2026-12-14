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
  t.contactEmail = 'contact@team2714.com';
  return t.evaluate()
    .setTitle('2714 Team Manager')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

// Wraps an endpoint so errors come back as {ok:false, error} instead of a thrown stack trace.
function api_wrap_(fn) {
  try {
    return { ok: true, data: fn() };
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
