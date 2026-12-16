// Purchases: a multi-line request, bulk approve, one order for a vendor's cart, and receiving it, through the real server code.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MGR = 'dana@team2714.com', KID = 'maya@team2714.com', KID2 = 'theo@team2714.com';

function team() {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.seed('_config', [['season', '2027'], ['subteams', 'Design, Electrical, Business']].map(([key, value]) => ({ key, value })));
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'Example', status: 'active', team_email: KID, subteam: 'Electrical' },
    { person_id: 'P-0002', type: 'student', first: 'Theo', last: 'Example', status: 'active', team_email: KID2, subteam: 'Business' },
    { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'Example', status: 'active', team_email: MGR, screening_expires: '2028-08-01' }
  ]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }]);
  e.seed('Budget', [{ line: 'Robot', season: '2027', allocated: 5000 }]);
  e.seed('Inventory', [{ name: 'NEO Vortex', part_number: 'REV-21-1652', bin: 'A-1', qty: 2, reorder_point: 0, cost: 100 }]);
  e.seed('Purchases', [{ requester_id: 'P-0002', item: 'Old ask', vendor: 'AndyMark', part_number: 'AM-4029', qty: 1, total: 10, budget_line: 'Robot', priority: 'this_week', why: 'x', status: 'approved', comments: '[]' }]);
  [MGR, KID, KID2].forEach(e.signIn);
  return e;
}

test('a list of lines becomes one row per line sharing a group id, with defaults and duplicate warnings', () => {
  const e = team();
  const page = e.ok(KID, 'api_purchases');
  assert.strictEqual(page.mySubteam, 'Electrical');
  assert.strictEqual(page.subteamLines.Business, 'Outreach');
  assert.strictEqual(page.subteamLines.Electrical, 'Robot');

  const parsed = e.ok(KID, 'api_purchaseParse', '2 https://www.revrobotics.com/rev-21-1652/\nhttps://www.andymark.com/products/am-4029 x3');
  assert.deepStrictEqual(parsed.lines.map((l) => [l.vendor, l.qty]), [['REV', 2], ['AndyMark', 3]]);
  assert.match(e.call(KID, 'api_purchaseParse', '   ').error, /No links/);

  const input = { why: 'Swerve spares', subteam: 'Electrical', budget_line: '', priority: '', lines: [parsed.lines[0], {}, parsed.lines[1], { item: 'Zip ties', qty: 1, unit_price: '4.50' }] };
  const bad = e.ok(KID, 'api_purchaseSubmit', Object.assign({}, input, { why: '' }));
  assert.ok(bad.errors.why);
  const dup = e.ok(KID, 'api_purchaseSubmit', input);
  assert.deepStrictEqual(dup.duplicates, { 2: ['R-0001 (approved)'] }, 'warned on the AndyMark line, by its index in the table');
  assert.strictEqual(e.rows('Purchases').length, 1, 'nothing saved until they confirm');

  const r = e.ok(KID, 'api_purchaseSubmit', Object.assign({ confirmDuplicate: true }, input));
  assert.deepStrictEqual(r, { req_id: 'R-0002', group_id: 'R-0002', count: 3 });
  const rows = e.rows('Purchases').slice(1);
  assert.deepStrictEqual(rows.map((p) => [p.req_id, p.group_id, p.vendor, p.budget_line, p.priority, p.why, p.status]), [
    ['R-0002', 'R-0002', 'REV', 'Robot', 'this_week', 'Swerve spares', 'submitted'],
    ['R-0003', 'R-0002', 'AndyMark', 'Robot', 'this_week', 'Swerve spares', 'submitted'],
    ['R-0004', 'R-0002', 'Other', 'Robot', 'this_week', 'Swerve spares', 'submitted']]);
  assert.strictEqual(rows[0].part_number, 'REV-21-1652');
  assert.strictEqual(rows[0].item, 'rev-21-1652');
  assert.strictEqual(Number(rows[2].total), 4.5);
  assert.ok(e.rows('Audit').some((a) => a.tab === 'Purchases' && a.row_id === 'R-0004'), 'inserts are audited');

  const seen = e.ok(KID, 'api_purchases').requests.find((p) => p.req_id === 'R-0002');
  assert.strictEqual(seen.group_id, 'R-0002');
  assert.strictEqual(seen.inStock, true, 'NEO Vortex is already in inventory');
});

