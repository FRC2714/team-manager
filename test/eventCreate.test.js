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
