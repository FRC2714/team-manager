const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const TZ = 'America/Chicago', TODAY = '2026-12-14';
const base = { audience: 'team', title: 'Build meeting', date: '2026-12-15', start: '18:00', end: '21:00' };

test('timed team event goes on the team calendar in team time', () => {
  const r = D.buildCalendarEvent(base, TODAY, TZ);
  assert.strictEqual(r.role, 'team_meeting');
  assert.deepStrictEqual(r.resource, { summary: 'Build meeting', start: { dateTime: '2026-12-16T00:00:00.000Z', timeZone: TZ }, end: { dateTime: '2026-12-16T03:00:00.000Z', timeZone: TZ } });
});

test('optional and meals become title tags, only on the team calendar', () => {
  assert.strictEqual(D.buildCalendarEvent({ ...base, optional: true, meals: true }, TODAY, TZ).resource.summary, 'Build meeting [OPTIONAL] [MEALS]');
  assert.strictEqual(D.buildCalendarEvent({ ...base, audience: 'mentors', optional: true, meals: true }, TODAY, TZ).resource.summary, 'Build meeting');
  assert.strictEqual(D.buildCalendarEvent({ ...base, title: 'Sneaky [MEALS]' }, TODAY, TZ).resource.summary, 'Sneaky', 'typed tags are not trusted');
});

test('all-day events use an exclusive end date and can span days', () => {
  const one = D.buildCalendarEvent({ audience: 'info', title: 'School closed', date: '2026-12-21', allDay: true }, TODAY, TZ);
  assert.deepStrictEqual([one.role, one.resource.start, one.resource.end], ['informational', { date: '2026-12-21' }, { date: '2026-12-22' }]);
  const comp = D.buildCalendarEvent({ ...base, allDay: true, date: '2027-03-18', endDate: '2027-03-20' }, TODAY, TZ);
  assert.deepStrictEqual(comp.resource.end, { date: '2027-03-21' });
});

test('bad input comes back as field errors', () => {
  const e = (i) => D.buildCalendarEvent(i, TODAY, TZ).errors || {};
  assert.ok(e({ ...base, audience: 'parents' }).audience);
  assert.ok(e({ ...base, title: '  ' }).title);
  assert.ok(e({ ...base, date: '2026-12-13' }).date);
  assert.ok(e({ ...base, end: '17:00' }).end);
  assert.ok(e({ ...base, start: '25:00' }).start);
  assert.ok(e({ ...base, allDay: true, endDate: '2026-12-14' }).endDate);
  assert.ok(e({ ...base, allDay: true, endDate: '2027-01-30' }).endDate);
  assert.deepStrictEqual(e(base), {});
});

