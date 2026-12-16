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
  assert.match(e.call(MGR, 'api_eventCreate', { audience: 'info', who: ['parents'], title: 'Closed', date: '2026-12-21', allDay: true }).error, /No calendar is picked/);
});

test('a team event lands on the team calendar, shows up right away, and is announced', () => {
  const e = setup();
  const r = e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Build day', date: '2026-12-19', start: '09:00', end: '17:00', location: 'Shop', meals: true, announce: true, mention: true });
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
  const r = e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: '', date: '2026-12-01', start: '18:00', end: '17:00' });
  assert.deepStrictEqual(Object.keys(r.errors).sort(), ['date', 'end', 'title']);
  assert.strictEqual(e.cals['team@cal'].length, 0);
});

// Cancelling: the fake calendar marks the event cancelled, as Google does for a deleted event.
function withRemove(e) {
  e.removed = [];
  e.g.Calendar.Events.remove = (calId, id) => { e.removed.push(id); const it = e.cals[calId].find((x) => x.id === id); if (!it) throw new Error('Not Found 404'); it.status = 'cancelled'; };
  return e;
}

test('a manager cancels an event: gone from Google, cancelled in the app, notice posted', () => {
  const e = withRemove(setup());
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Build day', date: '2026-12-19', start: '09:00', end: '17:00', location: 'Shop' });
  const ev = e.rows('Events').find((x) => x.title === 'Build day');
  assert.strictEqual(e.call(MENTOR, 'api_eventCancel', ev.event_id, {}).error, 'FORBIDDEN');
  const r = e.ok(MGR, 'api_eventCancel', ev.event_id, { reason: 'Shop is closed for the storm.', announce: true, mention: true });
  assert.ok(r.posted && !r.warning);
  assert.deepStrictEqual(e.removed, ['g1']);
  assert.strictEqual(e.rows('Events').find((x) => x.event_id === ev.event_id).status, 'cancelled');
  const post = e.discord.posts[0];
  assert.match(post.content, /^@everyone \*\*Cancelled:\*\* Build day/);
  assert.match(post.embeds[0].description, /~~\*\*When:\*\* Sat Dec 19[\s\S]*Shop is closed for the storm\./);
  assert.deepStrictEqual(post.allowed_mentions, { parse: ['everyone'] });
  assert.ok(e.rows('Audit').some((a) => a.field === 'cancelled' && /storm/.test(a.new)));
  assert.match(e.call(MGR, 'api_eventCancel', ev.event_id, {}).error, /already cancelled/);
});

test('cancelling without a notice posts nothing; an open check-in post is struck through', () => {
  const e = withRemove(setup());
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Meeting', date: '2026-12-15', start: '18:00', end: '21:00' });
  const ev = e.rows('Events').find((x) => x.title === 'Meeting');
  e.seed('CheckinPosts', [{ event_id: ev.event_id, channel_id: 'C-ANN', message_id: 'm1', status: 'open' }]);
  const r = e.ok(MGR, 'api_eventCancel', ev.event_id, {});
  assert.ok(!r.posted);
  assert.strictEqual(e.discord.posts.length, 0);
  assert.match(e.discord.edits[0].content, /Cancelled:/);
  assert.strictEqual(e.rows('CheckinPosts')[0].status, 'cancelled');
});

test('events whose attendance is closed, or that are over, cannot be cancelled', () => {
  const e = withRemove(setup());
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Done', date: '2026-12-15', start: '08:00', end: '09:00' });
  const ev = e.rows('Events').find((x) => x.title === 'Done');
  e.seed('CheckinPosts', [{ event_id: ev.event_id, channel_id: 'C-ANN', message_id: 'm1', status: 'closed' }]);
  assert.match(e.call(MGR, 'api_eventCancel', ev.event_id, {}).error, /already closed/);
  assert.deepStrictEqual(e.removed, []);
});

