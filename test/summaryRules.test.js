const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();
const TZ = 'America/Chicago';
const ev = (id, role, s, e, o) => Object.assign({ event_id: id, calendar_role: role, status: 'active', meeting_type: /T/.test(s) ? 'hourly' : 'all_day',
  title: 'Ev ' + id, location: '', last_synced_snapshot: JSON.stringify({ start: s, end: e }) }, o);

test('lastScheduled finds the most recent Sunday noon', () => {
  assert.equal(D.lastScheduled('SUN 12:00', new Date('2027-01-17T18:00:00Z'), TZ).toISOString(), '2027-01-17T18:00:00.000Z'); // exactly Sun noon
  assert.equal(D.lastScheduled('SUN 12:00', new Date('2027-01-17T17:59:00Z'), TZ).toISOString(), '2027-01-10T18:00:00.000Z');
  assert.equal(D.lastScheduled('MON 09:00', new Date('2027-01-20T12:00:00Z'), TZ).toISOString(), '2027-01-18T15:00:00.000Z');
});

test('windows', () => {
  const sun = new Date('2027-01-17T18:00:00Z');
  const t = D.summaryWindow('team', sun, TZ);
  assert.equal(t.startYmd, '2027-01-18'); assert.equal(t.endYmd, '2027-01-24');
  const m = D.summaryWindow('mentor', sun, TZ);
  assert.equal(m.endYmd, '2027-01-31');
  assert.equal(D.summaryHeader('team', t), '**This week on the team calendar** (Jan 18 to Jan 24)');
});

test('team summary events: start in window, no children, multi-day parent once', () => {
  const win = D.summaryWindow('team', new Date('2027-01-17T18:00:00Z'), TZ);
  const all = [
    ev('E-1', 'team_meeting', '2027-01-19T00:00:00.000Z', '2027-01-19T03:00:00.000Z'), // Mon Jan 18 6 pm
    ev('E-2', 'team_meeting', '2027-01-23', '2027-01-26', { meeting_type: 'multi_day' }),
    ev('E-3', 'team_meeting', '2027-01-23', '2027-01-24', { meeting_type: 'multi_day_child' }),
    ev('E-4', 'informational', '2027-01-20', '2027-01-21'),
    ev('E-5', 'team_meeting', '2027-01-17T20:00:00.000Z', '2027-01-17T22:00:00.000Z')]; // Sunday itself: not in window
  assert.deepEqual(D.summaryEvents(all, 'team', win, ['team_meeting'], TZ).map((e) => e.event_id), ['E-1', 'E-2']);
  assert.deepEqual(D.summaryEvents(all, 'team', win, ['informational'], TZ).map((e) => e.event_id), ['E-4']);
  assert.equal(D.summaryLine(all[1], TZ), 'Sat Jan 23 to Mon Jan 25 · Ev E-2');
});

test('team summary edits in place: struck changes, cancelled, new', () => {
  const a = ev('E-1', 'team_meeting', '2027-01-19T00:00:00.000Z', '2027-01-19T03:00:00.000Z', { location: 'Shop' });
  const b = ev('E-2', 'team_meeting', '2027-01-20T00:00:00.000Z', '2027-01-20T03:00:00.000Z');
  const shown = [D.summaryItem(a, TZ), D.summaryItem(b, TZ)];
  const a2 = Object.assign({}, a, { location: 'Gym' });
  const b2 = Object.assign({}, b, { status: 'cancelled' });
  const c = ev('E-9', 'team_meeting', '2027-01-21T00:00:00.000Z', '2027-01-21T02:00:00.000Z');
  const lines = D.renderTeamSummary(shown, [a2, b2, c], { 'E-1': a2, 'E-2': b2, 'E-9': c }, TZ);
  assert.deepEqual(lines, [
    '~~Mon Jan 18, 6:00 pm to 9:00 pm · Ev E-1 · Shop~~',
    'Mon Jan 18, 6:00 pm to 9:00 pm · Ev E-1 · Gym (updated: location)',
    '~~Tue Jan 19, 6:00 pm to 9:00 pm · Ev E-2~~ **Cancelled**',
    '**New** Wed Jan 20, 6:00 pm to 8:00 pm · Ev E-9']);
});
