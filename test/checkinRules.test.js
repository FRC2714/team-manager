const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();
const TZ = 'America/Chicago';
const CFG = { hourlyHoursBefore: 4, allDayTime: '16:00', multiDayDaysBefore: 2 };
const snap = (s, e) => JSON.stringify({ start: s, end: e });
const hourly = { event_id: 'E-1', calendar_role: 'team_meeting', status: 'active', meeting_type: 'hourly', title: 'Build', location: 'Shop',
  gcal_link: 'https://cal/e1', last_synced_snapshot: snap('2027-01-13T00:00:00.000Z', '2027-01-13T03:00:00.000Z') }; // Tue Jan 12, 6 to 9 pm
const allDay = { event_id: 'E-2', calendar_role: 'team_meeting', status: 'active', meeting_type: 'all_day', title: 'Saturday build',
  last_synced_snapshot: snap('2027-01-16', '2027-01-17') };
const parent = { event_id: 'E-3', calendar_role: 'team_meeting', status: 'active', meeting_type: 'multi_day', title: 'Fort Worth',
  last_synced_snapshot: snap('2027-03-18', '2027-03-21') };
const child = { event_id: 'E-4', calendar_role: 'team_meeting', status: 'active', meeting_type: 'multi_day_child', parent_event_id: 'E-3', title: 'Fort Worth',
  last_synced_snapshot: snap('2027-03-19', '2027-03-20') };

test('formatWhen', () => {
  assert.equal(D.formatWhen(D.eventTiming(hourly, TZ), TZ), 'Tue Jan 12, 6:00 pm to 9:00 pm');
  assert.equal(D.formatWhen(D.eventTiming(allDay, TZ), TZ), 'Sat Jan 16, all day');
  assert.equal(D.formatWhen(D.eventTiming(parent, TZ), TZ), 'Thu Mar 18 to Sat Mar 20');
});

test('duePosts: hourly 4 h before, all-day 4 pm day before, children 2 days before the first day', () => {
  const all = [hourly, allDay, parent, child];
  const due = (iso, posted) => D.duePosts(all, posted || {}, new Date(iso), CFG, TZ).map((e) => e.event_id);
  assert.deepEqual(due('2027-01-12T19:59:00Z'), []);                 // 1:59 pm Jan 12
  assert.deepEqual(due('2027-01-12T20:00:00Z'), ['E-1']);            // 2 pm
  assert.deepEqual(due('2027-01-12T20:00:00Z', { 'E-1': true }), []);
  assert.deepEqual(due('2027-01-15T22:00:00Z', { 'E-1': true }), ['E-2']); // 4 pm Jan 15
  assert.deepEqual(due('2027-03-16T21:00:00Z', { 'E-1': true, 'E-2': true }), ['E-4']); // 4 pm Mar 16 (CDT)
  assert.deepEqual(due('2027-03-16T20:59:00Z', { 'E-1': true, 'E-2': true }), []);
  assert.deepEqual(due('2027-01-14T00:00:00Z'), []);                 // hourly is over; all-day not yet due
});

test('check-in message pings everyone with the legend; closed and cancelled drop both', () => {
  const t = D.eventTiming(hourly, TZ);
  const m = D.checkinMessage(hourly, t, { cutoff: new Date('2027-01-13T06:00:00Z'), appUrl: 'https://app/exec', tz: TZ });
  assert.deepEqual(m.allowed_mentions, { parse: ['everyone'] });
  assert.match(m.content, /^@everyone/);
  assert.match(m.embeds[0].description, /React 👍 coming/); assert.match(m.embeds[0].description, /Closes Wed Jan 13 at 12:00 am/);
  const c = D.closedMessage(hourly, t, TZ);
  assert.equal(c.content, 'Attendance closed: **Build**'); assert.doesNotMatch(c.embeds[0].description, /React/);
  assert.deepEqual(c.allowed_mentions, { parse: [] });
  const x = D.cancelledMessage(hourly, t, TZ);
  assert.match(x.embeds[0].description, /~~\*\*When:\*\* Tue Jan 12/); assert.doesNotMatch(x.embeds[0].description, /React/);
  assert.equal(D.editedMessage(hourly, t, { cutoff: new Date(), tz: TZ }, ['start', 'end', 'location']).content.slice(0, 31), '✏️ Updated (time, location). Ch');
});

test('mergeReactions: Discord overrides only when reactions changed; cutoff fills roster and hours', () => {
  const roster = [{ person_id: 'P-1', discord_user_id: 'd1' }, { person_id: 'P-2', discord_user_id: 'd2' }, { person_id: 'P-3' }];
  const people = roster.concat([{ person_id: 'P-9', discord_user_id: 'd9' }]);
  const now = new Date('2027-01-12T20:00:00Z');
  // P-1 answered on the web after their earlier 👍 was recorded; reactions unchanged so web stays.
  const existing = [{ attendance_id: 'AT-1', person_id: 'P-1', rsvp: 'not_attending', rsvp_source: 'web', reactions: '👍' }];
  let r = D.mergeReactions(existing, roster, people, { d1: ['👍'], d2: ['🕐'], d9: ['👍'], dx: ['❌'] }, now, false, 3);
  assert.deepEqual(r.updates, []);
  assert.deepEqual(r.inserts.map((i) => [i.person_id, i.rsvp, i.has_clock]), [['P-2', 'not_attending', true], ['P-9', 'attending', false]]);
  assert.deepEqual(r.unmatched, ['dx']); assert.deepEqual(r.notLinked, ['P-3']);
  // Now P-1 adds a clock: Discord is newer.
  r = D.mergeReactions(existing, roster, people, { d1: ['👍', '🕐'] }, now, false, 3);
  assert.equal(r.updates[0].patch.rsvp, 'attending'); assert.equal(r.updates[0].patch.rsvp_source, 'discord');
  // Final: everyone gets a row and hours.
  r = D.mergeReactions(existing, roster, people, { d1: ['👍'] }, now, true, 3);
  assert.deepEqual(r.updates, [{ attendance_id: 'AT-1', patch: { hours_credited: 0 } }]);
  assert.deepEqual(r.inserts.map((i) => [i.person_id, i.rsvp, i.hours_credited]), [['P-2', 'no_response', 0], ['P-3', 'no_response', 0]]);
});

test('attendance report', () => {
  const r = D.attendanceReport('Build', 3, [
    { name: 'Zed', rsvp: 'no_response', linked: false }, { name: 'Amy', rsvp: 'attending', reactions: '👍', linked: true, note: 'late' },
    { name: 'Bo', rsvp: 'not_attending', reactions: '❌', linked: true }]);
  assert.equal(r.top, '**Build**: 1 attended (3 hrs each) · 1 didn\'t attend · 1 no response');
  assert.equal(r.tables.length, 1);
  const lines = r.tables[0].split('\n');
  assert.match(lines[2], /^Amy/); assert.match(lines[4], /^Zed \(not linked\)/);
});
