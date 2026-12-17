// Runs the real server code for the season modules against in-memory sheets.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MGR = 'dana@team2714.com', MENTOR = 'raj@team2714.com', LAPSED = 'lou@team2714.com', KID = 'maya@team2714.com', MOM = 'elena@example.com';

function team(now) {
  const e = fake(now || '2027-01-12T12:00:00-06:00');
  e.seed('_config', [['season', '2027'], ['discord_guild_id', 'G'], ['discord_posting', 'on'], ['discord_relay_url', ''], ['discord_channel_compliance_alerts', 'C9'], ['dues_amount', '350'], ['travel_attendance_threshold', '70%'], ['lettering_rules', 'attendance 50, hours 2'],
    ['discord_role_ids', JSON.stringify({ Student: 'r1', Mentor: 'r2', Parent: 'r3', Alumni: 'r4', manager: 'r5', Lead: 'r6' })]].map(([key, value]) => ({ key, value })));
  e.seed('Households', [{ household_id: 'H-0001', signin_emails: MOM }]);
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'Rodriguez', status: 'active', team_email: KID, household_id: 'H-0001', grad_year: 2027, discord_user_id: 'd1' },
    { person_id: 'P-0002', type: 'student', first: 'Leo', last: 'Rodriguez', status: 'active', team_email: 'leo@team2714.com', household_id: 'H-0001', grad_year: 2029 },
    { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'Kessler', status: 'active', team_email: MGR, screening_completed: '2026-08-01', screening_expires: '2028-08-01', discord_user_id: 'd2', phone: '512-555-0111' },
    { person_id: 'P-0011', type: 'mentor', first: 'Raj', last: 'Pillai', status: 'active', team_email: MENTOR, screening_completed: '2026-08-01', screening_expires: '2027-02-01', driver_verified_until: '2027-06-30' },
    { person_id: 'P-0012', type: 'mentor', first: 'Lou', last: 'Chen', status: 'active', team_email: LAPSED, screening_expires: '2026-12-01' },
    { person_id: 'P-0020', type: 'parent', first: 'Elena', last: 'Rodriguez', status: 'active', personal_email: MOM, household_id: 'H-0001', screening_completed: '2026-09-01', screening_expires: '2028-09-01' }
  ]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }, { email: MENTOR, person_id: 'P-0011', roles: 'mentor' }, { email: LAPSED, person_id: 'P-0012', roles: 'mentor' }]);
  const ev = (event_id, title, start, end, o) => ({ event_id, title, calendar_role: 'team_meeting', meeting_type: 'hourly', status: 'active', required: true, hours: 3, start: start.slice(0, 16).replace('T', ' '), end: end.slice(0, 16).replace('T', ' '), last_synced_snapshot: JSON.stringify({ start, end }), ...o });
  e.seed('Events', [ev('E-0001', 'Build meeting', '2027-01-08T18:00:00-06:00', '2027-01-08T21:00:00-06:00'), ev('E-0002', 'Library demo', '2027-01-13T18:00:00-06:00', '2027-01-13T21:00:00-06:00'), ev('E-0003', 'Scrimmage', '2027-01-15T09:00:00-06:00', '2027-01-15T17:00:00-06:00')]);
  e.seed('Attendance', [{ event_id: 'E-0001', person_id: 'P-0001', rsvp: 'attending', hours_credited: 3 }, { event_id: 'E-0001', person_id: 'P-0002', rsvp: 'no_response', hours_credited: 0 }]);
  e.seed('Emergency', [{ person_id: 'P-0001', contact1_name: 'Elena', contact1_phone: '512-555-0142', allergies: 'SECRET-ALLERGY' }]);
  e.seed('Insurance', [{ person_id: 'P-0001', carrier: 'X', card_front_link: 'https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/view' }]);
  e.seed('Consent', [{ person_id: 'P-0001', season: '2027', medical_authorization: true, travel_consent: true, expires_on: '2027-12-01' }]);
  [MGR, MENTOR, LAPSED, KID, MOM].forEach(e.signIn);
  return e;
}
const byId = (rows, k, v) => rows.find((r) => r[k] === v);

