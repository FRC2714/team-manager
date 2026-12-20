// Team access: adults given a role get a roster record, and managers cannot lock themselves out.
const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const fake = require('./fakeAppsScript');

const people = [{ person_id: 'P-0001', type: 'mentor', first: 'Ana', last: 'Lee', personal_email: 'ana@example.com', status: 'active' }];

test('roster record: link a match, create when named, ask a mentor for a name', () => {
  assert.deepStrictEqual(D.planRosterAdult({ email: 'ANA@example.com', roles: 'mentor' }, people, 'team2714.com'), { link: 'P-0001' });
  assert.deepStrictEqual(D.planRosterAdult({ email: 'x@example.com', roles: 'mentor', personId: 'P-0009' }, people, 'team2714.com'), {});
  assert.ok(D.planRosterAdult({ email: 'x@example.com', roles: 'mentor' }, people, 'team2714.com').error);
  assert.deepStrictEqual(D.planRosterAdult({ email: 'x@example.com', roles: 'manager' }, people, 'team2714.com'), {}, 'managers may stay off the roster');
  assert.deepStrictEqual(D.planRosterAdult({ email: 'kid@team2714.com', roles: 'student_lead', first: 'K', last: 'D' }, people, 'team2714.com'), {}, 'students come from registration');
  assert.deepStrictEqual(D.planRosterAdult({ email: 'Sam@team2714.com', roles: 'mentor, manager', first: ' Sam ', last: 'Ortiz' }, people, 'team2714.com').create,
    { type: 'mentor', first: 'Sam', last: 'Ortiz', status: 'active', team_email: 'sam@team2714.com', personal_email: '' });
  assert.strictEqual(D.planRosterAdult({ email: 'sam@gmail.com', roles: 'mentor', first: 'Sam', last: 'O' }, people, 'team2714.com').create.personal_email, 'sam@gmail.com');
});

test('a manager who gives themself the mentor role keeps manager tools, and can be put on the roster', () => {
  const e = fake('2027-01-12T12:00:00-06:00');
  const BOSS = 'boss@team2714.com', OTHER = 'other@team2714.com';
  e.seed('_config', [{ key: 'season', value: '2027' }]);
  e.seed('People', people);
  // Where luetchy ended up: mentor added to a manager with no roster record.
  e.seed('Roles', [{ email: BOSS, person_id: '', roles: 'mentor, manager, admin' }, { email: OTHER, person_id: '', roles: 'admin' }]);
  e.signIn(BOSS);
  assert.match(e.call(BOSS, 'api_rolesSet', OTHER, 'mentor, admin').error, /first and last name/, 'now refused without a name');
  assert.strictEqual(e.ok(BOSS, 'api_me').mentorViewOnly, true, 'no screening on record');
  assert.ok(e.ok(BOSS, 'api_rolesList').find((r) => r.email === BOSS && !r.onRoster));
  e.g.Calendar = require('node:vm').runInContext('({ CalendarList: { list: function () { return { items: [] }; } } })', e.g);
  e.ok(BOSS, 'api_settingsGet');
  const r = e.ok(BOSS, 'api_rolesSet', BOSS, 'mentor, manager, admin', { first: 'Bo', last: 'Ss' });
  assert.deepStrictEqual([r.changed, r.added], [true, true]);
  const me = e.rows('People').find((p) => p.team_email === BOSS);
  assert.deepStrictEqual([me.type, me.first, me.status], ['mentor', 'Bo', 'active']);
  assert.strictEqual(e.rows('Roles').find((x) => x.email === BOSS).person_id, me.person_id);
  assert.ok(e.ok(BOSS, 'api_records').adults.some((a) => a.person_id === me.person_id), 'now on Records, Adults');
  assert.equal(e.ok(BOSS, 'api_records').paypalOn, false, 'PayPal is not offered while paypal_email is blank');
  e.ok(BOSS, 'api_screeningSave', me.person_id, { completed: '2027-01-10', expires: '2029-01-10' });
  assert.strictEqual(e.ok(BOSS, 'api_me').mentorViewOnly, false);
  assert.match(e.call(BOSS, 'api_rolesSet', 'new@example.com', 'mentor').error, /first and last name/);
  e.ok(BOSS, 'api_rolesSet', 'ana@example.com', 'mentor');
  assert.strictEqual(e.rows('Roles').find((x) => x.email === 'ana@example.com').person_id, 'P-0001');
  assert.strictEqual(e.rows('People').length, 2);
});
