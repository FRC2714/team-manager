// Phone check-in: one tap per meeting, the location check saves only a word, and the QR poster scans.
const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const fake = require('./fakeAppsScript');

const SHOP = { lat: 41.0, lng: -88.0 };

test('positions, distance and place', () => {
  assert.deepStrictEqual(D.parseLatLng(' 41.5, -88.25 '), { lat: 41.5, lng: -88.25 });
  assert.strictEqual(D.parseLatLng(''), null);
  assert.strictEqual(D.parseLatLng('100, 5'), null);
  assert.strictEqual(D.parseLatLng('the shop'), null);
  const d = D.distanceMeters(SHOP, { lat: 41.001, lng: -88.0 });
  assert.ok(d > 110 && d < 112, 'one thousandth of a degree of latitude is about 111 m, got ' + d);
  assert.strictEqual(D.checkinPlace(null, 150, { lat: 0, lng: 0 }), '', 'no shop set: not checked');
  assert.strictEqual(D.checkinPlace(SHOP, 150, null), 'unknown');
  assert.strictEqual(D.checkinPlace(SHOP, 150, { lat: 41.001, lng: -88.0, accuracy: 10 }), 'shop');
  assert.strictEqual(D.checkinPlace(SHOP, 150, { lat: 41.003, lng: -88.0, accuracy: 10 }), 'away', 'about 333 m');
  assert.strictEqual(D.checkinPlace(SHOP, 150, { lat: 41.0025, lng: -88.0, accuracy: 200 }), 'shop', 'poor indoor fix: up to 150 m of slack');
  assert.strictEqual(D.checkinPlace(SHOP, 150, { lat: 41.004, lng: -88.0, accuracy: 900 }), 'away', 'slack is capped');
});

test('which meetings are at the shop', () => {
  assert.strictEqual(D.eventAtShop({ location: '' }, 'shop'), true);
  assert.strictEqual(D.eventAtShop({ location: 'The Shop, room 4' }, 'shop'), true);
  assert.strictEqual(D.eventAtShop({ location: '123 Main St' }, 'shop, main st'), true);
  assert.strictEqual(D.eventAtShop({ location: 'Fort Worth Convention Center' }, 'shop'), false);
});

test('phone check-in is one tap; a second changes nothing', () => {
  const now = new Date('2027-01-12T18:00:00Z');
  assert.deepStrictEqual(D.phoneCheckin(null, now, 'shop').patch, { checked_in_at: now, checked_out_at: '', checkin_via: 'phone', checkin_place: 'shop' });
  assert.deepStrictEqual(D.phoneCheckin({ checked_in_at: 'x' }, now, 'away'), { already: true });
});

test('QR code: right size, finder patterns, deterministic', () => {
  const g = D.qrMatrix('https://app.team2714.com/#checkin');
  assert.strictEqual(g.length, 29, 'version 3');
  const finder = (x, y) => [0, 6].every((k) => g[y][x + k] && g[y + k][x]) && g[y + 3][x + 3] && !g[y + 1][x + 1];
  assert.ok(finder(0, 0) && finder(22, 0) && finder(0, 22));
  assert.ok(g[29 - 8][8], 'dark module');
  assert.strictEqual(D.qrMatrix('x'.repeat(115)).length, 45, 'version 7 for a long /exec link');
  assert.throws(() => D.qrMatrix('x'.repeat(200)), /too long/);
  assert.match(D.qrSvg('abc', 100), /^<svg[^>]+width="100"/);
});

