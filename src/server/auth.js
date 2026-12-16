// Sign-in. Two ways in, both ending in a random session id cached for up to 1 hour:
// 1. team2714.com accounts: Apps Script reports the visitor's email for users in the owner's domain,
//    so doGet signs them in directly (auth_autoSession_).
// 2. Everyone else (parents' personal accounts): an OpenID Connect redirect to Google that returns an
//    ID token in the URL fragment. We verify it with Google's tokeninfo endpoint, check the audience,
//    and require a nonce we issued in doGet that has not been used yet (blocks replayed tokens).
// Every server call passes the session id; auth_require() resolves the caller and checks roles.

var AUTH_SESSION_SECONDS = 3600;
var AUTH_NONCE_SECONDS = 900;
var AUTH_TEAM_DOMAIN = 'team2714.com';

function auth_createSession_(email) {
  var sessionId = Utilities.getUuid();
  CacheService.getScriptCache().put('sess_' + sessionId, email, AUTH_SESSION_SECONDS);
  return sessionId;
}

// A fresh one-time nonce for the sign-in link on this page load.
function auth_newNonce_() {
  var nonce = Utilities.getUuid();
  CacheService.getScriptCache().put('nonce_' + nonce, '1', AUTH_NONCE_SECONDS);
  return nonce;
}

// Session for a signed-in team2714.com visitor, or '' for anyone else.
function auth_autoSession_() {
  var active = '';
  try { active = Session.getActiveUser().getEmail(); } catch (e) { active = ''; }
  var email = autoSignInEmail(active, AUTH_TEAM_DOMAIN);
  if (!email) return '';
  var access = auth_access_(email);
  act_logSignIn_(email, access.known ? 'sign_in' : 'refused', 'team_account', access.known ? '' : 'not_on_roster', access);
  return auth_createSession_(email);
}

// The signed-in person as JSON for the page, or '' (the page then asks with api_me).
function auth_sessionMe_(sessionId) {
  if (!sessionId) return '';
  try { return JSON.stringify(auth_publicAccess_(auth_require(sessionId))); } catch (e) { return ''; }
}

function auth_signIn(idToken) {
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) return auth_refused_('', 'invalid_token');
  var claims = JSON.parse(resp.getContentText());
  var check = checkTokenClaims(claims, cfg_secret('GIS_CLIENT_ID'), Math.floor(Date.now() / 1000), { requireNonce: true });
  if (!check.ok) return auth_refused_(claims.email, check.reason);
  var cache = CacheService.getScriptCache();
  // No script lock here: a nightly job can hold it for minutes, and a double use of the same nonce
  // in the same instant could only come from the token's own holder.
  if (!cache.get('nonce_' + check.nonce)) return auth_refused_(check.email, 'stale_nonce');
  cache.remove('nonce_' + check.nonce);
  var sessionId = auth_createSession_(check.email);
  var access = auth_access_(check.email);
  act_logSignIn_(check.email, access.known ? 'sign_in' : 'refused', 'google', access.known ? '' : 'not_on_roster', access);
  return { ok: true, sessionId: sessionId, me: auth_publicAccess_(access) };
}

function auth_refused_(email, reason) {
  act_logSignIn_(email, 'refused', 'google', reason);
  return { ok: false, reason: reason };
}

function auth_signOut(sessionId) {
  if (!sessionId) return;
  var cache = CacheService.getScriptCache();
  var email = cache.get('sess_' + sessionId);
  cache.remove('sess_' + sessionId);
  if (email) act_logSignIn_(email, 'sign_out', '');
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
