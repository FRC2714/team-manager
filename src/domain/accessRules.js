// Sign-in claim checks and role resolution (CLAUDE.md sections 3 and 7).

var ROLE_NAMES = ['student', 'student_lead', 'parent', 'mentor', 'manager', 'admin'];

// Claims from Google's tokeninfo endpoint. Returns {ok, email, nonce, reason}.
// opts.requireNonce: the token must carry a nonce (the caller checks it was issued by us and unused).
function checkTokenClaims(claims, clientId, nowSec, opts) {
  if (!claims) return { ok: false, reason: 'no_claims' };
  if (!clientId || claims.aud !== clientId) return { ok: false, reason: 'wrong_audience' };
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') return { ok: false, reason: 'wrong_issuer' };
  if (String(claims.email_verified) !== 'true') return { ok: false, reason: 'email_not_verified' };
  if (!(Number(claims.exp) > nowSec)) return { ok: false, reason: 'expired' };
  if (!claims.email) return { ok: false, reason: 'no_email' };
  if (opts && opts.requireNonce && !claims.nonce) return { ok: false, reason: 'no_nonce' };
  return { ok: true, email: String(claims.email).toLowerCase(), nonce: claims.nonce ? String(claims.nonce) : '' };
}

// Google's sign-in button cannot run inside the Apps Script sandbox (googleusercontent.com is a
// forbidden origin), so non-domain users sign in with a plain OpenID Connect redirect that returns
// an ID token in the URL fragment of the web app's own URL.
function buildSignInUrl(p) {
  var q = {
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'id_token',
    scope: 'openid email',
    nonce: p.nonce,
    prompt: 'select_account'
  };
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + Object.keys(q).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]);
  }).join('&');
}

// Apps Script reports the visitor's email only for accounts in the owner's domain; trust it only there.
function autoSignInEmail(activeEmail, domain) {
  var e = String(activeEmail || '').trim().toLowerCase();
  var d = String(domain || '').trim().toLowerCase();
  if (!e || !d) return '';
  return e.slice(-(d.length + 1)) === '@' + d ? e : '';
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
  var householdIds = (input.households || []).filter(function (h) { return parseList(h.signin_emails).indexOf(email) >= 0; })
    .map(function (h) { return h.household_id; });
  if (householdIds.length && roles.indexOf('parent') < 0) roles.push('parent');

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
    householdIds: householdIds,
    ownHouseholdId: person ? String(person.household_id || '') : '',
    mentorViewOnly: mentorViewOnly,
    chaperoneActive: chaperoneActive
  };
}

function hasRole(access, role) { return access.roles.indexOf(role) >= 0; }

function isManager(access) { return hasRole(access, 'manager') || hasRole(access, 'admin'); }

// Emergency cards: managers always; chaperones only inside their window.
function canViewEmergencyCard(access) { return isManager(access) || access.chaperoneActive; }

function isGuardianOf_(access, person) {
  return hasRole(access, 'parent') && !!person && !!person.household_id && access.householdIds.indexOf(person.household_id) >= 0;
}

// Mentors and managers see all non-restricted member data; others see themselves and their own children.
function canViewPerson(access, person) {
  if (!person) return false;
  if (isManager(access) || hasRole(access, 'mentor')) return true;
  return person.person_id === access.person_id || isGuardianOf_(access, person);
}

// Contact info (phone, address) and payment status follow the same rule as viewing the record.
function canSeeContact(access, person) { return canViewPerson(access, person); }

// Families edit their own records; managers edit anyone. Mentors view only.
function canEditPerson(access, person) {
  if (!person) return false;
  if (isManager(access)) return true;
  return person.person_id === access.person_id || isGuardianOf_(access, person);
}

// Registration for a household: its guardians, or a manager. A brand-new household (no id) is manager-only.
function canRegisterHousehold(access, householdId) {
  if (isManager(access)) return true;
  return !!householdId && hasRole(access, 'parent') && access.householdIds.indexOf(householdId) >= 0;
}

function canViewReadiness(access) { return isManager(access) || hasRole(access, 'mentor'); }

// Managers edit the Roles tab from the web app. Granting or removing admin takes an admin,
// and the team can never be left without an admin. An empty role list takes all roles away.
// rows: current Roles rows. Returns {ok, error} or {ok, email, roles, from, isNew, changed}.
function planRoleChange(rows, input, actor) {
  var email = String(input.email || '').trim().toLowerCase();
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) return { ok: false, error: 'Enter a valid Google account email.' };
  var wanted = parseList(input.roles);
  var bad = wanted.filter(function (r) { return ROLE_NAMES.indexOf(r) < 0; });
  if (bad.length) return { ok: false, error: 'Unknown role: ' + bad.join(', ') + '. Use ' + ROLE_NAMES.join(', ') + '.' };
  var roles = ROLE_NAMES.filter(function (r) { return wanted.indexOf(r) >= 0; });
  var row = (rows || []).filter(function (r) { return String(r.email).toLowerCase() === email; })[0] || null;
  var before = row ? parseList(row.roles) : [];
  var adminChanges = (before.indexOf('admin') >= 0) !== (roles.indexOf('admin') >= 0);
  if (adminChanges && !hasRole(actor, 'admin')) return { ok: false, error: 'Only an admin can give or take away the admin role.' };
  if (before.indexOf('admin') >= 0 && roles.indexOf('admin') < 0) {
    var otherAdmins = (rows || []).filter(function (r) { return String(r.email).toLowerCase() !== email && parseList(r.roles).indexOf('admin') >= 0; });
    if (!otherAdmins.length) return { ok: false, error: 'This is the last admin. Make someone else an admin first.' };
  }
  var from = ROLE_NAMES.filter(function (r) { return before.indexOf(r) >= 0; }).join(', ');
  var to = roles.join(', ');
  return { ok: true, email: email, roles: to, from: from, isNew: !row, changed: !row ? to !== '' : from !== to };
}

// Team access: the roster record behind a Roles row, so adults can have their screening recorded.
// input: {email, roles (text), first, last, personId (already linked)}. people: People rows.
// Returns {link: person_id} for an existing match, {create: People row} when a name is given,
// {error} when a mentor has neither, or {} when nothing is needed.
function planRosterAdult(input, people, teamDomain) {
  var email = String(input.email || '').trim().toLowerCase();
  if (input.personId) return {};
  var match = (people || []).filter(function (p) {
    return String(p.team_email || '').toLowerCase() === email || String(p.personal_email || '').toLowerCase() === email;
  })[0];
  if (match) return { link: match.person_id };
  var roles = parseList(input.roles), first = String(input.first || '').trim(), last = String(input.last || '').trim();
  var adult = ['mentor', 'manager', 'admin'].some(function (r) { return roles.indexOf(r) >= 0; });
  if (!adult) return {};
  if (!first || !last) {
    return roles.indexOf('mentor') >= 0 ? { error: 'Add their first and last name. Mentors need a roster record so their screening can be recorded.' } : {};
  }
  var team = teamDomain && email.slice(-('@' + teamDomain).length) === '@' + teamDomain;
  return { create: { type: 'mentor', first: first, last: last, status: 'active', team_email: team ? email : '', personal_email: team ? '' : email } };
}

if (typeof module !== 'undefined') module.exports = { ROLE_NAMES, planRoleChange, planRosterAdult, checkTokenClaims, buildSignInUrl, autoSignInEmail, parseList, screeningCurrent, resolveAccess, hasRole, isManager, canViewEmergencyCard, canViewPerson, canSeeContact, canEditPerson, canRegisterHousehold, canViewReadiness };
