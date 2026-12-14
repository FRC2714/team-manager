const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const CTX = { allDayHours: 8, tz: 'America/Chicago', finalizedEventIds: {} };
const timed = (o) => Object.assign({ id: 'g1', status: 'confirmed', summary: 'Build meeting [MEALS]', htmlLink: 'https://cal/x',
  start: { dateTime: '2027-01-12T18:00:00-06:00' }, end: { dateTime: '2027-01-12T21:00:00-06:00' } }, o);
const multi = (o) => Object.assign({ id: 'm1', status: 'confirmed', summary: 'Fort Worth', start: { date: '2027-03-18' }, end: { date: '2027-03-21' } }, o);
const inserts = (ops) => ops.filter((o) => o.op === 'insert').map((o) => o.row);
// Turn a plan's inserts into existing rows, giving them ids.
function rows(plan) {
  let n = 0; const map = {};
  return inserts(plan.ops).map((r, i) => { const id = 'E-' + (++n); map[plan.ops.filter((o) => o.op === 'insert')[i].ref] = id; return Object.assign({ event_id: id }, r); })
    .map((r) => Object.assign(r, { parent_event_id: map[r.parent_event_id] || r.parent_event_id }));
}

test('new timed team event: hours from length, tags stripped, meals flagged, sheet times in team time', () => {
  const p = D.planEventSync(timed(), [], 'team_meeting', CTX);
  assert.equal(p.change, 'new');
  const r = inserts(p.ops)[0];
  assert.equal(r.title, 'Build meeting'); assert.equal(r.hours, 3); assert.equal(r.required, true); assert.equal(r.meals, true);
  assert.equal(r.start, '2027-01-12 18:00'); assert.equal(r.end, '2027-01-12 21:00'); assert.equal(r.meeting_type, 'hourly');
});

test('informational events take no hours and are not required', () => {
  const r = inserts(D.planEventSync(timed({ summary: 'School closed [MEALS]' }), [], 'informational', CTX).ops)[0];
  assert.equal(r.hours, ''); assert.equal(r.required, false); assert.equal(r.meals, false);
});

test('unchanged event makes no ops; edit marks edited and names fields', () => {
  const existing = rows(D.planEventSync(timed(), [], 'team_meeting', CTX));
  assert.deepEqual(D.planEventSync(timed(), existing, 'team_meeting', CTX).ops, []);
  const p = D.planEventSync(timed({ location: 'Shop', end: { dateTime: '2027-01-12T22:00:00-06:00' } }), existing, 'team_meeting', CTX);
  assert.equal(p.change, 'edited'); assert.deepEqual(p.changed, ['location', 'end']);
  assert.equal(p.ops[0].patch.status, 'edited'); assert.equal(p.ops[0].patch.hours, 4);
});

test('cancelled event cancels the row once', () => {
  const existing = rows(D.planEventSync(timed(), [], 'team_meeting', CTX));
  const p = D.planEventSync({ id: 'g1', status: 'cancelled' }, existing, 'team_meeting', CTX);
  assert.equal(p.change, 'cancelled'); assert.equal(p.ops[0].patch.status, 'cancelled');
  existing[0].status = 'cancelled';
  assert.equal(D.planEventSync({ id: 'g1', status: 'cancelled' }, existing, 'team_meeting', CTX).change, 'none');
  assert.equal(D.planEventSync({ id: 'nope', status: 'cancelled' }, [], 'team_meeting', CTX).change, 'none');
});

test('multi-day team event: parent with no hours plus one child per day', () => {
  const p = D.planEventSync(multi(), [], 'team_meeting', CTX);
  const ins = inserts(p.ops);
  assert.equal(ins[0].meeting_type, 'multi_day'); assert.equal(ins[0].hours, '');
  assert.equal(ins[0].start, '2027-03-18'); assert.equal(ins[0].end, '2027-03-20');
  assert.deepEqual(ins.slice(1).map((r) => [r.gcal_event_id, r.meeting_type, r.hours, r.parent_event_id]),
    [['m1#2027-03-18', 'multi_day_child', 8, '$P'], ['m1#2027-03-19', 'multi_day_child', 8, '$P'], ['m1#2027-03-20', 'multi_day_child', 8, '$P']]);
});

test('span change adds and cancels children but never touches a finalized one', () => {
  const existing = rows(D.planEventSync(multi(), [], 'team_meeting', CTX));
  const first = existing.find((r) => r.gcal_event_id === 'm1#2027-03-18');
  const ctx = Object.assign({}, CTX, { finalizedEventIds: { [first.event_id]: true } });
  const p = D.planEventSync(multi({ start: { date: '2027-03-19' }, end: { date: '2027-03-22' } }), existing, 'team_meeting', ctx);
  const ins = inserts(p.ops).map((r) => r.gcal_event_id);
  assert.deepEqual(ins, ['m1#2027-03-21']);
  const touched = p.ops.filter((o) => o.op === 'update').map((o) => o.match.event_id);
  assert.ok(!touched.includes(first.event_id));
  assert.ok(p.ops.some((o) => o.op === 'update' && o.patch.status === 'edited' && o.patch.gcal_event_id === 'm1#2027-03-19'));
});

test('multi-day events on other calendars get no children', () => {
  assert.equal(inserts(D.planEventSync(multi(), [], 'informational', CTX).ops).length, 1);
});