test('who may open each season page', () => {
  const e = team();
  const can = { api_records: [MGR, MENTOR, LAPSED], api_compliance: [MGR], api_trips: [MGR, MENTOR, LAPSED], api_inventory: [MGR, MENTOR, LAPSED, KID], api_pit: [MGR, MENTOR, LAPSED, KID], api_partners: [MGR, MENTOR, LAPSED], api_reports: [MGR], api_deposits: [MGR], api_season: [MGR] };
  for (const name of Object.keys(can)) for (const who of [MGR, MENTOR, LAPSED, KID, MOM]) {
    const r = e.call(who, name);
    assert.strictEqual(r.ok, can[name].includes(who), name + ' as ' + who + ': ' + r.error);
    if (!r.ok) assert.strictEqual(r.error, 'FORBIDDEN');
  }
  assert.strictEqual(e.ok(MENTOR, 'api_records').adults, undefined, 'mentors do not see screening dates');
  assert.match(e.call(LAPSED, 'api_duesSave', 'P-0001', {}).error, /view-only/);
  ['api_itemAdjust', 'api_outreachSave', 'api_slotAdd', 'api_batteryLog', 'api_pitAdd'].forEach((n) => assert.match(e.call(LAPSED, n, 'x', 1).error, /view-only/, n));
  ['api_firstConsent', 'api_screeningSave', 'api_driverSave', 'api_tripPeople', 'api_tripBuild', 'api_chaperoneConfirm', 'api_personStatus', 'api_retentionDelete', 'api_rolloverStep', 'api_export', 'api_depositDecide', 'api_findingClose', 'api_sponsorSave']
    .forEach((n) => [MENTOR, KID, MOM].forEach((who) => assert.strictEqual(e.call(who, n, 'x', 'y', 'z').error, 'FORBIDDEN', n + ' ' + who)));
});

test('dues: mentors record payments, managers set scholarships', () => {
  const e = team();
  e.ok(MENTOR, 'api_duesSave', 'P-0001', { amount_due: '1', amount_paid: '100', method: 'zelle', paid_date: '2027-01-10', scholarship: 'approved' });
  let d = e.rows('Dues')[0];
  assert.deepStrictEqual([d.amount_due, d.amount_paid, d.balance, d.scholarship], [350, 100, 250, '']);
  assert.ok(e.ok(MENTOR, 'api_duesSave', 'P-0001', { amount_paid: 'abc' }).errors.amount_paid);
  e.ok(MGR, 'api_duesSave', 'P-0001', { amount_due: '350', amount_paid: '100', method: 'zelle', paid_date: '2027-01-10', scholarship: 'approved' });
  d = e.rows('Dues');
  assert.strictEqual(d.length, 1);
  assert.strictEqual(d[0].balance, 0);
  e.ok(MGR, 'api_firstConsent', ['P-0001', 'P-0002'], true);
  e.ok(MGR, 'api_firstConsent', ['P-0002'], false);
  assert.deepStrictEqual(e.ok(MGR, 'api_records').students.map((s) => [s.name, s.first_consent]), [['Leo Rodriguez', false], ['Maya Rodriguez', true]]);
  const fc = (id) => e.ok(MGR, 'api_profile', id).checklist.find((i) => i.key === 'first_consent').ok;
  assert.deepStrictEqual([fc('P-0001'), fc('P-0002')], [true, false], 'the profile checklist shows the same thing');
  e.ok(MGR, 'api_screeningSave', 'P-0012', { completed: '2027-01-11', expires: '2030-01-11' });
  assert.strictEqual(e.rows('ScreeningHistory').length, 1);
  assert.ok(e.call(LAPSED, 'api_itemSave', '', { name: 'x' }).ok, 'screened again, so access is back');
});

