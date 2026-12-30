// Creating a team account emails the student how to sign in, with the guardians copied, through the real server code.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

function setup(config = []) {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.seed('_config', [{ key: 'season', value: '2027' }].concat(config));
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'Example', status: 'active', personal_email: 'maya.kid@gmail.com', household_id: 'H-0001' },
    { person_id: 'P-0002', type: 'parent', first: 'Mom', last: 'Example', status: 'active', personal_email: 'mom@gmail.com', household_id: 'H-0001' },
    { person_id: 'P-0003', type: 'parent', first: 'Dad', last: 'Example', status: 'active', personal_email: 'dad@gmail.com', household_id: 'H-0001' }
  ]);
  e.seed('Households', [{ household_id: 'H-0001', primary_guardian_id: 'P-0002', secondary_guardian_id: 'P-0003' }]);
  const created = [];
  e.g.AdminDirectory = { Users: { get: () => { throw new Error('Resource Not Found: userKey'); }, insert: (u) => { created.push(u); return u; } } };
  e.g.Utilities.computeDigest = () => [1, 2, 3];
  e.g.Utilities.base64EncodeWebSafe = () => 'random';
  e.g.Utilities.DigestAlgorithm = { SHA_256: 'SHA_256' };
  e.created = created;
  return e;
}
const run = (e) => { e.fresh(); return e.g.prov_execute_({ service: 'workspace', action: 'create_user', person_id: 'P-0001' }); };

test('creating the account emails the student and copies both guardians', () => {
  const e = setup();
  const result = run(e);
  assert.equal(e.created.length, 1);
  assert.equal(e.created[0].primaryEmail, 'maya.example@team2714.com');
  assert.equal(e.mail.length, 1);
  assert.equal(e.mail[0].to, 'maya.kid@gmail.com');
  assert.equal(e.mail[0].cc, 'mom@gmail.com,dad@gmail.com');
  assert.match(e.mail[0].body, /maya\.example@team2714\.com/);
  assert.match(e.mail[0].body, /Forgot password/);
  assert.match(e.mail[0].body, /code to maya\.kid@gmail\.com only/);
  assert.equal(e.created[0].recoveryEmail, 'maya.kid@gmail.com');
  assert.ok(!e.mail[0].body.includes('random'), 'the starting password is never in the email');
  assert.match(result, /emailed maya\.kid@gmail\.com, mom@gmail\.com, dad@gmail\.com/);
});

test('an inactive guardian is not emailed and is not the recovery address', () => {
  const e = setup();
  e.g.db_update('People', 'P-0001', { personal_email: '' }, 'test');
  e.g.db_update('People', 'P-0002', { status: 'inactive' }, 'test');
  run(e);
  assert.equal(e.created[0].recoveryEmail, 'dad@gmail.com');
  assert.equal(e.mail[0].to, 'dad@gmail.com');
  assert.ok(!e.mail[0].cc);
  assert.match(e.mail[0].body, /code to dad@gmail\.com only/);
});

test('account_welcome_emails off sends nothing but still creates the account', () => {
  const e = setup([{ key: 'account_welcome_emails', value: 'off' }]);
  run(e);
  assert.equal(e.created.length, 1);
  assert.equal(e.mail.length, 0);
});

test('a failed email never undoes the account and says so on the row', () => {
  const e = setup();
  e.g.MailApp.sendEmail = () => { throw new Error('quota'); };
  const result = run(e);
  assert.equal(e.created.length, 1);
  assert.match(result, /Created maya\.example@team2714\.com/);
  assert.match(result, /email failed, tell the family by hand/);
  assert.equal(e.rows('People').find((p) => p.person_id === 'P-0001').team_email, 'maya.example@team2714.com');
});
