const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

test('tzDate handles CST and CDT', () => {
  assert.strictEqual(D.tzDate(2027, 1, 15, 18, 0, 'America/Chicago').toISOString(), '2027-01-16T00:00:00.000Z');
  assert.strictEqual(D.tzDate(2027, 3, 18, 8, 0, 'America/Chicago').toISOString(), '2027-03-18T13:00:00.000Z');
});

test('ymd math crosses months and years', () => {
  assert.strictEqual(D.ymdAddDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(D.ymdAddDays('2027-03-01', -1), '2027-02-28');
  assert.strictEqual(D.ymdDiffDays('2027-03-18', '2027-03-21'), 3);
});

test('ymdOf uses team time, not UTC', () => {
  assert.strictEqual(D.ymdOf(new Date('2027-01-16T03:00:00Z'), 'America/Chicago'), '2027-01-15');
});
