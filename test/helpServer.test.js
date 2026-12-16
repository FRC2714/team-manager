// Help needed: signups, withdrawals and the Discord ask, run through the real server code.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MGR = 'dana@team2714.com', KID = 'maya@team2714.com', MOM = 'elena@example.com';

function team(now) {
  const e = fake(now || '2027-01-12T12:00:00-06:00');
  e.seed('_config', [['season', '2027'], ['discord_posting', 'on'], ['discord_relay_url', ''], ['discord_channel_announcements', 'C-ANN'], ['app_url', 'https://app.example.com/']].map(([key, value]) => ({ key, value })));
  e.seed('Households', [{ household_id: 'H-0001', primary_guardian_id: 'P-0020', signin_emails: MOM }]);
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'Rodriguez', status: 'active', team_email: KID, household_id: 'H-0001' },
    { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'Kessler', status: 'active', team_email: MGR, screening_expires: '2028-08-01' },
    { person_id: 'P-0020', type: 'parent', first: 'Elena', last: 'Rodriguez', status: 'active', personal_email: MOM, household_id: 'H-0001', screening_expires: '2028-09-01' }
  ]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }]);
  const ev = (event_id, title, start, end) => ({ event_id, title, calendar_role: 'team_meeting', meeting_type: 'hourly', status: 'active', required: true, hours: 3, start: start.slice(0, 16).replace('T', ' '), end: end.slice(0, 16).replace('T', ' '), last_synced_snapshot: JSON.stringify({ start, end }) });
  e.seed('Events', [ev('E-0001', 'Build meeting', '2027-01-13T18:00:00-06:00', '2027-01-13T21:00:00-06:00'), ev('E-0002', 'Scrimmage', '2027-01-23T09:00:00-06:00', '2027-01-23T17:00:00-06:00')]);
  [MGR, KID, MOM].forEach(e.signIn);
  return e;
}
const event = (e, who, id) => e.ok(who, 'api_calendar', 90).events.find((x) => x.event_id === id);

test('a manager asks for a meal and chaperones; a family takes them and withdraws late, and the managers hear', () => {
  const e = team();
  assert.strictEqual(e.call(KID, 'api_slotAdd', 'E-0001', 'meal', '', 1).error, 'FORBIDDEN');
  e.ok(MGR, 'api_slotAdd', 'E-0001', 'meal', '', 5);
  assert.match(e.call(MGR, 'api_slotAdd', 'E-0001', 'meal', '', 1).error, /already has a meal/);
  e.ok(MGR, 'api_slotAdd', 'E-0001', 'chaperone', '', 2);
  assert.strictEqual(e.rows('Signups').filter((s) => s.slot_type === 'meal').length, 1);

  const seen = event(e, MOM, 'E-0001');
  assert.ok(seen.meal && !seen.meal.provider);
  assert.strictEqual(seen.slots.filter((s) => !s.taken && !s.blocked).length, 2);
  assert.ok(e.ok(MOM, 'api_home').todos.some((t) => t.key === 'help' && t.count === 3), 'home points the family at 3 open spots');

  e.ok(MOM, 'api_mealSignup', seen.meal.slot_id, true);
  e.ok(MOM, 'api_slotTake', seen.slots[0].slot_id, true);
  const mine = event(e, MOM, 'E-0001');
  assert.ok(mine.meal.mine && mine.slots[0].mine && mine.slots[0].status === 'pending');

  const before = e.mail.length;
  e.ok(MOM, 'api_mealSignup', seen.meal.slot_id, false);
  e.ok(MOM, 'api_slotTake', seen.slots[0].slot_id, false);
  const sent = e.mail.slice(before);
  assert.strictEqual(sent.length, 2, 'one email per withdrawal, the event is tomorrow');
  assert.ok(sent.every((m) => m.to.includes(MGR) && /pulled out: Build meeting/.test(m.subject)));
  assert.match(sent[0].htmlBody, /the team meal/);
  assert.match(sent[0].htmlBody, /#help\/E-0001/);

  e.ok(MGR, 'api_slotRemove', seen.meal.slot_id);
  assert.strictEqual(event(e, MGR, 'E-0001').meal, null, 'a manager can take the meal ask away');
});

test('withdrawing more than 3 days ahead tells no one', () => {
  const e = team();
  e.ok(MGR, 'api_slotAdd', 'E-0002', 'volunteer', 'Score table', 1);
  const id = event(e, KID, 'E-0002').slots[0].slot_id;
  e.ok(KID, 'api_slotTake', id, true);
  const before = e.mail.length;
  e.ok(KID, 'api_slotTake', id, false);
  assert.strictEqual(e.mail.length, before);
});

test('Discord: one ask 2 days before, edited when the spots fill, and not for events further out', () => {
  const e = team();
  e.ok(MGR, 'api_slotAdd', 'E-0001', 'chaperone', '', 1);
  e.ok(MGR, 'api_slotAdd', 'E-0002', 'volunteer', '', 1);
  e.g.helpPosts();
  assert.strictEqual(e.discord.posts.length, 1);
  const p = e.discord.posts[0];
  assert.match(p.content, /Help needed: Build meeting\*\*[\s\S]*Chaperone: 1 spot[\s\S]*https:\/\/app\.example\.com\/#help\/E-0001/);
  assert.deepStrictEqual(p.allowed_mentions, { parse: [] });
  assert.strictEqual(JSON.parse(e.rows('Events').find((x) => x.event_id === 'E-0001').help_post).message_id, 'msg1');

  e.g.helpPosts();
  assert.strictEqual(e.discord.posts.length + e.discord.edits.length, 1, 'nothing changed, nothing sent');

  e.ok(MOM, 'api_slotTake', event(e, MOM, 'E-0001').slots[0].slot_id, true);
  e.g.helpPosts();
  assert.strictEqual(e.discord.edits.length, 1);
  assert.match(e.discord.edits[0].content, /Covered: Build meeting/);
});

test('Discord: nothing is posted while posting is off', () => {
  const e = team();
  e.ok(MGR, 'api_settingsSet', 'discord_posting', 'off');
  e.ok(MGR, 'api_slotAdd', 'E-0001', 'chaperone', '', 1);
  e.g.helpPosts();
  assert.strictEqual(e.discord.posts.length, 0);
});
