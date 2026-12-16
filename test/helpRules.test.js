const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const H = 3600000, DAY = 24 * H;
const slots = [
  { slot_type: 'chaperone', label: 'Chaperone', person_id: '' }, { slot_type: 'chaperone', label: 'Chaperone', person_id: '' }, { slot_type: 'chaperone', label: 'Chaperone', person_id: 'P-1' },
  { slot_type: 'volunteer', label: 'Drive the trailer', person_id: '' }, { slot_type: 'ride', label: 'Ride', person_id: 'P-2', seats: 3 },
  { slot_type: 'meal', label: 'Meat meal', seats: 20, household_id: '' }, { slot_type: 'meal', label: 'Vegetarian meal', seats: 20, household_id: 'H-1' }
];

test('help needs: open spots grouped by kind and label, meals first, rides and taken spots left out', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(D.helpNeeds(slots))), [
    { type: 'meal', label: 'Meat meal', open: 1, serves: 20 }, { type: 'chaperone', label: 'Chaperone', open: 2, serves: 0 }, { type: 'volunteer', label: 'Drive the trailer', open: 1, serves: 0 }]);
  assert.deepEqual(D.helpNeeds([{ slot_type: 'meal', household_id: 'H-1' }]), []);
  assert.equal(D.helpNeedText({ type: 'chaperone', label: 'Chaperone', open: 2 }), 'Chaperone: 2 spots (adults with current Youth Protection screening)');
  assert.equal(D.helpNeedText({ type: 'volunteer', label: 'Volunteer', open: 1 }), 'Volunteer: 1 spot');
});