test('server: check in from a phone, at the shop or away, and the report flag', () => {
  const e = fake('2027-01-12T18:00:00-06:00');
  const KID = 'kid@team2714.com', AWAY = 'far@team2714.com', MGR = 'boss@team2714.com', MOM = 'mom@example.com';
  e.seed('_config', [{ key: 'season', value: '2027' }, { key: 'shop_location', value: '41, -88' }]);
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Kid', last: 'A', team_email: KID, status: 'active' },
    { person_id: 'P-0002', type: 'student', first: 'Far', last: 'B', team_email: AWAY, status: 'active' }]);
  e.seed('Roles', [{ email: KID, person_id: 'P-0001', roles: 'student' }, { email: AWAY, person_id: 'P-0002', roles: 'student' },
    { email: MGR, person_id: '', roles: 'manager, admin' }, { email: MOM, person_id: '', roles: 'parent' }]);
  e.seed('Events', [
    { event_id: 'E-0001', calendar_role: 'team_meeting', title: 'Build', last_synced_snapshot: JSON.stringify({ start: '2027-01-12T17:00:00-06:00', end: '2027-01-12T20:00:00-06:00' }), meeting_type: 'hourly', status: 'active', location: '' },
    { event_id: 'E-0002', calendar_role: 'team_meeting', title: 'Outreach', last_synced_snapshot: JSON.stringify({ start: '2027-01-12T17:30:00-06:00', end: '2027-01-12T19:00:00-06:00' }), meeting_type: 'hourly', status: 'active', location: 'Library' },
    { event_id: 'E-0003', calendar_role: 'team_meeting', title: 'Tomorrow', last_synced_snapshot: JSON.stringify({ start: '2027-01-13T17:00:00-06:00', end: '2027-01-13T20:00:00-06:00' }), meeting_type: 'hourly', status: 'active', location: '' }]);
  [KID, AWAY, MGR, MOM].forEach((x) => e.signIn(x));

  const st = e.ok(KID, 'api_checkinStatus');
  assert.deepStrictEqual(st.events.map((x) => [x.event_id, x.askLocation]), [['E-0001', true], ['E-0002', false]]);
  assert.strictEqual(st.linked, true);

  const r = e.ok(KID, 'api_checkin', 'E-0001', { lat: 41.0005, lng: -88, accuracy: 20 });
  assert.deepStrictEqual([r.already, r.place], [false, 'shop']);
  assert.strictEqual(e.ok(KID, 'api_checkin', 'E-0001', null).already, true, 'second tap');
  assert.strictEqual(e.ok(AWAY, 'api_checkin', 'E-0001', { lat: 42, lng: -88, accuracy: 20 }).place, 'away');
  assert.strictEqual(e.ok(AWAY, 'api_checkin', 'E-0002', null).place, '', 'not a shop meeting: no location check');
  assert.match(e.call(KID, 'api_checkin', 'E-0003', null).error, /closed/);
  assert.ok(e.call(MOM, 'api_checkin', 'E-0001', null).error, 'parents cannot check in');

  const rows = e.rows('Attendance');
  const kid = rows.find((a) => a.person_id === 'P-0001');
  assert.deepStrictEqual([kid.checkin_via, kid.checkin_place, !!kid.checked_in_at, kid.checked_out_at], ['phone', 'shop', true, '']);
  assert.ok(!JSON.stringify(rows).includes('41.0005'), 'the position is never saved');
  assert.strictEqual(e.ok(KID, 'api_checkinStatus').events[0].checkedIn !== '', true);

  const poster = e.ok(MGR, 'api_checkinPoster');
  assert.match(poster.url, /#checkin$/);
  assert.match(poster.svg, /^<svg/);
  assert.ok(e.call(KID, 'api_checkinPoster').error, 'students do not print posters');

  const rep = D.attendanceReport('Build', 3, [
    { name: 'Kid A', rsvp: 'attending', checkedIn: true, place: 'shop', linked: true },
    { name: 'Far B', rsvp: 'attending', checkedIn: true, place: 'away', linked: true },
    { name: 'No Loc', rsvp: 'attending', checkedIn: true, place: 'unknown', linked: true }]);
  const t = rep.tables.join('\n');
  assert.match(t, /Far B.*checked in, away from the shop/);
  assert.match(t, /No Loc.*checked in, no location/);
  assert.doesNotMatch(t, /Kid A.*away/);
});
