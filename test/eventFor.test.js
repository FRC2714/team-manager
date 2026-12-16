const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const stu = (sub) => ({ type: 'student', status: 'active', subteam: sub });
const men = { type: 'mentor', status: 'active' };

test('picks: known keys only, subteams must exist, at least one', () => {
  assert.deepStrictEqual(D.eventForPick(['students', 'bogus', 'sub:Business', 'students'], ['Business']), { list: ['students', 'sub:Business'], error: '' });
  assert.match(D.eventForPick(['sub:Robots'], ['Business']).error, /Unknown subteam/);
  assert.match(D.eventForPick([], []).error, /at least one/);
});

test('roster and attendance follow the audience; blank keeps the old default', () => {
  assert.ok(D.eventForOnRoster('', stu('X')) && D.eventForOnRoster('', men));
  assert.ok(D.eventForOnRoster('students', stu()) && !D.eventForOnRoster('students', men));
  assert.ok(D.eventForOnRoster('sub:Business', stu('Business')) && !D.eventForOnRoster('sub:Business', stu('Design')));
  assert.ok(!D.eventForOnRoster('parents', stu()) && !D.eventForOnRoster('parents', men));
  assert.ok(D.eventForOnRoster('leads', { ...stu('X'), isLead: true }) && !D.eventForOnRoster('leads', stu('X')) && !D.eventForOnRoster('leads', men));
  assert.ok(D.eventForTakesAttendance('leads'));
  assert.strictEqual(D.eventForLabel('leads,mentors'), 'Student leaders, Mentors');
  assert.ok(!D.eventForTakesAttendance('parents') && D.eventForTakesAttendance('parents,mentors') && D.eventForTakesAttendance(''));
  assert.ok(!D.takesAttendance({ calendar_role: 'team_meeting', status: 'active', meeting_type: 'hourly', audience: 'parents' }));
});

test('who sees an event in the app', () => {
  assert.ok(D.eventForVisible('mentors', { staff: true }));
  assert.ok(!D.eventForVisible('mentors', { person: stu('X') }));
  assert.ok(D.eventForVisible('sub:Business', { person: stu('Business') }));
  assert.ok(D.eventForVisible('parents', { guardian: true }));
  assert.ok(D.eventForVisible('students', { guardian: true, kids: [stu('X')] }));
  assert.ok(!D.eventForVisible('mentors', { guardian: true, kids: [stu('X')] }));
  assert.ok(D.eventForVisible('', { person: stu('X') }));
});

test('guests, reading it back from Google, labels', () => {
  assert.deepStrictEqual(D.eventForGuests(['students', 'parents', 'sub:Business', 'sub:Design'], { students: 's@t', parents: 'p@t' }, { Business: 'b@t' }), ['s@t', 'p@t', 'b@t']);
  assert.strictEqual(D.eventForOf({ extendedProperties: { private: { team_manager_for: 'students, sub:Business' } } }), 'students,sub:Business');
  assert.strictEqual(D.eventForOf({}), '');
  assert.strictEqual(D.eventForLabel('students,sub:Business'), 'Students, Business');
});

test('calendar sharing: team and informational go to students, parents and mentors; mentor-only to mentors', () => {
  const g = { students: 's@t', parents: 'P@t', mentors: 'm@t', alumni: 'a@t' };
  assert.deepStrictEqual(D.calendarShareGroups('team_meeting', g), ['s@t', 'p@t', 'm@t']);
  assert.deepStrictEqual(D.calendarShareGroups('informational', g), ['s@t', 'p@t', 'm@t']);
  assert.deepStrictEqual(D.calendarShareGroups('mentor', g), ['m@t']);
  assert.deepStrictEqual(D.calendarShareGroups('team_meeting', { students: 's@t' }), ['s@t'], 'unset groups are skipped');
  const acl = [{ role: 'reader', scope: { type: 'group', value: 'S@t' } }, { role: 'freeBusyReader', scope: { type: 'group', value: 'p@t' } }];
  assert.deepStrictEqual(D.calendarSharesMissing(acl, ['s@t', 'p@t', 'm@t']), ['p@t', 'm@t'], 'free/busy only does not count');
});
