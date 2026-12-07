const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const NOW = new Date('2026-12-07T15:00:00Z');
const forms = ['team_registration', 'first_consent', 'handbook_ack', 'code_of_conduct'].map((t) => ({ form_type: t, season: 2027, status: 'received' }))
  .concat([{ form_type: 'media_release', season: 2027, status: 'declined' }]);
const ready = {
  person: { team_email: 'sam@team2714.com', discord_user_id: '111' }, season: 2027, now: NOW, forms,
  dues: { balance: 0 }, accounts: [], hasEmergency: true, hasInsurance: true,
  consent: { medical_authorization: true, expires_on: '2027-12-01' },
};
const gaps = (input) => D.studentReadiness(input).filter((i) => !i.ok).map((i) => i.key);

test('everything done: no gaps (a declined media release still counts as answered)', () => {
  assert.deepStrictEqual(gaps(ready), []);
});

test('last season forms do not count', () => {
  const lastSeason = { ...ready, forms: forms.map((f) => ({ ...f, season: 2026 })) };
  assert.deepStrictEqual(gaps(lastSeason), ['registration', 'first_consent', 'media_release', 'handbook_ack', 'code_of_conduct']);
});

test('dues: balance owed, scholarship requested, scholarship approved', () => {
  const item = (dues) => D.studentReadiness({ ...ready, dues }).find((i) => i.key === 'dues');
  assert.strictEqual(item({ balance: 750 }).detail, 'Owes $750');
  assert.strictEqual(item({ balance: 750, scholarship: 'requested' }).detail, 'Scholarship requested');
  assert.strictEqual(item({ balance: 750, scholarship: 'approved' }).ok, true);
  assert.strictEqual(item({ amount_due: 750, amount_paid: 750, balance: '' }).ok, true);
  assert.strictEqual(item(null).ok, false);
});

test('consent must authorize and not be expired', () => {
  const item = (consent) => D.studentReadiness({ ...ready, consent }).find((i) => i.key === 'consent');
  assert.strictEqual(item({ medical_authorization: 'TRUE', expires_on: '2027-01-01' }).ok, true);
  assert.strictEqual(item({ medical_authorization: false, expires_on: '2027-01-01' }).ok, false);
  assert.strictEqual(item({ medical_authorization: true, expires_on: '2026-12-01' }).ok, false);
});

test('team account and discord', () => {
  const g = gaps({ ...ready, person: { team_email: '', discord_user_id: '' }, accounts: [{ service: 'workspace', status: 'requested' }] });
  assert.deepStrictEqual(g, ['workspace', 'discord']);
});

test('board filters and season bounds', () => {
  const rows = [{ items: D.studentReadiness(ready) }, { items: D.studentReadiness({ ...ready, hasInsurance: false }) }];
  assert.strictEqual(D.readinessFilter(rows, 'gaps').length, 1);
  assert.strictEqual(D.readinessFilter(rows, 'ready').length, 1);
  assert.strictEqual(D.readinessFilter(rows, 'all').length, 2);
  assert.deepStrictEqual({ ...D.seasonBounds(2027) }, { start: '2026-07-01', end: '2027-07-01' });
});
