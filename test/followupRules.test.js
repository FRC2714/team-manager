const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const people = [
  { person_id: 'P-1', type: 'student', status: 'active', first: 'Ana', last: 'Lee' },
  { person_id: 'P-2', type: 'student', status: 'active', first: 'Bo', last: 'Ng' },
  { person_id: 'P-3', type: 'mentor', status: 'active', first: 'Cy', last: 'Ross' },
  { person_id: 'P-4', type: 'student', status: 'inactive', first: 'Di', last: 'Old' },
  { person_id: 'P-5', type: 'parent', status: 'active', first: 'Ed', last: 'Dad' }
];
const ev = (id, d) => ({ event_id: id, start: d });
const closed = [ev('E-1', '2027-01-05'), ev('E-2', '2027-01-07'), ev('E-3', '2027-01-12'), ev('E-4', '2027-01-14')];
const at = (e, p, rsvp, extra) => Object.assign({ event_id: e, person_id: p, rsvp }, extra || {});

test('noResponseList: last n all no_response, split students and mentors', () => {
  const rows = [
    at('E-2', 'P-1', 'attending'), at('E-3', 'P-1', 'no_response'), at('E-4', 'P-1', 'no_response'), at('E-1', 'P-1', 'no_response'),
    at('E-2', 'P-2', 'no_response'), at('E-3', 'P-2', 'no_response'), at('E-4', 'P-2', 'no_response'),
    at('E-2', 'P-3', 'no_response'), at('E-3', 'P-3', 'no_response'), at('E-4', 'P-3', ''),
    at('E-2', 'P-4', 'no_response'), at('E-3', 'P-4', 'no_response'), at('E-4', 'P-4', 'no_response')
  ];
  const r = D.noResponseList(closed, rows, people, 3);
  assert.deepEqual(r.students.map((x) => x.person_id), ['P-2']);   // P-1 answered at E-2; P-4 inactive
  assert.deepEqual(r.mentors.map((x) => x.person_id), ['P-3']);    // blank rsvp counts as no response
});

test('noResponseList: fewer than n tracked meetings are skipped; a kiosk check-in counts as a response', () => {
  const rows = [
    at('E-3', 'P-1', 'no_response'), at('E-4', 'P-1', 'no_response'),
    at('E-2', 'P-2', 'no_response'), at('E-3', 'P-2', 'no_response', { checked_in_at: '2027-01-12T18:05:00Z' }), at('E-4', 'P-2', 'no_response')
  ];
  const r = D.noResponseList(closed, rows, people, 3);
  assert.deepEqual(r.students, []);
});

test('noResponseMessage names people only', () => {
  const m = D.noResponseMessage({ students: [{ name: 'Bo Ng' }], mentors: [] }, 3);
  assert.match(m, /last 3 team meetings/); assert.match(m, /Students: Bo Ng/); assert.doesNotMatch(m, /Mentors:/);
  assert.match(D.noResponseMessage({ students: [], mentors: [] }, 3), /Everyone has responded/);
});

test('kioskEvents: team meetings from 2 hours before start to 2 hours after end; no parents or cancelled', () => {
  const T = { 'E-1': ['2027-01-13T00:00:00Z', '2027-01-13T03:00:00Z'], 'E-2': ['2027-01-13T00:00:00Z', '2027-01-13T03:00:00Z'],
    'E-3': ['2027-01-12T06:00:00Z', '2027-01-15T06:00:00Z'], 'E-4': ['2027-01-13T00:00:00Z', '2027-01-13T03:00:00Z'] };
  const timing = (e) => ({ start: new Date(T[e.event_id][0]), end: new Date(T[e.event_id][1]) });
  const events = [
    { event_id: 'E-1', calendar_role: 'team_meeting', status: 'active', meeting_type: 'hourly' },
    { event_id: 'E-2', calendar_role: 'informational', status: 'active', meeting_type: 'hourly' },
    { event_id: 'E-3', calendar_role: 'team_meeting', status: 'active', meeting_type: 'multi_day' },
    { event_id: 'E-4', calendar_role: 'team_meeting', status: 'cancelled', meeting_type: 'hourly' }
  ];
  const ids = (iso) => D.kioskEvents(events, new Date(iso), timing).map((e) => e.event_id);
  assert.deepEqual(ids('2027-01-12T21:59:00Z'), []);
  assert.deepEqual(ids('2027-01-12T22:00:00Z'), ['E-1']);
  assert.deepEqual(ids('2027-01-13T05:00:00Z'), ['E-1']);
  assert.deepEqual(ids('2027-01-13T05:01:00Z'), []);
});

test('kioskTap: in, out, then in again', () => {
  const now = new Date('2027-01-13T00:10:00Z');
  assert.equal(D.kioskTap(null, now).action, 'in');
  assert.equal(D.kioskTap({ checked_in_at: 'x' }, now).action, 'out');
  const again = D.kioskTap({ checked_in_at: 'x', checked_out_at: 'y' }, now);
  assert.equal(again.action, 'in'); assert.equal(again.patch.checked_out_at, '');
});

test('cutoff: a kiosk check-in wins over a no or no response, and the report flags yes-but-never-checked-in', () => {
  const people2 = [{ person_id: 'P-1', discord_user_id: 'u1' }, { person_id: 'P-2', discord_user_id: 'u2' }];
  const existing = [
    { attendance_id: 'AT-1', person_id: 'P-1', rsvp: 'not_attending', reactions: '❌', checked_in_at: '2027-01-13T00:05:00Z' },
    { attendance_id: 'AT-2', person_id: 'P-2', rsvp: 'attending', reactions: '👍' }
  ];
  const r = D.mergeReactions(existing, people2, people2, { u1: ['❌'], u2: ['👍'] }, new Date(), true, 3);
  const p1 = r.updates.find((u) => u.attendance_id === 'AT-1').patch;
  assert.equal(p1.rsvp, 'attending'); assert.equal(p1.hours_credited, 3);
  const rep = D.attendanceReport('Build', 3, [
    { name: 'Ana', rsvp: 'attending', reactions: '❌', note: '', linked: true, checkedIn: true },
    { name: 'Bo', rsvp: 'attending', reactions: '👍', note: '', linked: true, checkedIn: false }
  ]);
  assert.match(rep.tables[0], /Bo .*RSVP yes, never checked in/);
  assert.match(rep.tables[0], /Ana .*checked in/);
});