test('help message: open spots with a sign-up link, covered and cancelled versions, never pings', () => {
  const ev = { event_id: 'E-0105', title: 'Build day', location: 'Shop' };
  const t = { start: new Date('2027-01-16T15:00:00Z'), end: new Date('2027-01-16T23:00:00Z'), date: false };
  const m = D.helpMessage(ev, t, D.helpNeeds(slots), 'https://app.example.com/', 'America/Chicago');
  assert.match(m.content, /^🙋 \*\*Help needed: Build day\*\*\n.*Shop\n• Meat meal for 20: a family to bring it\n• Chaperone: 2 spots/);
  assert.match(m.content, /https:\/\/app\.example\.com\/#help\/E-0105$/);
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  assert.match(D.helpMessage(ev, t, [], '', 'America/Chicago').content, /^✅ \*\*Covered: Build day\*\*[\s\S]*Thank you!$/);
  assert.match(D.helpMessage(ev, t, [], '', 'America/Chicago', true).content, /^~~🙋 Help needed: Build day~~/);
});

test('help posts: once, 2 days or less before, in the daytime; then edited as spots change', () => {
  const now = Date.parse('2027-01-12T18:00:00Z');
  const item = (o) => Object.assign({ event: { event_id: 'E-1', status: 'active' }, start: now + DAY, slots, post: null }, o);
  const plan = (items, hour) => D.helpPostPlan(items, now, hour == null ? 12 : hour, { daysBefore: 2 });
  assert.deepEqual(plan([item()]).map((a) => a.action), ['post']);
  assert.equal(plan([item()], 3).length, 0, 'not at 3 am');
  assert.equal(plan([item({ start: now + 3 * DAY })]).length, 0, 'too early');
  assert.equal(plan([item({ start: now - H })]).length, 0, 'already started');
  assert.equal(plan([item({ slots: [{ slot_type: 'volunteer', person_id: 'P-1' }] })]).length, 0, 'nothing open');
  const shown = plan([item()])[0].shown, live = { channel_id: 'C', message_id: 'm1', shown };
  assert.equal(plan([item({ post: live })], 3).length, 0, 'no change, no edit');
  const filled = plan([item({ post: live, slots: [] })], 3);
  assert.deepEqual([filled[0].action, filled[0].needs.length], ['edit', 0], 'covered, edited at any hour');
  const gone = plan([item({ post: live, event: { event_id: 'E-1', status: 'cancelled' } })]);
  assert.deepEqual([gone[0].action, gone[0].cancelled], ['edit', true]);
  assert.equal(plan([item({ post: Object.assign({}, live, { shown: 'cancelled' }), event: { status: 'cancelled' } })]).length, 0);
  assert.equal(plan([item({ event: { status: 'cancelled' } })]).length, 0, 'never posted, nothing to strike');
  const failed = (tries, ago) => item({ post: { tries, tried_at: new Date(now - ago).toISOString() } });
  assert.equal(plan([failed(1, 10 * 60000)]).length, 0, 'wait an hour after a failure');
  assert.equal(plan([failed(1, 2 * H)]).length, 1);
  assert.equal(plan([failed(3, 2 * H)]).length, 0, 'three tries at most');
});

test('late withdrawal: less than 3 days before the start, and not after it', () => {
  const now = Date.parse('2027-01-12T18:00:00Z');
  assert.equal(D.helpIsLate(now + 2 * DAY, now), true);
  assert.equal(D.helpIsLate(now + 4 * DAY, now), false);
  assert.equal(D.helpIsLate(now - H, now), false);
});

test('open spots a viewer could take: meals for families, unblocked spots, next 2 weeks only', () => {
  const now = Date.parse('2027-01-12T18:00:00Z'), iso = (ms) => new Date(ms).toISOString();
  const ev = (o) => Object.assign({ status: 'active', start: iso(now + DAY), end: iso(now + DAY + 3 * H), slots: [] }, o);
  const events = [
    ev({ meal: { spots: [{ provider: '' }, { provider: 'Lee family' }] }, slots: [{ type: 'chaperone', taken: false, blocked: '' }, { type: 'chaperone', taken: false, blocked: 'Only adults' }, { type: 'ride', taken: true }] }),
    ev({ start: iso(now + 20 * DAY), end: iso(now + 20 * DAY + H), slots: [{ type: 'volunteer' }] }),
    ev({ status: 'cancelled', slots: [{ type: 'volunteer' }] }),
    ev({ type: 'multi_day', days: [ev({ slots: [{ type: 'volunteer', taken: true }, { type: 'volunteer' }] })] })
  ];
  assert.equal(D.helpOpenFor(events, now, 14, true), 3);
  assert.equal(D.helpOpenFor(events, now, 14, false), 2);
  assert.deepEqual(D.homeTodos({ help: 2 }).map((t) => [t.key, t.href]), [['help', '#help']]);
});

test('meals: two families by default, one for each meal; older single meals are converted', () => {
  assert.deepEqual(D.parseMealSlots(''), [{ label: 'Vegetarian meal', serves: 20 }, { label: 'Meat meal', serves: 20 }]);
  assert.deepEqual(D.parseMealSlots('Lunch: 30, Snacks'), [{ label: 'Lunch', serves: 30 }, { label: 'Snacks', serves: 0 }]);
  const want = D.parseMealSlots('');
  assert.deepEqual(D.mealSlotPlan([], want), { add: want, relabel: [] });
  assert.deepEqual(D.mealSlotPlan([{ slot_id: 'S-1', label: 'Team meal', household_id: '' }], want), { add: [want[1]], relabel: [{ slot_id: 'S-1', label: 'Vegetarian meal', seats: 20 }] });
  assert.deepEqual(D.mealSlotPlan([{ slot_id: 'S-1', label: 'Team meal', household_id: 'H-1' }], want), { add: [want[1]], relabel: [] }, 'a family that took the old meal keeps it');
  assert.deepEqual(D.mealSlotPlan([{ slot_id: 'S-1', label: 'Meat meal' }, { slot_id: 'S-2', label: 'Vegetarian meal' }], want), { add: [], relabel: [] });
  assert.equal(D.mealText({ label: 'Meat meal', seats: 20 }), 'Meat meal for 20');
  assert.equal(D.mealText({ label: '' }), 'Team meal');
});