test('bulk approve, order the cart once, receive the order; only managers approve or order', () => {
  const e = team();
  e.ok(KID, 'api_purchaseSubmit', { why: 'Spares', lines: [{ item: 'NEO Vortex', part_number: 'REV-21-1652', vendor: 'REV', qty: 2, unit_price: 100 }, { item: 'Shaft collar', vendor: 'REV', qty: 4, unit_price: 25 }] });
  e.ok(KID2, 'api_purchaseSubmit', { why: 'Booth', lines: [{ item: 'Table cover', vendor: 'REV', qty: 1, unit_price: 100 }] });
  const ids = ['R-0002', 'R-0003', 'R-0004'];

  assert.match(e.call(KID, 'api_purchaseBulk', ids, 'approve', {}).error, /permission/);
  assert.match(e.call(MGR, 'api_purchaseBulk', ids, 'comment', {}).error, /several lines/);
  const before = e.mail.length;
  const a = e.ok(MGR, 'api_purchaseBulk', ids.concat(['R-0001', 'R-0999']), 'approve', {});
  assert.strictEqual(a.done, 3);
  assert.deepStrictEqual(a.skipped.map((s) => s.req_id), ['R-0001', 'R-0999']);
  const sent = e.mail.slice(before);
  assert.strictEqual(sent.length, 2, 'one email per requester');
  assert.match(sent.find((m) => m.to.includes(KID)).subject, /R-0002: 2 items were approved/);

  e.ok(MGR, 'api_purchaseBulk', ids, 'cart', {});
  const err = e.ok(MGR, 'api_purchaseBulk', ids, 'order', { order_number: 'SO-1', order_date: '2027-01-12', card_holder_id: 'P-0010' });
  assert.ok(err.errors.total);
  assert.match(e.call(KID, 'api_purchaseBulk', ids, 'order', { order_number: 'SO-1', order_date: '2027-01-12', card_holder_id: 'P-0010', total: 1 }).error, /permission/);
  e.ok(MGR, 'api_purchaseBulk', ids, 'order', { order_number: 'SO-1', order_date: '2027-01-12', card_holder_id: 'P-0010', total: '$420.00', tracking: '1Z9', personal: true });
  const ordered = e.rows('Purchases').filter((p) => ids.includes(p.req_id));
  assert.deepStrictEqual(ordered.map((p) => [p.status, p.order_number, Number(p.total)]), [['ordered', 'SO-1', 210], ['ordered', 'SO-1', 105], ['ordered', 'SO-1', 105]]);
  const reimb = e.rows('Reimbursements');
  assert.strictEqual(reimb.length, 1, 'one reimbursement for the whole order');
  assert.deepStrictEqual([reimb[0].person_id, reimb[0].req_id, Number(reimb[0].amount)], ['P-0010', 'R-0002, R-0003, R-0004', 420]);
  const budget = e.ok(MGR, 'api_purchases').budget.find((b) => b.line === 'Robot');
  assert.strictEqual(budget.committed, 430, 'the split keeps the line total right (420 ordered plus the 10 already approved)');

  e.ok(KID, 'api_purchaseBulk', ids, 'receive', { stock: { 'R-0002': true }, bin: 'B-2' });
  assert.deepStrictEqual(e.rows('Purchases').filter((p) => ids.includes(p.req_id)).map((p) => p.status), ['received', 'received', 'received']);
  const inv = e.rows('Inventory');
  assert.strictEqual(inv.length, 1, 'only the ticked line went to inventory');
  assert.deepStrictEqual([Number(inv[0].qty), inv[0].bin], [4, 'B-2']);

  assert.ok(e.ok(MGR, 'api_purchaseBulk', ids, 'close', {}).errors.receipt_link);
  e.ok(MGR, 'api_purchaseBulk', ids, 'close', { receipt_link: 'https://drive.example.com/r' });
  assert.ok(e.rows('Purchases').filter((p) => ids.includes(p.req_id)).every((p) => p.status === 'closed'));
});

test('reject selected needs one reason and tells the requester', () => {
  const e = team();
  e.ok(KID, 'api_purchaseSubmit', { why: 'Lights', lines: [{ item: 'RGB strip', qty: 2 }, { item: 'Controller', qty: 1 }] });
  assert.ok(e.ok(MGR, 'api_purchaseBulk', ['R-0002', 'R-0003'], 'reject', {}).errors.reason);
  const before = e.mail.length;
  e.ok(MGR, 'api_purchaseBulk', ['R-0002', 'R-0003'], 'reject', { reason: 'Not this season' });
  const rows = e.rows('Purchases').slice(1);
  assert.ok(rows.every((p) => p.status === 'rejected' && /Rejected: Not this season/.test(p.comments)));
  assert.strictEqual(e.mail.length - before, 1);
});
