// Activity log: sign-ins are recorded, changes and card views read back as plain sentences for managers.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const D = require('./loadDomain')();
const fake = require('./fakeAppsScript');

const people = [
  { person_id: 'P-0001', type: 'student', status: 'active', first: 'Kai', last: 'Lee', team_email: 'kai@team2714.com' },
  { person_id: 'P-0020', type: 'parent', status: 'active', first: 'Ana', preferred_name: '', last: 'Lee', personal_email: 'ana@example.com' },
  { person_id: 'P-0099', type: 'mentor', status: 'active', first: 'Boss', last: 'M', team_email: 'boss@team2714.com' }
];
const households = [{ household_id: 'H-0001', primary_guardian_id: 'P-0020', signin_emails: 'ana@example.com, ana.google@gmail.com' }];

test('names: emails and family accounts resolve to people; jobs read as automatic', () => {
  const n = D.activityNames(people, households);
  assert.deepStrictEqual(D.activityWho('KAI@team2714.com', n), { name: 'Kai Lee', person_id: 'P-0001' });
  assert.strictEqual(D.activityWho('ana.google@gmail.com', n).name, 'Ana Lee (family account)');
  assert.strictEqual(D.activityWho('system:calendar_sync', n).name, 'Automatic (calendar sync)');
  assert.strictEqual(D.activityWho('reconcile', n).name, 'Automatic (reconcile)');
  assert.strictEqual(D.activityWho('stranger@x.com', n).name, 'stranger@x.com');
});

test('change sentences', () => {
  const n = D.activityNames(people, households);
  assert.strictEqual(D.activityChangeText({ tab: 'People', row_id: 'P-0001', field: 'shirt_size', old: 'M', new: 'L' }, n), 'People P-0001 (Kai Lee): shirt size from "M" to "L"');
  assert.strictEqual(D.activityChangeText({ tab: 'Events', row_id: 'E-0001', field: 'notes', old: 'x', new: '' }, n), 'Events E-0001: notes from "x" to blank');
  assert.strictEqual(D.activityChangeText({ tab: 'Signups', row_id: 'S-0004', field: '(row)', new: 'deleted' }, n), 'Deleted Signups S-0004');
});

test('list: newest first, time window, search, tab filter, limit', () => {
  const n = D.activityNames(people, households);
  const raw = [
    { timestamp: '2027-01-01T10:00:00Z', user: 'kai@team2714.com', tab: 'People', row_id: 'P-0001', field: 'phone', old: '', new: '1' },
    { timestamp: '2027-01-10T10:00:00Z', user: 'boss@team2714.com', tab: 'Purchases', row_id: 'R-0001', field: 'status', old: 'submitted', new: 'approved' },
    { timestamp: '2027-01-09T10:00:00Z', user: 'boss@team2714.com', tab: 'People', row_id: 'P-0020', field: 'phone', old: '', new: '2' }
  ];
  const all = D.activityList(raw, n, { kind: 'changes' });
  assert.deepStrictEqual(all.rows.map((r) => r.tab), ['Purchases', 'People', 'People']);
  assert.strictEqual(D.activityList(raw, n, { kind: 'changes', since: Date.parse('2027-01-05') }).rows.length, 2);
  assert.strictEqual(D.activityList(raw, n, { kind: 'changes', q: 'ana lee' }).rows.length, 1);
  assert.strictEqual(D.activityList(raw, n, { kind: 'changes', tab: 'People' }).rows.length, 2);
  const lim = D.activityList(raw, n, { kind: 'changes', limit: 1 });
  assert.deepStrictEqual([lim.rows.length, lim.more], [1, true]);
});

test('last seen: never signed in first, counts the last 30 days', () => {
  const now = Date.parse('2027-02-01T00:00:00Z');
  const rows = D.activityLastSeen(people, [
    { timestamp: '2027-01-30T00:00:00Z', person_id: 'P-0001', event: 'sign_in' },
    { timestamp: '2026-11-01T00:00:00Z', person_id: 'P-0001', event: 'sign_in' },
    { timestamp: '2027-01-31T00:00:00Z', person_id: 'P-0099', event: 'sign_out' }
  ], now);
  assert.deepStrictEqual(rows.map((r) => [r.person_id, r.count30, !!r.last]), [['P-0020', 0, false], ['P-0099', 0, false], ['P-0001', 1, true]]);
});

test('server: sign-in, refused sign-in and sign-out are logged; only managers read the log', () => {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.props.GIS_CLIENT_ID = 'client-1';
  e.seed('People', people);
  e.seed('Households', households);
  e.seed('Roles', [{ email: 'boss@team2714.com', person_id: 'P-0099', roles: 'mentor,manager' }]);
  let claims;
  e.g.UrlFetchApp = vm.runInContext('({})', e.g);
  e.g.UrlFetchApp.fetch = () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(claims) });
  const signIn = (email) => {
    e.fresh();
    claims = { aud: 'client-1', iss: 'accounts.google.com', email, email_verified: 'true', exp: String(Math.floor(e.g.Date.now() / 1000) + 600), nonce: e.g.auth_newNonce_() };
    return e.g.auth_signIn('token');
  };
  const ok = signIn('ana.google@gmail.com');
  assert.strictEqual(ok.ok, true, JSON.stringify(ok));
  assert.strictEqual(signIn('nobody@example.com').me.known, false);
  claims.nonce = 'reused';
  e.fresh();
  assert.strictEqual(e.g.auth_signIn('token').reason, 'stale_nonce');
  e.fresh();
  e.g.auth_signOut(ok.sessionId);
  const log = e.rows('SignIns');
  assert.deepStrictEqual(log.map((r) => [r.email, r.person_id, r.event, r.detail]), [
    ['ana.google@gmail.com', '', 'sign_in', ''],
    ['nobody@example.com', '', 'refused', 'not_on_roster'],
    ['nobody@example.com', '', 'refused', 'stale_nonce'],
    ['ana.google@gmail.com', '', 'sign_out', '']]);

  e.signIn('boss@team2714.com');
  e.signIn('kai@team2714.com');
  assert.strictEqual(e.call('kai@team2714.com', 'api_activity', {}).error, 'FORBIDDEN');
  const s = e.ok('boss@team2714.com', 'api_activity', { kind: 'signins' });
  assert.deepStrictEqual(s.rows.map((r) => r.text), ['Signed out', 'Sign-in refused: the sign-in link was old or used twice', 'Sign-in refused: not on the roster', 'Signed in with Google as parent']);
  assert.strictEqual(s.rows[0].who, 'Ana Lee (family account)');
  const c = e.ok('boss@team2714.com', 'api_activity', { kind: 'changes', tab: 'Roles' });
  assert.ok(c.rows.length && c.rows.every((r) => r.tab === 'Roles'));
  assert.ok(c.tabs.includes('People'));
  const p = e.ok('boss@team2714.com', 'api_activity', { kind: 'people' });
  assert.strictEqual(p.people.find((x) => x.person_id === 'P-0020').count30, 1);
});