test('chaperones: pending until a manager confirms, then cards open only during the event', () => {
  const e = team();
  e.ok(MENTOR, 'api_slotAdd', 'E-0003', 'chaperone', '', 1);
  e.ok(MENTOR, 'api_slotAdd', 'E-0003', 'volunteer', 'Trailer', 2);
  const slot = e.rows('Signups')[0].slot_id, vol = e.rows('Signups')[1].slot_id;
  assert.match(e.call(KID, 'api_slotTake', slot, true).error, /adults/);
  assert.match(e.call(LAPSED, 'api_slotTake', slot, true).error, /screening/);
  e.ok(KID, 'api_slotTake', vol, true);
  e.ok(MOM, 'api_slotTake', slot, true);
  assert.match(e.call(MGR, 'api_slotTake', slot, true).error, /already took/);
  const cards = () => e.call(MOM, 'api_emergencyCard', 'P-0001', 'view').ok;
  e.time('2027-01-15T12:00:00-06:00');
  assert.ok(!cards(), 'pending is not enough');
  e.time('2027-01-12T12:00:00-06:00');
  assert.strictEqual(e.ok(MGR, 'api_home').todos.find((t) => t.key === 'chaperones').count, 1);
  e.ok(MGR, 'api_chaperoneConfirm', slot);
  assert.ok(!cards(), 'not before the event');
  e.time('2027-01-15T12:00:00-06:00');
  assert.ok(cards());
  e.time('2027-01-16T12:00:00-06:00');
  assert.ok(!cards(), 'not after');
  e.time('2027-01-15T08:00:00-06:00');
  e.ok(MOM, 'api_slotTake', slot, false);
  e.time('2027-01-15T12:00:00-06:00');
  assert.ok(!cards(), 'withdrawing takes the window away');
  const seen = e.ok(MOM, 'api_calendar').events.find((x) => x.event_id === 'E-0003').slots;
  assert.ok(!JSON.stringify(seen).includes('P-0001') || seen.every((s) => s.type === 'ride'));
});

test('rides: only confirmed drivers, one seat each, families choose for their own students', () => {
  const e = team();
  assert.match(e.call(MGR, 'api_rideOffer', 'E-0003', 2, '').error, /license/);
  e.ok(MENTOR, 'api_rideOffer', 'E-0003', 1, 'Shop, 7 am');
  const id = e.rows('Signups')[0].slot_id;
  e.ok(MOM, 'api_rideSeat', id, 'P-0001', true);
  assert.match(e.call(MOM, 'api_rideSeat', id, 'P-0002', true).error, /full/);
  assert.strictEqual(e.call('raj@team2714.com', 'api_rideSeat', id, 'P-0001', false).error, 'FORBIDDEN');
  const view = (who) => e.ok(who, 'api_calendar').events.find((x) => x.event_id === 'E-0003').slots[0];
  assert.deepStrictEqual(view(KID).riders, [], 'students do not see who else rides');
  assert.deepStrictEqual(view(MENTOR).riders, ['Maya Rodriguez']);
  e.time('2027-01-14T08:05:00-06:00');
  e.job('morningReminders');
  const to = e.mail.filter((m) => /tomorrow/.test(m.subject)).map((m) => m.to).sort();
  assert.deepStrictEqual(to, [MOM, MENTOR].sort());
  const n = e.mail.length;
  e.job('morningReminders');
  assert.strictEqual(e.mail.length, n, 'nobody is reminded twice');
});

