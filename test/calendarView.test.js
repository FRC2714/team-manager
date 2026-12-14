const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const timedRow = { calendar_role: 'team_meeting', status: 'active', meeting_type: 'hourly',
  last_synced_snapshot: JSON.stringify({ start: '2027-01-13T00:00:00.000Z', end: '2027-01-13T03:00:00.000Z' }) }; // 6 to 9 pm Jan 12 Chicago
const dayRow = { calendar_role: 'team_meeting', status: 'active', meeting_type: 'all_day',
  last_synced_snapshot: JSON.stringify({ start: '2027-01-16', end: '2027-01-17' }) };

test('visible calendars by role', () => {
  assert.deepEqual(D.visibleCalendarRoles({ roles: ['parent'] }), ['team_meeting', 'informational']);
  assert.deepEqual(D.visibleCalendarRoles({ roles: ['mentor'] }), ['team_meeting', 'informational', 'mentor']);
});

test('event timing from the snapshot', () => {
  const t = D.eventTiming(dayRow, 'America/Chicago');
  assert.equal(t.date, '2027-01-16'); assert.equal(t.start.toISOString(), '2027-01-16T06:00:00.000Z');
});

test('RSVP open until cutoff, never for cancelled, parents of multi-day, or finalized', () => {
  assert.equal(D.rsvpOpen(timedRow, new Date('2027-01-13T05:00:00Z'), '10:00', false, 'America/Chicago'), true);  // 11 pm
  assert.equal(D.rsvpOpen(timedRow, new Date('2027-01-13T06:00:00Z'), '10:00', false, 'America/Chicago'), false); // midnight
  assert.equal(D.rsvpOpen(timedRow, new Date('2027-01-12T00:00:00Z'), '10:00', true, 'America/Chicago'), false);
  assert.equal(D.rsvpOpen(Object.assign({}, timedRow, { status: 'cancelled' }), new Date('2027-01-12T00:00:00Z'), '10:00', false), false);
  assert.equal(D.rsvpOpen(Object.assign({}, dayRow, { meeting_type: 'multi_day' }), new Date('2027-01-12T00:00:00Z'), '10:00', false), false);
  assert.equal(D.rsvpOpen(Object.assign({}, timedRow, { calendar_role: 'informational' }), new Date('2027-01-12T00:00:00Z'), '10:00', false), false);
});

test('RSVP targets: self and active children only', () => {
  const people = [
    { person_id: 'P-1', type: 'parent', status: 'active', household_id: 'H-1' },
    { person_id: 'P-2', type: 'student', status: 'active', household_id: 'H-1' },
    { person_id: 'P-3', type: 'student', status: 'alumni', household_id: 'H-1' },
    { person_id: 'P-4', type: 'student', status: 'active', household_id: 'H-2' }];
  assert.deepEqual(D.rsvpTargets({ person_id: 'P-1', householdIds: ['H-1'] }, people).map((p) => p.person_id), ['P-2']);
  assert.deepEqual(D.rsvpTargets({ person_id: 'P-4', householdIds: [] }, people).map((p) => p.person_id), ['P-4']);
});

test('meal summary shows counts only', () => {
  assert.deepEqual(D.mealSummary(['a', 'b', 'c'], { b: true }), { headcount: 3, dietary: 1, note: '1 with dietary needs, see lead mentor' });
  assert.equal(D.mealSummary([], {}).note, '');
});
