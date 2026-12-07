// Sign-in with Google Identity Services. The client sends an ID token once; we verify it with
// Google's tokeninfo endpoint and cache a random session id for up to 1 hour.
// Every server call passes the session id; auth_require() resolves the caller and checks roles.

var AUTH_SESSION_SECONDS = 3600;

function auth_signIn(idToken) {
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return { ok: false, reason: 'invalid_token' };
  var check = checkTokenClaims(JSON.parse(resp.getContentText()), cfg_secret('GIS_CLIENT_ID'), Math.floor(Date.now() / 1000));
  if (!check.ok) return { ok: false, reason: check.reason };
  var sessionId = Utilities.getUuid();
  CacheService.getScriptCache().put('sess_' + sessionId, check.email, AUTH_SESSION_SECONDS);
  return { ok: true, sessionId: sessionId, me: auth_publicAccess_(auth_access_(check.email)) };
}

function auth_signOut(sessionId) {
  if (sessionId) CacheService.getScriptCache().remove('sess_' + sessionId);
}

function auth_access_(email) {
  var a = resolveAccess({
    email: email,
    rolesRows: db_all('Roles'),
    people: db_all('People'),
    households: db_all('Households'),
    now: new Date()
  });
  a.email = email;
  return a;
}

// Resolves the caller or throws. allowed: optional list of roles, any one of which is enough.
function auth_require(sessionId, allowed) {
  var email = sessionId ? CacheService.getScriptCache().get('sess_' + sessionId) : null;
  if (!email) throw new Error('SESSION_EXPIRED');
  var access = auth_access_(email);
  if (!access.known) throw new Error('NOT_ON_ROSTER');
  if (allowed && allowed.length && !allowed.some(function (r) { return hasRole(access, r); })) throw new Error('FORBIDDEN');
  return access;
}

// What the client may know about the signed-in user.
function auth_publicAccess_(a) {
  return { known: a.known, email: a.email, person_id: a.person_id, roles: a.roles, mentorViewOnly: a.mentorViewOnly, chaperoneActive: a.chaperoneActive };
}