test("who it's for: no group guests (the calendars are shared instead), kept on the event, and stored on the row", () => {
  const e = withRemove(setup());
  e.seed('_config', [['subteams', 'Business, Programming'], ['group_students', 'students@t.com'], ['group_parents', 'parents@t.com'], ['group_mentors', 'mentors@t.com'], ['group_subteams', '{"Business":"business@t.com"}']].map(([key, value]) => ({ key, value })));
  let opts;
  const ins = e.g.Calendar.Events.insert;
  e.g.Calendar.Events.insert = (ev, calId, o) => { opts = o; return ins(ev, calId); };
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['parents', 'sub:Business'], title: 'Sponsor night', date: '2026-12-18', start: '18:00', end: '20:00' });
  const g = e.cals['team@cal'][0];
  assert.strictEqual(g.attendees, undefined, 'no guests, so Google\'s guest cap never applies');
  assert.strictEqual(opts.sendUpdates, 'none');
  assert.strictEqual(g.extendedProperties.private.team_manager_for, 'parents,sub:Business');
  assert.strictEqual(e.rows('Events')[0].audience, 'parents,sub:Business');
  assert.match(e.ok(MGR, 'api_eventCreate', { audience: 'team', who: [], title: 'X', date: '2026-12-18', start: '18:00', end: '20:00' }).errors.who, /at least one/);
  assert.match(e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['sub:Robots'], title: 'X', date: '2026-12-18', start: '18:00', end: '20:00' }).errors.who, /Unknown subteam/);
});

test('repeating event goes to Google with a weekly rule and the announcement says how it repeats', () => {
  const e = setup();
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Build meeting', date: '2026-12-15', start: '18:00', end: '21:00', repeat: 'weekly', repeatDays: ['TU', 'TH'], repeatUntil: '2027-03-31', announce: true });
  assert.deepStrictEqual(e.cals['team@cal'][0].recurrence, ['RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270401T050000Z']);
  assert.match(e.discord.posts[0].embeds[0].description, /\*\*Repeats:\*\* Every Tuesday and Thursday until Mar 31/);
});

