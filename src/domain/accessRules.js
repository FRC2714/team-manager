// Sign-in claim checks and role resolution (CLAUDE.md sections 3 and 7).

var ROLE_NAMES = ['student', 'student_lead', 'parent', 'mentor', 'manager', 'admin'];

// Claims from Google's tokeninfo endpoint. Returns {ok, email, reason}.
function checkTokenClaims(claims, clientId, nowSec) {
  if (!claims) return { ok: false, reason: 'no_claims' };
  if (!clientId || claims.aud !== clientId) return { ok: false, reason: 'wrong_audience' };
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') return { ok: false, reason: 'wrong_issuer' };
  if (String(claims.email_verified) !== 'true') return { ok: false, reason: 'email_not_verified' };
  if (!(Number(claims.exp) > nowSec)) return { ok: false, reason: 'expired' };
  if (!claims.email) return { ok: false, reason: 'no_email' };
  return { ok: true, email: String(claims.email).toLowerCase() };
}

function parseList(s) {
  return String(s || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
}

function toDate_(v) {
  if (!v) return null;
  var d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function screeningCurrent(person, now) {
  var exp = toDate_(person && person.screening_expires);
  return !!exp && exp.getTime() > now.getTime();
}

// Who is signing in and what they may do.
// input: {email, rolesRows, people, households, now}
// Returns {known, person_id, roles: [...], mentorViewOnly, chaperoneActive}
function resolveAccess(input) {
  var email = String(input.email || '').toLowerCase();
  var now = input.now;
  var rolesRow = (input.rolesRows || []).filter(function (r) { return String(r.email).toLowerCase() === email; })[0] || null;
  var person = null;
  var personId = rolesRow && rolesRow.person_id;
  (input.people || []).forEach(function (p) {
    if (personId ? p.person_id === personId
      : (String(p.team_email).toLowerCase() === email || String(p.personal_email).toLowerCase() === email)) person = person || p;
  });

  var roles = rolesRow ? parseList(rolesRow.roles).filter(function (r) { return ROLE_NAMES.indexOf(r) >= 0; }) : [];

  // Guardians sign in with a personal Google account listed on their household.
  var isGuardian = (input.households || []).some(function (h) { return parseList(h.signin_emails).indexOf(email) >= 0; });
  if (isGuardian && roles.indexOf('parent') < 0) roles.push('parent');

  // Active students signing in with their team account.
  if (!rolesRow && person && person.type === 'student' && person.status === 'active' &&
      String(person.team_email).toLowerCase() === email) roles.push('student');

  if (person && person.status && person.status !== 'active' && roles.indexOf('admin') < 0 && roles.indexOf('manager') < 0) {
    roles = roles.filter(function (r) { return r === 'parent'; });
  }

  // Mentors without current screening drop to view-only.
  var mentorViewOnly = false;
  if (roles.indexOf('mentor') >= 0 && !screeningCurrent(person, now)) mentorViewOnly = true;

  var from = toDate_(rolesRow && rolesRow.chaperone_from);
  var to = toDate_(rolesRow && rolesRow.chaperone_to);
  var chaperoneActive = !!from && !!to && now >= from && now <= to && screeningCurrent(person, now);

  return {
    known: roles.length > 0,
    person_id: person ? person.person_id : (rolesRow ? rolesRow.person_id : ''),
    roles: roles,
    mentorViewOnly: mentorViewOnly,
    chaperoneActive: chaperoneActive
  };
}

function hasRole(access, role) { return access.roles.indexOf(role) >= 0; }

function isManager(access) { return hasRole(access, 'manager') || hasRole(access, 'admin'); }

// Emergency cards: managers always; chaperones only inside their window.
function canViewEmergencyCard(access) { return isManager(access) || access.chaperoneActive; }

if (typeof module !== 'undefined') module.exports = { ROLE_NAMES, checkTokenClaims, parseList, screeningCurrent, resolveAccess, hasRole, isManager, canViewEmergencyCard };
