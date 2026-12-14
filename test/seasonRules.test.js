const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const VIEW = '1024', ADMIN = '8';
const guild = (roles) => ({ id: 'G', owner_id: 'owner', roles: [{ id: 'G', permissions: VIEW }].concat(roles || []) });

test('channel access follows Discord order: everyone, roles together, then the member', () => {
  const ch = (...ow) => ({ permission_overwrites: ow });
  const hide = { id: 'G', deny: VIEW, allow: '0' }, show = { id: 'a', deny: '0', allow: VIEW }, block = { id: 'b', deny: VIEW, allow: '0' };
  assert.ok(D.discordCanView(guild(), ch(), 'u', []));
  assert.ok(!D.discordCanView(guild(), ch(hide), 'u', []));
  assert.ok(D.discordCanView(guild(), ch(hide, show), 'u', ['a']));
  assert.ok(D.discordCanView(guild(), ch(show, block), 'u', ['a', 'b']), 'an allow on any role beats a deny on another');
  assert.ok(!D.discordCanView(guild(), ch({ id: 'u', deny: VIEW, allow: '0' }, show), 'u', ['a']), 'the member overwrite is last');
  assert.ok(D.discordCanView(guild([{ id: 'x', permissions: ADMIN }]), ch(hide), 'u', ['x']));
  assert.ok(D.discordCanView(guild(), ch(hide), 'owner', []));
  assert.ok(D.discordCanView(guild([{ id: 'big', permissions: '1125899906843648' }]), ch(), 'u', ['big']), 'bits above 53 do not lose the low ones');
});

test('findings: acknowledged stays quiet, resolved comes back, duplicates close', () => {
  const f = { kind: 'consent_missing', subject_key: 'P-1', details: 'x' };
  const row = (id, status, kind) => ({ finding_id: id, kind: kind || f.kind, subject_key: 'P-1', status });
  assert.strictEqual(D.planFindings([row('F-1', 'acknowledged')], [f], true).add.length, 0);
  assert.strictEqual(D.planFindings([row('F-1', 'resolved')], [f], true).add.length, 1);
  assert.deepStrictEqual(D.planFindings([row('F-1', 'open'), row('F-2', 'open')], [f], true).close.map((r) => r.finding_id), ['F-2']);
  assert.strictEqual(D.planFindings([row('F-1', 'open', 'channel_coverage')], [], false).close.length, 0);
  assert.strictEqual(D.planFindings([row('F-1', 'open')], [], false).close.length, 1);
});

test('finding posts cannot mention anyone or break formatting', () => {
  const m = D.findingMessage([{ kind: 'unknown_account', status: 'open', subject_label: '@everyone **x**', details: '<@1>' }], 'u');
  assert.ok(!/[@]|\*\*x/.test(m.content));
  assert.strictEqual(D.groupFindings(Array.from({ length: 31 }, () => ({ kind: 'a' }))).length, 3);
});

test('chaperone windows join when they overlap and skip the past', () => {
  assert.deepStrictEqual(D.nextWindow([{ from: 50, to: 90 }, { from: 10, to: 60 }, { from: 200, to: 210 }, { from: 1, to: 5 }], 8), { from: 10, to: 90 });
  assert.strictEqual(D.nextWindow([{ from: 1, to: 5 }], 8), null);
});

test('a rider has one seat per event', () => {
  assert.match(D.planRider({ riders: '', seats: 2 }, [{ riders: 'P-1, P-2' }], 'P-1', true).error, /another car/);
  assert.strictEqual(D.planRider({ riders: 'P-1, P-2', seats: 2 }, [], 'P-1', false).riders, 'P-2');
});

test('packets: built 3 days before in team time, dropped when no screened chaperone is left', () => {
  const t = { start_date: '2027-03-18', end_date: '2027-03-20' }, ppl = [{ role: 'student', person_id: 'a' }, { role: 'chaperone', person_id: 'b' }];
  const at = (s) => new Date(s);
  assert.strictEqual(D.tripPacketAction(t, ppl, at('2027-03-14T23:59:00-05:00')), '');
  assert.strictEqual(D.tripPacketAction(t, ppl, at('2027-03-15T00:01:00-05:00')), 'build');
  assert.strictEqual(D.tripPacketAction(t, ppl.slice(0, 1), at('2027-03-16T00:01:00-05:00')), '');
  const built = { ...t, packet_file_id: 'f', packet_roster: D.tripRosterKey(ppl) };
  assert.strictEqual(D.tripPacketAction(built, ppl, at('2027-03-18T00:01:00-05:00')), '');
  assert.strictEqual(D.tripPacketAction(built, ppl.slice(0, 1), at('2027-03-18T00:01:00-05:00')), 'expire');
  assert.strictEqual(D.tripPacketAction(built, ppl, at('2027-03-23T00:01:00-05:00')), 'expire');
});