test('cancel this and every later one in a series: ends the series in Google and cancels later rows', () => {
  const e = withRemove(setup());
  const snap = (d) => JSON.stringify({ title: 'Build', start: d + 'T00:00:00.000Z', end: d + 'T03:00:00.000Z' });
  e.cals['team@cal'].push({ id: 's1', status: 'confirmed', summary: 'Build', start: { dateTime: '2026-12-16T00:00:00.000Z' }, end: { dateTime: '2026-12-16T03:00:00.000Z' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270301T060000Z'] });
  e.seed('Events', ['2026-12-16', '2026-12-23', '2026-12-30', '2027-01-06'].map((d) => ({ calendar_role: 'team_meeting', gcal_event_id: 's1_' + d.replace(/-/g, '') + 'T000000Z', title: 'Build', status: 'active', meeting_type: 'hourly', last_synced_snapshot: snap(d) })));
  let patched;
  e.g.Calendar.Events.get = (calId, id) => e.cals[calId].find((x) => x.id === id);
  e.g.Calendar.Events.patch = (res, calId, id) => { patched = { res, id }; };
  e.g.Calendar.Events.remove = () => { throw new Error('Not Found 404'); }; // the occurrence is already gone once the series ends
  const rows = e.rows('Events');
  const r = e.ok(MGR, 'api_eventCancel', rows[1].event_id, { following: true, announce: true });
  assert.ok(r.posted);
  assert.strictEqual(patched.id, 's1');
  assert.deepStrictEqual(patched.res.recurrence, ['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261222T235959Z']);
  assert.deepStrictEqual(e.rows('Events').filter((x) => /^s1_/.test(x.gcal_event_id)).map((x) => x.status), ['active', 'cancelled', 'cancelled', 'cancelled']);
  assert.match(e.discord.posts[0].embeds[0].description, /Every later one in this series is cancelled too \(3 in all\)/);
});

test('the calendar loads later events on request, up to the sync horizon', () => {
  const e = setup();
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['students', 'mentors'], title: 'Week 3 meeting', date: '2027-03-18', start: '18:00', end: '21:00' });
  const has = (d) => d.events.some((x) => x.title === 'Week 3 meeting');
  const def = e.ok(MGR, 'api_calendar');
  assert.strictEqual(def.days, 60);
  assert.ok(!has(def));
  const more = e.ok(MGR, 'api_calendar', 120);
  assert.strictEqual(more.days, 120);
  assert.ok(has(more));
  assert.strictEqual(e.ok(MGR, 'api_calendar', 5000).days, 400);
});

test('student leaders: only students with the student_lead role are on the roster and see the event', () => {
  const e = setup();
  e.seed('People', [
    { person_id: 'P-0020', type: 'student', first: 'Cap', last: 'Tain', status: 'active', team_email: 'cap@team2714.com' },
    { person_id: 'P-0021', type: 'student', first: 'Reg', last: 'Ular', status: 'active', team_email: 'reg@team2714.com' }
  ]);
  e.seed('Roles', [{ email: 'cap@team2714.com', person_id: 'P-0020', roles: 'student, student_lead' }, { email: 'reg@team2714.com', person_id: 'P-0021', roles: 'student' }]);
  ['cap@team2714.com', 'reg@team2714.com'].forEach(e.signIn);
  e.ok(MGR, 'api_eventCreate', { audience: 'team', who: ['leads', 'mentors'], title: 'Leads meeting', date: '2026-12-17', start: '18:00', end: '19:00' });
  assert.deepStrictEqual(e.cals['team@cal'][0].attendees, undefined);
  const capView = e.ok('cap@team2714.com', 'api_calendar').events.find((x) => x.title === 'Leads meeting');
  assert.ok(capView && capView.rsvps.length === 1 && capView.audience === 'Student leaders, Mentors');
  assert.ok(!e.ok('reg@team2714.com', 'api_calendar').events.some((x) => x.title === 'Leads meeting'));
  const ev = e.rows('Events').find((x) => x.title === 'Leads meeting');
  assert.strictEqual(e.g.att_roster_(ev).map((p) => p.person_id).sort().join(','), 'P-0010,P-0011,P-0020');
});

test("Google's reason is shown when Calendar refuses an event", () => {
  const e = setup();
  e.g.Calendar.Events.insert = () => { throw new Error('API call to calendar.events.insert failed with error: Invalid recurrence rule.'); };
  const r = e.call(MGR, 'api_eventCreate', { audience: 'team', who: ['students'], title: 'X', date: '2026-12-18', start: '18:00', end: '20:00' });
  assert.match(r.error, /did not take the event: Invalid recurrence rule\. Fix that/);
});

test('Calendar usage limit: says to wait and try later', () => {
  const e = setup();
  e.g.Calendar.Events.insert = () => { throw new Error('API call to calendar.events.insert failed with error: Calendar usage limits exceeded.'); };
  assert.match(e.call(MGR, 'api_eventCreate', { audience: 'team', who: ['parents'], title: 'Y', date: '2026-12-18', start: '18:00', end: '20:00' }).error, /paused new events from manager@/);
});

test('sharing: each team calendar goes to its groups once, with Google\'s add-this-calendar email; re-running adds nothing', () => {
  const e = setup();
  e.seed('_config', [['group_students', 'students@t.com'], ['group_parents', 'Parents@t.com'], ['group_mentors', 'mentors@t.com']].map(([key, value]) => ({ key, value })));
  const acl = { 'team@cal': [{ role: 'owner', scope: { type: 'user', value: 'manager@t.com' } }, { role: 'reader', scope: { type: 'group', value: 'mentors@t.com' } }], 'mentor@cal': [] };
  const sent = [];
  e.g.Calendar.Acl = {
    list: (id) => ({ items: acl[id] }),
    insert: (rule, id, o) => { sent.push([id, rule.scope.value, rule.role, o.sendNotifications]); acl[id].push(rule); return rule; }
  };
  assert.strictEqual(e.call(MENTOR, 'api_calendarShare').error, 'FORBIDDEN');
  const r = e.ok(MGR, 'api_calendarShare');
  assert.deepStrictEqual(sent, [['team@cal', 'students@t.com', 'reader', true], ['team@cal', 'parents@t.com', 'reader', true], ['mentor@cal', 'mentors@t.com', 'reader', true]]);
  assert.deepStrictEqual(r.map((x) => [x.calendar, x.added.length, x.error]), [['team_meeting', 2, ''], ['mentor', 1, '']]);
  assert.deepStrictEqual(e.ok(MGR, 'api_calendarShare').map((x) => x.added.length), [0, 0]);
  e.g.Calendar.Acl.list = () => { throw new Error('API call to calendar.acl.list failed with error: Forbidden'); };
  assert.strictEqual(e.ok(MGR, 'api_calendarShare')[0].error, 'Forbidden');
});