test('Monday emails: families only when switched on, managers and lapsing mentors always', () => {
  const e = team('2027-01-11T08:10:00-06:00');
  e.job('morningReminders');
  assert.ok(!e.mail.some((m) => m.to === MOM));
  assert.ok(e.mail.some((m) => m.to === MGR && /Readiness: 0 of 2/.test(m.subject)));
  assert.ok(e.mail.some((m) => m.to === MENTOR && /screening ends 2027-02-01/.test(m.subject)));
  assert.ok(e.mail.some((m) => m.to === MGR && /Screenings to renew \(2\)/.test(m.subject)));
  const f = team('2027-01-11T08:10:00-06:00');
  f.g.db_withLock(() => f.g.db_updateWhere('_config', { key: 'season' }, {}, 't'));
  f.seed('_config', [{ key: 'readiness_emails', value: 'on' }]);
  f.job('morningReminders');
  const mom = f.mail.find((m) => m.to === MOM);
  assert.match(mom.body, /Maya Rodriguez:[\s\S]*FIRST consent[\s\S]*Leo Rodriguez:/);
  assert.ok(!f.mail.some((m) => /SECRET/.test(m.body + m.htmlBody)));
  assert.ok(f.mail.every((m) => m.htmlBody && m.body && m.name), 'every email has the HTML layout, a text copy and a sender name');
  assert.match(mom.htmlBody, /Finish your checklist/);
  assert.strictEqual(mom.name, 'BBQ Robotics (FRC 2714)');
  assert.deepStrictEqual(f.rows('Jobs').map((j) => j.status), ['ok', 'ok', 'ok']);
});

test('sweep: posts once, closes itself, never posts medical details, survives Discord being down', () => {
  const e = team();
  const V = '1024';
  const guild = () => { e.discord.get = {
    '/guilds/G': { id: 'G', owner_id: 'd2' },
    '/guilds/G/members': [{ user: { id: 'd1', username: 'maya' }, roles: ['r1'] }, { user: { id: 'd2', username: 'dana' }, roles: ['r5'] }, { user: { id: 'd9', username: 'stranger' }, roles: ['r1'] }, { user: { id: 'b', username: 'bot', bot: true }, roles: [] }],
    '/guilds/G/roles': [{ id: 'G', permissions: '0' }, { id: 'r1', permissions: V }, { id: 'r5', permissions: '8' }], '/guilds/G/channels': [{ id: 'c1', name: 'general', type: 0, permission_overwrites: [] }]
  }; };
  guild();
  e.job('complianceSweep');
  const kinds = e.rows('Findings').map((f) => f.kind).sort();
  assert.deepStrictEqual(kinds, ['admin_safety', 'channel_coverage', 'consent_missing', 'screening_expired', 'unknown_account']);
  const posts = e.discord.posts.length, mails = e.mail.length;
  assert.strictEqual(posts, 5);
  assert.ok(e.discord.posts.every((p) => !/SECRET/.test(p.content) && p.allowed_mentions.parse.length === 0));
  e.job('complianceSweep');
  assert.strictEqual(e.discord.posts.length, posts);
  assert.strictEqual(e.mail.length, mails);
  // Discord down: roster checks still run, Discord findings stay open, and the failure is reported.
  e.discord.get = {};
  e.job('complianceSweep');
  assert.ok(e.rows('Findings').every((f) => f.status === 'open'));
  assert.strictEqual(e.rows('Jobs').pop().status, 'failed');
  guild();
  e.discord.get['/guilds/G/members'].splice(2, 1);
  e.job('complianceSweep');
  assert.strictEqual(byId(e.rows('Findings'), 'kind', 'unknown_account').status, 'auto_closed');
  assert.match(e.discord.edits.pop().content, /all closed/);
  const id = byId(e.rows('Findings'), 'kind', 'channel_coverage').finding_id;
  assert.match(e.call(MGR, 'api_findingClose', id, 'acknowledged', '  ').error, /reason/);
  e.ok(MGR, 'api_findingClose', id, 'acknowledged', 'Known and accepted');
  e.job('complianceSweep');
  assert.strictEqual(byId(e.rows('Findings'), 'finding_id', id).status, 'acknowledged');
  assert.strictEqual(byId(e.rows('People'), 'person_id', 'P-0012').status, 'active', 'the sweep changes nobody');
});

