const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const NOW = new Date('2027-01-10T12:00:00Z');
const nowSec = NOW.getTime() / 1000;
const CID = 'client-123.apps.googleusercontent.com';
const good = { aud: CID, iss: 'https://accounts.google.com', email_verified: 'true', exp: String(nowSec + 600), email: 'Pat@Example.com' };

test('token claims: valid token yields lowercased email', () => {
  const r = D.checkTokenClaims(good, CID, nowSec);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.email, 'pat@example.com');
});

test('token claims: rejects wrong audience, issuer, unverified, expired', () => {
  assert.strictEqual(D.checkTokenClaims({ ...good, aud: 'other' }, CID, nowSec).reason, 'wrong_audience');
  assert.strictEqual(D.checkTokenClaims({ ...good, iss: 'evil.com' }, CID, nowSec).reason, 'wrong_issuer');
  assert.strictEqual(D.checkTokenClaims({ ...good, email_verified: 'false' }, CID, nowSec).reason, 'email_not_verified');
  assert.strictEqual(D.checkTokenClaims({ ...good, exp: String(nowSec - 1) }, CID, nowSec).reason, 'expired');
  assert.strictEqual(D.checkTokenClaims(good, '', nowSec).reason, 'wrong_audience');
});

test('token claims: nonce required when asked', () => {
  assert.strictEqual(D.checkTokenClaims(good, CID, nowSec, { requireNonce: true }).reason, 'no_nonce');
  const r = D.checkTokenClaims({ ...good, nonce: 'n1' }, CID, nowSec, { requireNonce: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.nonce, 'n1');
});

test('sign-in URL asks for an ID token with our nonce and redirect', () => {
  const u = new URL(D.buildSignInUrl({ clientId: CID, redirectUri: 'https://script.google.com/macros/s/X/exec', nonce: 'abc' }));
  assert.strictEqual(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.strictEqual(u.searchParams.get('client_id'), CID);
  assert.strictEqual(u.searchParams.get('redirect_uri'), 'https://script.google.com/macros/s/X/exec');
  assert.strictEqual(u.searchParams.get('response_type'), 'id_token');
  assert.strictEqual(u.searchParams.get('scope'), 'openid email');
  assert.strictEqual(u.searchParams.get('nonce'), 'abc');
});

test('auto sign-in only for the team domain', () => {
  assert.strictEqual(D.autoSignInEmail('Sam@Team2714.com', 'team2714.com'), 'sam@team2714.com');
  assert.strictEqual(D.autoSignInEmail('sam@notteam2714.com', 'team2714.com'), '');
  assert.strictEqual(D.autoSignInEmail('sam@team2714.com.evil.com', 'team2714.com'), '');
  assert.strictEqual(D.autoSignInEmail('', 'team2714.com'), '');
  assert.strictEqual(D.autoSignInEmail('sam@team2714.com', ''), '');
});

const people = [
  { person_id: 'P-0001', type: 'student', status: 'active', team_email: 'sam@team2714.com' },
  { person_id: 'P-0002', type: 'mentor', status: 'active', personal_email: 'mo@example.com', screening_expires: '2027-06-01' },
  { person_id: 'P-0003', type: 'mentor', status: 'active', personal_email: 'old@example.com', screening_expires: '2026-12-01' },
  { person_id: 'P-0004', type: 'student', status: 'alumni', team_email: 'gone@team2714.com' },
];
const households = [{ household_id: 'H-0001', signin_emails: 'parent1@gmail.com, parent2@gmail.com' }];
const rolesRows = [
  { email: 'mo@example.com', person_id: 'P-0002', roles: 'mentor', chaperone_from: '2027-01-09', chaperone_to: '2027-01-11' },
  { email: 'old@example.com', person_id: 'P-0003', roles: 'mentor' },
  { email: 'boss@team2714.com', person_id: '', roles: 'manager, admin' },
];
const access = (email) => D.resolveAccess({ email, rolesRows, people, households, now: NOW });

test('student signs in with team account without a Roles row', () => {
  const a = access('sam@team2714.com');
  assert.deepStrictEqual(Array.from(a.roles), ['student']);
  assert.strictEqual(a.person_id, 'P-0001');
});

test('guardian with a listed personal account gets parent', () => {
  assert.deepStrictEqual(Array.from(access('PARENT2@gmail.com').roles), ['parent']);
});

test('unknown email is not on the roster', () => {
  assert.strictEqual(access('stranger@gmail.com').known, false);
});

test('mentor with current screening; chaperone window applies', () => {
  const a = access('mo@example.com');
  assert.strictEqual(a.mentorViewOnly, false);
  assert.strictEqual(a.chaperoneActive, true);
  assert.strictEqual(D.canViewEmergencyCard(a), true);
});

test('mentor with lapsed screening is view-only and cannot chaperone', () => {
  const a = access('old@example.com');
  assert.strictEqual(a.mentorViewOnly, true);
  assert.strictEqual(D.canViewEmergencyCard(a), false);
});

test('alumni student loses student access', () => {
  assert.strictEqual(access('gone@team2714.com').known, false);
});

test('manager sees emergency cards always', () => {
  const a = access('boss@team2714.com');
  assert.ok(D.isManager(a));
  assert.ok(D.canViewEmergencyCard(a));
});

test('guardian sees and edits own children only; mentors view all, edit none', () => {
  const ppl = people.concat([{ person_id: 'P-0010', type: 'student', status: 'active', household_id: 'H-0001' }, { person_id: 'P-0011', type: 'student', status: 'active', household_id: 'H-0002' }]);
  const parent = D.resolveAccess({ email: 'parent1@gmail.com', rolesRows, people: ppl, households, now: NOW });
  assert.deepStrictEqual(Array.from(parent.householdIds), ['H-0001']);
  assert.ok(D.canViewPerson(parent, ppl[4]) && D.canEditPerson(parent, ppl[4]));
  assert.ok(!D.canViewPerson(parent, ppl[5]) && !D.canSeeContact(parent, ppl[5]));
  assert.ok(D.canRegisterHousehold(parent, 'H-0001'));
  assert.ok(!D.canRegisterHousehold(parent, 'H-0002') && !D.canRegisterHousehold(parent, ''));

  const mentor = access('mo@example.com');
  assert.ok(D.canViewPerson(mentor, ppl[5]) && !D.canEditPerson(mentor, ppl[5]));
  assert.ok(D.canViewReadiness(mentor) && !D.canViewReadiness(parent));

  const student = access('sam@team2714.com');
  assert.ok(D.canViewPerson(student, ppl[0]) && !D.canViewPerson(student, ppl[4]));
  assert.ok(D.canRegisterHousehold(access('boss@team2714.com'), ''));
});

const adminActor = { roles: ['manager', 'admin'] };
const managerActor = { roles: ['manager'] };
const roleRows = [{ email: 'boss@team2714.com', roles: 'manager, admin' }, { email: 'mo@example.com', roles: 'mentor' }];

test('role change: admin adds a new manager, roles normalized', () => {
  const r = D.planRoleChange(roleRows, { email: ' Lou@Team2714.com ', roles: 'admin,manager' }, adminActor);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.email, 'lou@team2714.com');
  assert.strictEqual(r.roles, 'manager, admin');
  assert.strictEqual(r.isNew, true);
  assert.strictEqual(r.changed, true);
});

test('role change: rejects bad email and unknown roles', () => {
  assert.strictEqual(D.planRoleChange(roleRows, { email: 'nope', roles: 'mentor' }, adminActor).ok, false);
  assert.match(D.planRoleChange(roleRows, { email: 'a@b.com', roles: 'mentor, boss' }, adminActor).error, /Unknown role: boss/);
});

test('role change: only admins touch the admin role', () => {
  assert.strictEqual(D.planRoleChange(roleRows, { email: 'x@team2714.com', roles: 'admin' }, managerActor).ok, false);
  const ok = D.planRoleChange(roleRows, { email: 'mo@example.com', roles: 'mentor, student_lead' }, managerActor);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.from, 'mentor');
});

test('role change: cannot remove the last admin', () => {
  assert.match(D.planRoleChange(roleRows, { email: 'boss@team2714.com', roles: 'manager' }, adminActor).error, /last admin/);
  const rows2 = roleRows.concat([{ email: 'lou@team2714.com', roles: 'admin' }]);
  assert.strictEqual(D.planRoleChange(rows2, { email: 'boss@team2714.com', roles: 'manager' }, adminActor).ok, true);
});

test('role change: same roles is not a change', () => {
  assert.strictEqual(D.planRoleChange(roleRows, { email: 'mo@example.com', roles: 'mentor' }, managerActor).changed, false);
});
