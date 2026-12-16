// Managers fixing a family's record without the full registration (Save changes only).
const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const fake = require('./fakeAppsScript');

const MGR = 'boss@team2714.com', OLD = 'mom.old@example.com', NEW = 'mom.google@gmail.com';
const hh = { household_id: 'H-0001', address: '1 Main St', primary_guardian_id: 'P-0020', signin_emails: OLD + ', aunt@example.com' };
const people = [
  { person_id: 'P-0020', type: 'parent', first: 'Ana', last: 'Lee', personal_email: OLD, phone: '555-0100', household_id: 'H-0001' },
  { person_id: 'P-0001', type: 'student', first: 'Kai', last: 'Lee', household_id: 'H-0001', shirt_size: 'M', school: 'North' },
  { person_id: 'P-0030', type: 'parent', first: 'Other', last: 'Fam', personal_email: 'taken@example.com', household_id: 'H-0002' }
];
const form = (over) => Object.assign({ household: { household_id: 'H-0001', address: '' }, guardians: [{ person_id: 'P-0020', first: 'Ana', last: 'Lee', personal_email: NEW, phone: '' }], students: [{ person_id: 'P-0001', first: 'Kai', last: 'Lee', shirt_size: '', school: '' }] }, over);

test('sign-in list: a changed guardian email replaces the old one, other emails stay', () => {
  assert.strictEqual(D.regSigninEmails(hh, people, [{ person_id: 'P-0020', personal_email: NEW }]), 'aunt@example.com, ' + NEW);
  assert.strictEqual(D.regSigninEmails(hh, people, [{ person_id: 'P-0020', personal_email: OLD }, { personal_email: 'dad@x.com' }]), OLD + ', aunt@example.com, dad@x.com');
});

test('save only: changes the email, never blanks what is on file, skips forms and new students', () => {
  const r = D.regPlanContacts(form({ students: [{ person_id: 'P-0001', first: 'Kai', last: 'Lee', shirt_size: '', school: '' }, { first: 'New', last: 'Kid' }] }), { household: hh, people });
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.skipped, ['New Kid']);
  assert.deepStrictEqual(r.ops, [
    { tab: 'Households', op: 'update', match: { household_id: 'H-0001' }, patch: { signin_emails: 'aunt@example.com, ' + NEW } },
    { tab: 'People', op: 'update', match: { person_id: 'P-0020' }, patch: { personal_email: NEW } }]);
  assert.ok(r.ops.every((o) => ['Households', 'People'].includes(o.tab)));
});

test('save only: bad or duplicate emails and stale forms are refused', () => {
  const bad = (g) => D.regPlanContacts(form({ guardians: [g] }), { household: hh, people }).errors.map((e) => e.message);
  assert.deepStrictEqual(bad({ person_id: 'P-0020', personal_email: 'nope' }), ['That is not a valid email.']);
  assert.deepStrictEqual(bad({ person_id: 'P-0020', personal_email: 'taken@example.com' }), ['Another family already uses that email.']);
  assert.deepStrictEqual(bad({ person_id: 'P-0030', personal_email: NEW }), ['This form is out of date. Reload the page.']);
  assert.ok(D.regPlanContacts(form(), { household: null, people }).errors.length);
});

test('a manager fixes a guardian email; the parent can then sign in with it', () => {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.seed('_config', [{ key: 'season', value: '2027' }]);
  e.seed('People', people.concat([{ person_id: 'P-0099', type: 'mentor', first: 'Boss', last: 'M', team_email: MGR, status: 'active' }]));
  e.seed('Households', [hh]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0099', roles: 'manager' }]);
  e.signIn(MGR);
  assert.strictEqual(e.call(OLD, 'api_registrationSave', form()).error !== undefined, true);
  const r = e.ok(MGR, 'api_registrationSave', form());
  assert.deepStrictEqual([r.saved, r.changed], [true, 2]);
  assert.strictEqual(e.rows('People').find((p) => p.person_id === 'P-0020').personal_email, NEW);
  assert.strictEqual(e.rows('People').find((p) => p.person_id === 'P-0001').shirt_size, 'M', 'blank box kept the size');
  assert.strictEqual(e.rows('Households')[0].signin_emails, 'aunt@example.com, ' + NEW);
  assert.strictEqual(e.rows('Forms').length, 0);
  assert.strictEqual(e.mail.length, 0);
  e.signIn(NEW);
  assert.deepStrictEqual(e.ok(NEW, 'api_me').person_id, 'P-0020');
});
