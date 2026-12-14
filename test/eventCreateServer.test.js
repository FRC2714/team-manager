// New events from the Calendar page, run through the real server code with Google Calendar faked.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fake = require('./fakeAppsScript');

const MGR = 'dana@team2714.com', MENTOR = 'raj@team2714.com';

function setup() {
  const e = fake('2026-12-14T12:00:00-06:00');
  e.seed('_config', [['season', '2027'], ['discord_channel_announcements', 'C-ANN'], ['discord_channel_mentors', 'C-MEN']].map(([key, value]) => ({ key, value })));
  e.seed('Calendars', [
    { calendar_key: 'team_meeting', calendar_id: 'team@cal', role: 'team_meeting', discord_channel_id: 'C-ANN' },
    { calendar_key: 'mentor', calendar_id: 'mentor@cal', role: 'mentor', discord_channel_id: 'C-MEN' }
  ]);
  e.seed('People', [
    { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'K', status: 'active', team_email: MGR, screening_expires: '2028-08-01' },
    { person_id: 'P-0011', type: 'mentor', first: 'Raj', last: 'P', status: 'active', team_email: MENTOR, screening_expires: '2028-08-01' }
  ]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }, { email: MENTOR, person_id: 'P-0011', roles: 'mentor' }]);
  [MGR, MENTOR].forEach(e.signIn);
  // A tiny Google Calendar: insert stores the event, list returns what the calendar holds.
  const cals = { 'team@cal': [], 'mentor@cal': [] };
  e.cals = cals;
  e.g.Calendar = vm.runInContext('({})', e.g);
  e.g.Calendar.Events = {
    insert: (ev, calId) => { const it = Object.assign(JSON.parse(JSON.stringify(ev)), { id: 'g' + (cals[calId].length + 1), status: 'confirmed', htmlLink: 'https://calendar.google.com/event?eid=' + calId }); cals[calId].push(it); return it; },
    list: (calId) => ({ items: cals[calId], nextSyncToken: 'tok' })
  };
  return e;
}

test('only managers and admins can create events, and they see the audiences that have a calendar', () => {
  const e = setup();
  assert.strictEqual(e.call(MENTOR, 'api_eventCreate', { audience: 'team' }).error, 'FORBIDDEN');
  assert.deepStrictEqual(e.ok(MENTOR, 'api_calendar').audiences, []);
  assert.deepStrictEqual(e.ok(MGR, 'api_calendar').audiences.map((a) => a.key), ['team', 'mentors']);
  assert.match(e.call(MGR, 'api_eventCreate', { audience: 'info', title: 'Closed', date: '2026-12-21', allDay: true }).error, /No calendar is picked/);
});

test('a team event lands on the team calendar, shows up right away, and is announced', () => {
  const e = setup();
  const r = e.ok(MGR, 'api_eventCreate', { audience: 'team', title: 'Build day', date: '2026-12-19', start: '09:00', end: '17:00', location: 'Shop', meals: true, announce: true, mention: true });
  assert.ok(r.posted && !r.warning);
  assert.strictEqual(e.cals['team@cal'][0].summary, 'Build day [MEALS]');
  assert.strictEqual(e.cals['team@cal'][0].extendedProperties.private.team_manager_created_by, MGR);
  const ev = e.rows('Events').find((x) => x.title === 'Build day');
  assert.ok(ev, 'synced into the Events tab');
  assert.strictEqual(ev.calendar_role, 'team_meeting');
  assert.ok(e.ok(MGR, 'api_calendar').events.some((x) => x.title === 'Build day' && x.takes_attendance));
  const post = e.discord.posts[0];
  assert.match(post.content, /^@everyone New event/);
  assert.match(post.embeds[0].description, /Sat Dec 19, 9:00 am to 5:00 pm[\s\S]*Shop/);
  assert.ok(e.rows('Audit').some((a) => a.field === 'created' && /Build day/.test(a.new)));
});

test('mentor events go to the mentor calendar and channel; no announcement unless asked', () => {
  const e = setup();
  e.ok(MGR, 'api_eventCreate', { audience: 'mentors', title: 'Leadership meeting', date: '2026-12-16', start: '19:00', end: '20:00' });
  assert.strictEqual(e.cals['mentor@cal'].length, 1);
  assert.strictEqual(e.discord.posts.length, 0);
  e.ok(MGR, 'api_eventCreate', { audience: 'mentors', title: 'Budget review', date: '2026-12-17', start: '19:00', end: '20:00', announce: true });
  assert.strictEqual(e.discord.posts.length, 1);
  assert.deepStrictEqual(e.discord.posts[0].allowed_mentions, { parse: [] });
});

test('bad input comes back as field errors and nothing is created', () => {
  const e = setup();
  const r = e.ok(MGR, 'api_eventCreate', { audience: 'team', title: '', date: '2026-12-01', start: '18:00', end: '17:00' });
  assert.deepStrictEqual(Object.keys(r.errors).sort(), ['date', 'end', 'title']);
  assert.strictEqual(e.cals['team@cal'].length, 0);
});