test('announcement: mention only when asked, RSVP hint only for team events', () => {
  const a = D.eventAnnouncement({ title: 'Build', when: 'Tue, Dec 15, 6 PM to 9 PM', location: 'Shop', role: 'team_meeting', required: true, link: 'https://g/x', appUrl: 'https://app', mention: true });
  assert.match(a.content, /^@everyone/);
  assert.deepStrictEqual(a.allowed_mentions, { parse: ['everyone'] });
  assert.match(a.embeds[0].description, /required[\s\S]*check-in post[\s\S]*https:\/\/app#calendar/);
  assert.strictEqual(a.embeds[0].url, 'https://g/x');
  const m = D.eventAnnouncement({ title: 'Mentor meeting', when: 'x', role: 'mentor', mention: false });
  assert.deepStrictEqual(m.allowed_mentions, { parse: [] });
  assert.ok(!/check-in/.test(m.embeds[0].description));
  assert.ok(!('url' in m.embeds[0]));
});

test('cancelBlock: only live, unfinished, whole events', () => {
  const now = new Date('2026-12-14T12:00:00Z'), later = new Date('2026-12-20T00:00:00Z'), past = new Date('2026-12-01T00:00:00Z');
  assert.strictEqual(D.cancelBlock({ status: 'active', meeting_type: 'hourly' }, later, now, false), '');
  assert.match(D.cancelBlock(null, later, now, false), /not on the calendar/);
  assert.match(D.cancelBlock({ status: 'cancelled' }, later, now, false), /already cancelled/);
  assert.match(D.cancelBlock({ status: 'active', meeting_type: 'multi_day_child' }, later, now, false), /whole event/);
  assert.match(D.cancelBlock({ status: 'active' }, later, now, true), /already closed/);
  assert.match(D.cancelBlock({ status: 'active' }, past, now, false), /over/);
});

test('eventCancellation: struck-through details, reason, optional ping', () => {
  const m = D.eventCancellation({ title: 'Build', when: 'Sat Dec 19, 9:00 am to 5:00 pm', location: 'Shop', reason: 'Snow day', hadCheckin: true });
  assert.strictEqual(m.content, '**Cancelled:** Build');
  assert.deepStrictEqual(m.allowed_mentions, { parse: [] });
  assert.match(m.embeds[0].description, /^~~\*\*When:\*\* Sat Dec 19, 9:00 am to 5:00 pm~~\n~~\*\*Where:\*\* Shop~~\n\nSnow day\n\nThe check-in post/);
  assert.match(D.eventCancellation({ title: 'X', when: 'w', mention: true }).content, /^@everyone /);
});

test('repeating events: weekly or every other week on chosen days until a last date', () => {
  // Tue Dec 15 2026, 6 to 9 pm. Last day Mar 31 2027 ends at midnight Chicago (CDT by then) = 05:00 UTC Apr 1.
  const r = D.buildCalendarEvent({ ...base, repeat: 'weekly', repeatDays: ['TH', 'TU'], repeatUntil: '2027-03-31' }, TODAY, TZ);
  assert.deepStrictEqual(r.resource.recurrence, ['RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270401T050000Z']);
  const def = D.buildCalendarEvent({ ...base, repeat: 'biweekly', repeatUntil: '2027-01-31' }, TODAY, TZ);
  assert.deepStrictEqual(def.resource.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;UNTIL=20270201T060000Z'], 'defaults to the first date\'s weekday');
  const allDay = D.buildCalendarEvent({ audience: 'info', title: 'Open shop', date: '2026-12-19', allDay: true, repeat: 'weekly', repeatUntil: '2027-02-27' }, TODAY, TZ);
  assert.deepStrictEqual(allDay.resource.recurrence, ['RRULE:FREQ=WEEKLY;BYDAY=SA;UNTIL=20270227']);
  assert.strictEqual(D.buildCalendarEvent(base, TODAY, TZ).resource.recurrence, undefined);
});

test('repeat input errors', () => {
  const e = (i) => D.buildCalendarEvent({ ...base, ...i }, TODAY, TZ).errors || {};
  assert.ok(e({ repeat: 'daily', repeatUntil: '2027-01-01' }).repeat);
  assert.ok(e({ repeat: 'weekly' }).repeatUntil);
  assert.ok(e({ repeat: 'weekly', repeatUntil: '2026-12-15' }).repeatUntil);
  assert.ok(e({ repeat: 'weekly', repeatUntil: '2028-01-15' }).repeatUntil);
  assert.ok(e({ allDay: true, endDate: '2026-12-17', repeat: 'weekly', repeatUntil: '2027-01-30' }).repeat);
});

test('series ids and ending a series before an occurrence', () => {
  assert.strictEqual(D.seriesIdOf('abc123_20261215T000000Z'), 'abc123');
  assert.strictEqual(D.seriesIdOf('abc123_20261219'), 'abc123');
  assert.strictEqual(D.seriesIdOf('abc123_20261219#2026-12-19'), 'abc123');
  assert.strictEqual(D.seriesIdOf('abc123'), '');
  const rec = ['EXDATE;TZID=America/Chicago:20261222T180000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=20'];
  assert.deepStrictEqual(D.endSeriesBefore(rec, { startIso: '2027-01-05T00:00:00.000Z' }), ['EXDATE;TZID=America/Chicago:20261222T180000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270104T235959Z']);
  assert.deepStrictEqual(D.endSeriesBefore(['RRULE:FREQ=WEEKLY;BYDAY=SA;UNTIL=20270227'], { allDay: true, startYmd: '2027-01-09' }), ['RRULE:FREQ=WEEKLY;BYDAY=SA;UNTIL=20270108']);
});