test('packet text is escaped', () => {
  const card = { name: '<b>x', legal_name: '<b>x', warnings: [], contacts: [], medical: { allergies: '<script>' }, insurance: null, consent: null };
  assert.ok(!/<script>|<b>x/.test(D.tripPacketHtml({ name: 'T', start_date: 'a', end_date: 'b' }, [card], [])));
});

test('exports cannot run formulas but keep phone numbers and negatives', () => {
  assert.strictEqual(D.csvText([['=1+1', '@x', '+HYPERLINK("a")', '+1 (512) 555-0100', -5, 'a,b', 'say "hi"', null]]), '\'=1+1,\'@x,"\'+HYPERLINK(""a"")",+1 (512) 555-0100,-5,"a,b","say ""hi""",');
});

test('lettering rules: typos are reported, not ignored', () => {
  const r = D.letteringRules('attendance: 75%, hours 100 hrs, outreech 10');
  assert.deepStrictEqual([r.rules, r.unknown], [{ attendance: 75, hours: 100 }, ['outreech 10']]);
  assert.strictEqual(D.letteringGaps(null, 0, {}), null);
  assert.deepStrictEqual(D.letteringGaps({ pct: 80, hours: 90 }, 0, r.rules), ['90 of 100 hours']);
  assert.deepStrictEqual(['70%', '70', '0.7', ''].map(D.percentSetting), [70, 70, 70, null]);
});

test('deposits: two equal payments on one day are two deposits; amounts alone never suggest anyone', () => {
  const p = D.parseDeposits([['Date', 'Memo', 'Credit'], ['1/9/27', 'Zelle', '350'], ['1/9/27', 'Zelle', '350'], ['13/45/27', 'x', '5'], ['1/10/2027', 'check', '']]);
  assert.strictEqual(p.rows.length, 2);
  assert.notStrictEqual(p.rows[0].source_key, p.rows[1].source_key);
  assert.strictEqual(p.skipped, 2);
  const dues = [{ dues_id: 'D-1', name: 'Al Lee', balance: 350, names: [{ first: 'Al', last: 'Lee' }] }];
  assert.deepStrictEqual(D.suggestDues({ amount: 350, description: 'Zelle from Kayleen' }, dues), []);
  assert.match(D.parseDeposits([['a', 'b']]).error, /Date column/);
});

test('insurance card photos shared with a sibling still on the team are kept', () => {
  const link = (c) => 'https://drive.google.com/file/d/' + c.repeat(30) + '/view';
  assert.deepStrictEqual(D.orphanCardFiles([{ card_front_link: link('a'), card_back_link: link('b') }], [{ card_front_link: link('a') }]), ['b'.repeat(30)]);
});

test('offboarding never queues staff, and drops rows when someone comes back', () => {
  const p = { person_id: 'P-1', type: 'mentor', status: 'inactive', left_date: '2027-01-01', team_email: 'a@team2714.com' };
  assert.strictEqual(D.planOffboarding([p], [{ person_id: 'P-1', roles: 'mentor' }], [], '2027-06-01', 30).add.length, 0);
  assert.strictEqual(D.planOffboarding([p], [], [], '2027-01-30', 30).add.length, 0);
  assert.strictEqual(D.planOffboarding([p], [], [], '2027-01-31', 30).add[0].action, 'transfer_drive');
  assert.deepStrictEqual(D.planOffboarding([{ ...p, status: 'active' }], [], [{ prov_id: 'V-1', person_id: 'P-1', action: 'suspend_user', status: 'approved' }], '2027-06-01', 30).cancel, ['V-1']);
});

test('dates survive as typed or as a date cell', () => {
  assert.deepStrictEqual([D.toYmd('2027-01-10'), D.toYmd(new Date('2027-01-10T23:30:00-06:00')), D.toYmd(''), D.toYmd('soon')], ['2027-01-10', '2027-01-10', '', '']);
});

test('received parts top up the matching item', () => {
  const items = [{ item_id: 'I-1', name: 'Motor', part_number: 'R-1', qty: 2, cost: 5 }];
  assert.deepStrictEqual(D.stockFromPurchase({ item: 'Motor', part_number: 'r-1', qty: 3, unit_price: 9 }, items, ''), { id: 'I-1', patch: { qty: 5, cost: 9 } });
  assert.strictEqual(D.stockFromPurchase({ item: 'Motor', part_number: 'R-2', qty: 1 }, items, 'B').row.bin, 'B');
});