test('trips: packet goes only to screened chaperones, follows the roster, and is gone 48 hours after', () => {
  const e = team();
  const id = e.ok(MGR, 'api_tripSave', '', { name: 'Fort Worth', start_date: '2027-01-20', end_date: '2027-01-21' }).trip_id;
  assert.match(e.call(MGR, 'api_tripPeople', id, [{ person_id: 'P-0012', role: 'chaperone' }]).error, /screening/);
  e.ok(MGR, 'api_tripPeople', id, [{ person_id: 'P-0001', role: 'student' }, { person_id: 'P-0020', role: 'chaperone' }, { person_id: 'P-0010', role: 'chaperone' }]);
  e.job('tripPacket');
  assert.strictEqual(e.drive.shares.length, 0, 'too early');
  e.time('2027-01-17T01:00:00-06:00');
  e.mail.length = 0;
  e.job('tripPacket');
  assert.deepStrictEqual(e.drive.shares.map((s) => [s.email, s.role]).sort(), [[MGR, 'reader'], [MOM, 'reader']]);
  assert.match(e.drive.last.data, /SECRET-ALLERGY/);
  assert.ok(e.mail.length === 2 && e.mail.every((m) => !/SECRET|Maya/.test(m.body)), 'the email has a link and no names or medical details');
  assert.ok(e.rows('AccessLog').some((l) => l.person_id === 'P-0001' && /trip packet/.test(l.action)));
  assert.ok(!JSON.stringify(e.rows('Trips')).includes('SECRET'));
  e.job('tripPacket');
  assert.strictEqual(e.drive.shares.length, 2, 'not rebuilt without a change');
  const t = e.ok(MGR, 'api_trip', id);
  assert.deepStrictEqual(t.students.find((s) => s.person_id === 'P-0002').flags.includes('No travel consent'), true);
  assert.strictEqual(e.ok(MENTOR, 'api_trip', id).trip.packet_link, '', 'mentors do not get the link');
  e.ok(MGR, 'api_tripPeople', id, [{ person_id: 'P-0020', role: '' }]);
  assert.strictEqual(e.drive.trashed.length, 1, 'removed chaperone loses it at once');
  e.job('tripPacket');
  assert.deepStrictEqual(e.drive.shares.slice(2).map((s) => s.email), [MGR]);
  e.time('2027-01-20T12:00:00-06:00');
  assert.ok(!e.call(MOM, 'api_emergencyCard', 'P-0001', 'view').ok);
  e.time('2027-01-23T23:00:00-06:00');
  e.job('tripPacket');
  assert.strictEqual(e.drive.trashed.length, 1);
  e.time('2027-01-24T01:00:00-06:00');
  e.job('tripPacket');
  assert.strictEqual(e.drive.trashed.length, 2);
  assert.strictEqual(e.rows('Trips')[0].packet_file_id, '');
});

test('leaving: dates, Drive step, suspension and 90-day deletion all wait for a click', () => {
  const e = team();
  e.ok(MGR, 'api_personStatus', 'P-0001', 'inactive');
  assert.strictEqual(e.call(KID, 'api_home').error, 'NOT_ON_ROSTER');
  e.job('offboarding');
  assert.strictEqual(e.rows('Provisioning').length, 0);
  e.time('2027-02-12T12:00:00-06:00');
  e.job('offboarding'); e.job('offboarding');
  let rows = e.rows('Provisioning');
  assert.deepStrictEqual(rows.map((r) => [r.action, r.status]), [['transfer_drive', 'pending']]);
  e.ok(MGR, 'api_provDecide', [rows[0].prov_id], 'approve'); e.ok(MGR, 'api_provRun');
  e.job('offboarding');
  rows = e.rows('Provisioning');
  assert.deepStrictEqual(rows.map((r) => r.action), ['transfer_drive', 'suspend_user']);
  assert.deepStrictEqual(e.suspended, []);
  e.ok(MGR, 'api_provDecide', [rows[1].prov_id], 'approve'); e.ok(MGR, 'api_provRun');
  assert.deepStrictEqual(e.suspended, [KID]);
  assert.match(e.call(MGR, 'api_retentionDelete', ['P-0001']).error, /past the limit/);
  e.time('2027-04-13T12:00:00-05:00');
  e.job('offboarding');
  assert.strictEqual(e.rows('Emergency').length, 1, 'the job never deletes');
  assert.deepStrictEqual(e.ok(MGR, 'api_retentionDelete', ['P-0001', 'P-0002']), { people: 1, files: 1 });
  ['Emergency', 'Insurance', 'Consent'].forEach((t) => assert.strictEqual(e.rows(t).length, 0, t));
  assert.deepStrictEqual(e.drive.trashed, ['A'.repeat(30)]);
  assert.ok(!JSON.stringify(e.rows('Audit')).includes('SECRET'));
});

