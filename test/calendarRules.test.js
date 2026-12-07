const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const TZ = 'America/Chicago';

const timed = { start: { dateTime: '2027-01-12T18:00:00-06:00' }, end: { dateTime: '2027-01-12T21:00:00-06:00' } };
const oneDay = { start: { date: '2027-01-16' }, end: { date: '2027-01-17' } };
const comp = { start: { date: '2027-03-18' }, end: { date: '2027-03-21' } };
const plain = (x) => JSON.parse(JSON.stringify(x));

test('meeting type from shape (all-day end is exclusive)', () => {
  assert.strictEqual(D.meetingType(timed), 'hourly');
  assert.strictEqual(D.meetingType(oneDay), 'all_day');
  assert.strictEqual(D.meetingType(comp), 'multi_day');
});

test('title tags', () => {
  assert.deepStrictEqual(plain(D.parseTitleTags('Build day [MEALS] [OPTIONAL]')), { title: 'Build day', meals: true, optional: true });
  assert.strictEqual(D.isRequired('team_meeting', 'Build day'), true);
  assert.strictEqual(D.isRequired('team_meeting', 'Open shop [OPTIONAL]'), false);
  assert.strictEqual(D.isRequired('informational', 'Kickoff stream'), false);
});

test('hours: timed length rounded to quarter hour; all-day uses configured default', () => {
  assert.strictEqual(D.eventHours(timed), 3);
  assert.strictEqual(D.eventHours({ start: { dateTime: '2027-01-12T18:00:00-06:00' }, end: { dateTime: '2027-01-12T20:20:00-06:00' } }), 2.25);
  assert.strictEqual(D.eventHours(oneDay), null);
  assert.strictEqual(D.eventHours(oneDay, 8), 8);
});

test('check-in post times', () => {
  assert.strictEqual(D.checkinPostAt('hourly', timed, {}).toISOString(), '2027-01-12T20:00:00.000Z'); // 2 pm CST
  assert.strictEqual(D.checkinPostAt('all_day', oneDay, {}, null, TZ).getTime(), D.tzDate(2027, 1, 15, 16, 0, TZ).getTime());
  assert.strictEqual(D.checkinPostAt('multi_day_child', null, {}, '2027-03-18', TZ).getTime(), D.tzDate(2027, 3, 16, 16, 0, TZ).getTime());
});

test('multi-day expansion and child diff', () => {
  assert.deepStrictEqual(Array.from(D.multiDayDates('2027-03-18', '2027-03-21')), ['2027-03-18', '2027-03-19', '2027-03-20']);
  const existing = [
    { date: '2027-03-18', status: 'active', finalized: true },
    { date: '2027-03-19', status: 'active', finalized: false },
    { date: '2027-03-20', status: 'active', finalized: false },
  ];
  assert.deepStrictEqual(plain(D.diffChildren(existing, ['2027-03-19', '2027-03-20', '2027-03-21'])),
    { add: ['2027-03-21'], cancel: [], keep: ['2027-03-19', '2027-03-20'], blocked: ['2027-03-18'] });
});
