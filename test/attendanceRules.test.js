const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const TZ = 'America/Chicago';

test('thumbs up in any skin tone means attending, even with other reactions', () => {
  assert.strictEqual(D.rsvpFromReactions(['👍']), 'attending');
  assert.strictEqual(D.rsvpFromReactions(['👍🏾']), 'attending');
  assert.strictEqual(D.rsvpFromReactions(['❌', '👍🏻']), 'attending');
  assert.strictEqual(D.rsvpFromReactions(['🕐', '👍']), 'attending');
});

test('other reactions without thumbs up mean not attending; none means no response', () => {
  assert.strictEqual(D.rsvpFromReactions(['❌']), 'not_attending');
  assert.strictEqual(D.rsvpFromReactions(['🕐']), 'not_attending');
  assert.strictEqual(D.rsvpFromReactions([]), 'no_response');
  assert.strictEqual(D.rsvpFromReactions(undefined), 'no_response');
});

test('clock category covers clock faces, alarm clock, stopwatch, timer only', () => {
  for (const e of ['🕐', '🕧', '🕙', '⏰', '⏱️', '⏲️', '⏱']) assert.ok(D.isClockEmoji(e), e);
  for (const e of ['⌛', '⏳', '⌚', '👍', '❌', '📅']) assert.ok(!D.isClockEmoji(e), e);
});

test('nudge once: clock without thumbs up, not already nudged', () => {
  assert.strictEqual(D.shouldNudge(['🕐'], ''), true);
  assert.strictEqual(D.shouldNudge(['🕐', '👍'], ''), false);
  assert.strictEqual(D.shouldNudge(['🕐'], '2027-01-10T12:00:00Z'), false);
  assert.strictEqual(D.shouldNudge(['❌'], ''), false);
});

test('mergeRsvp: most recent wins', () => {
  const a = { rsvp: 'attending', source: 'discord', at: new Date('2027-01-10T10:00:00Z') };
  const b = { rsvp: 'not_attending', source: 'web', at: new Date('2027-01-10T11:00:00Z') };
  assert.strictEqual(D.mergeRsvp(a, b), b);
  assert.strictEqual(D.mergeRsvp(b, a), b);
  assert.strictEqual(D.mergeRsvp(null, a), a);
});

test('cutoff: evening meeting closes at midnight after the start day', () => {
  const c = D.cutoffAt({ type: 'hourly', start: D.tzDate(2027, 1, 12, 18, 0, TZ), end: D.tzDate(2027, 1, 12, 21, 0, TZ) }, '10:00', TZ);
  assert.strictEqual(c.getTime(), D.tzDate(2027, 1, 13, 0, 0, TZ).getTime());
});

test('cutoff: meeting ending at or after midnight closes at 10 am', () => {
  const at = D.cutoffAt({ type: 'hourly', start: D.tzDate(2027, 1, 12, 20, 0, TZ), end: D.tzDate(2027, 1, 13, 0, 0, TZ) }, '10:00', TZ);
  assert.strictEqual(at.getTime(), D.tzDate(2027, 1, 13, 10, 0, TZ).getTime());
  const late = D.cutoffAt({ type: 'hourly', start: D.tzDate(2027, 1, 12, 20, 0, TZ), end: D.tzDate(2027, 1, 13, 2, 0, TZ) }, '10:00', TZ);
  assert.strictEqual(late.getTime(), D.tzDate(2027, 1, 13, 10, 0, TZ).getTime());
});

test('cutoff: all-day and multi-day children close at midnight after the day', () => {
  const c = D.cutoffAt({ type: 'multi_day_child', date: '2027-03-18' }, '10:00', TZ);
  assert.strictEqual(c.getTime(), D.tzDate(2027, 3, 19, 0, 0, TZ).getTime());
});

test('planAttendance: roster plus known reactors; unknown reactors block finalizing', () => {
  const people = [
    { person_id: 'P-0001', discord_user_id: '111' },
    { person_id: 'P-0002', discord_user_id: '' },
    { person_id: 'P-0003', discord_user_id: '333' }, // not on roster
  ];
  const res = D.planAttendance(people.slice(0, 2), people, { 111: ['🕐'], 333: ['👍'], 999: ['👍'] });
  assert.deepStrictEqual(Array.from(res.rows, (r) => [r.person_id, r.rsvp, r.has_clock]), [
    ['P-0001', 'not_attending', true],
    ['P-0002', 'no_response', false],
    ['P-0003', 'attending', false],
  ]);
  assert.deepStrictEqual(Array.from(res.notLinked), ['P-0002']);
  assert.deepStrictEqual(Array.from(res.unmatched), ['999']);
});