test('rollover: in order, keeps open work, moves each row once', () => {
  const e = team();
  assert.match(e.call(MGR, 'api_rolloverStep', 'backup').error, /June 1/);
  e.seed('Purchases', [{ item: 'done', status: 'closed' }, { item: 'open', status: 'ordered' }]);
  e.seed('FabJobs', [{ name: 'a', status: 'done' }, { name: 'b', status: 'review' }]);
  e.seed('StatusHistory', [{ job_id: 'J-0001' }, { job_id: 'J-0002' }]);
  e.time('2027-06-02T12:00:00-05:00');
  assert.match(e.call(MGR, 'api_rolloverStep', 'archive').error, /before this one/);
  e.ok(MGR, 'api_rolloverStep', 'backup');
  let r, n = 0;
  do { r = e.ok(MGR, 'api_rolloverStep', 'archive'); } while (!r.done && ++n < 20);
  const file = e.books[Object.keys(e.books).find((k) => /^made/.test(k))];
  assert.strictEqual(file.getSheetByName('Attendance').rows.length, 3);
  assert.strictEqual(e.rows('Attendance').length, 0);
  assert.deepStrictEqual(e.rows('Purchases').map((p) => p.item), ['open']);
  assert.deepStrictEqual(e.rows('FabJobs').map((p) => p.name), ['b']);
  assert.deepStrictEqual(e.rows('StatusHistory').map((p) => p.job_id), ['J-0002']);
  e.ok(MGR, 'api_rolloverStep', 'graduates');
  assert.deepStrictEqual(e.rows('People').filter((p) => p.status === 'alumni').map((p) => p.person_id), ['P-0001']);
  e.ok(MGR, 'api_rolloverStep', 'season');
  const s = e.ok(MGR, 'api_season');
  assert.deepStrictEqual([s.season, s.open, Object.keys(s.done).length], ['2028', false, 0]);
  e.seed('Purchases', [{ item: 'new', status: 'submitted' }]);
  assert.strictEqual(e.rows('Purchases').find((p) => p.item === 'new').req_id, 'R-0003', 'archived IDs are not reused');
});

test('reports, exports and deposits', () => {
  const e = team();
  e.ok(MENTOR, 'api_outreachSave', { date: '2027-01-05', description: 'Demo', hours: '2.5', person_ids: ['P-0001'] });
  const rows = e.ok(MGR, 'api_reports').rows;
  assert.deepStrictEqual([rows[1].name, rows[1].pct, rows[1].hours, rows[1].outreach, rows[1].gaps], ['Maya Rodriguez', 100, 3, 2.5, []]);
  assert.strictEqual(rows[0].gaps.length, 2);
  for (const k of ['season', 'attendance', 'contacts', 'purchases_pdf']) e.ok(MGR, 'api_export', k);
  assert.ok(e.mail.slice(-4).every((m) => m.to === MGR && m.attachments.length === 1));
  e.ok(MGR, 'api_duesSave', 'P-0001', { amount_due: '350', amount_paid: '0' });
  const csv = 'Account,Checking\nDate,Description,Amount\n01/09/2027,ZELLE FROM ELENA RODRIGUEZ,"$350.00"\n01/10/2027,REV Robotics,-90.00\n';
  assert.deepStrictEqual(e.ok(MGR, 'api_depositsImport', csv), { added: 1, known: 0, skipped: 1 });
  assert.deepStrictEqual(e.ok(MGR, 'api_depositsImport', csv), { added: 0, known: 1, skipped: 1 });
  const d = e.ok(MGR, 'api_deposits').open[0];
  assert.strictEqual(d.suggestions[0].why, 'name matches, amount matches');
  e.ok(MGR, 'api_depositDecide', d.deposit_id, 'match', d.suggestions[0].dues_id);
  assert.deepStrictEqual([e.rows('Dues')[0].balance, e.rows('Dues')[0].paid_date.slice(0, 10)], [0, '2027-01-09']);
  assert.match(e.call(MGR, 'api_depositDecide', d.deposit_id, 'match', d.suggestions[0].dues_id).error, /already/);
  e.ok(MGR, 'api_depositDecide', d.deposit_id, 'undo');
  assert.strictEqual(e.rows('Dues')[0].balance, 350);
});

test('inventory, pit and sponsors', () => {
  const e = team();
  e.seed('Purchases', [{ item: 'Motor', part_number: 'M-1', qty: 4, unit_price: 90, status: 'ordered' }]);
  e.ok(MENTOR, 'api_itemSave', '', { name: 'Motor', part_number: 'm-1', qty: '1', reorder_point: '3' });
  assert.ok(e.ok(KID, 'api_inventory').items[0].low);
  e.ok(KID, 'api_purchaseAction', 'R-0001', 'receive', { stock: true, bin: 'C-02' });
  const i = e.ok(KID, 'api_inventory').items;
  assert.deepStrictEqual([i.length, i[0].qty, i[0].bin, i[0].low], [1, 5, 'C-02', false]);
  assert.strictEqual(e.ok(KID, 'api_itemAdjust', i[0].item_id, -9).qty, 0);
  assert.strictEqual(e.call(KID, 'api_itemSave', '', { name: 'x' }).error, 'FORBIDDEN');
  e.ok(MENTOR, 'api_batterySave', '', { label: '2027-A' });
  const b = e.ok(KID, 'api_pit').batteries[0].battery_id;
  assert.ok(e.ok(KID, 'api_batteryLog', b, { action: 'ready', voltage: '127' }).errors.voltage);
  e.ok(KID, 'api_batteryLog', b, { action: 'ready', voltage: '12.7' });
  e.ok(KID, 'api_pitAdd', { issue: 'Belt slipping' });
  const p = e.ok(KID, 'api_pit');
  assert.strictEqual(p.batteries[0].last.voltage, 12.7);
  e.ok(KID, 'api_pitFix', p.issues[0].pit_id, 'New belt');
  assert.strictEqual(e.ok(KID, 'api_pit').issues[0].fixed_by, 'Maya Rodriguez');
  e.ok(MGR, 'api_sponsorSave', '', { org: 'Example Co', amount: '$1,500', thank_you_sent: '2027-01-02' });
  assert.strictEqual(e.ok(MENTOR, 'api_partners').sponsors[0].amount, 1500);
});

test('dues by PayPal: the profile offers a link for what is owed once the email is set', () => {
  const e = team();
  e.seed('Dues', [{ person_id: 'P-0001', season: '2027', amount_due: 350, amount_paid: 100, balance: 250 }]);
  assert.deepStrictEqual(e.ok(MOM, 'api_profile', 'P-0001').payWays, [], 'no settings, nothing to offer');
  e.seed('_config', [{ key: 'paypal_email', value: 'dues@example.org' }]);
  const w = e.ok(MOM, 'api_profile', 'P-0001').payWays;
  assert.deepStrictEqual(w.map((x) => x.method), ['paypal']);
  const u = new URL(w[0].link);
  assert.deepStrictEqual([u.searchParams.get('amount'), u.searchParams.get('item_name')], ['250.00', 'Team 2714 dues 2027: Maya Rodriguez']);
  assert.strictEqual(e.ok(MOM, 'api_profile', 'P-0002').payWays, undefined, 'no dues row, no amount to pay');
  assert.strictEqual(e.ok(MOM, 'api_registrationGet').payWays[0].link.indexOf('amount='), -1, 'registration: no amount, families type it');
});
