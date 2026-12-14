const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const LISTS = { vendors: D.PURCHASE_DEFAULT_VENDORS, lines: D.PURCHASE_DEFAULT_LINES };
const good = { item: 'NEO Vortex', why: 'Swerve module spares', vendor: 'REV', link: 'https://www.revrobotics.com/rev-21-1652/', part_number: 'REV-21-1652',
  qty: '2', unit_price: '$110.00', shipping: '12.5', budget_line: 'Spares', priority: 'this_week', need_by: '2027-01-20', subteam: 'Mechanical' };

test('validatePurchase: computes the total and accepts a good request', () => {
  const r = D.validatePurchase(good, LISTS);
  assert.deepEqual(r.errors, {});
  assert.equal(r.clean.total, 232.5);
  assert.equal(r.clean.unit_price, 110);
});

test('validatePurchase: names every problem', () => {
  const r = D.validatePurchase({ item: '', why: ' ', vendor: 'Ebay', link: 'rev.com', qty: '1.5', unit_price: '', shipping: '-1', budget_line: 'Pizza', priority: 'now', need_by: 'soon' }, LISTS);
  assert.deepEqual(Object.keys(r.errors).sort(), ['budget_line', 'item', 'link', 'need_by', 'priority', 'qty', 'shipping', 'unit_price', 'vendor', 'why'].sort());
});

test('duplicateOpen: same part number on an open request, ignoring case and spaces', () => {
  const ps = [{ req_id: 'R-1', part_number: 'rev-21-1652', status: 'approved' }, { req_id: 'R-2', part_number: 'REV-21-1652', status: 'closed' }, { req_id: 'R-3', part_number: 'am-123', status: 'submitted' }];
  assert.deepEqual(D.duplicateOpen(ps, ' REV-21-1652 ').map((p) => p.req_id), ['R-1']);
  assert.deepEqual(D.duplicateOpen(ps, 'REV-21-1652', 'R-1'), []);
  assert.deepEqual(D.duplicateOpen(ps, ''), []);
});

const student = { person_id: 'P-1', roles: ['student'] };
const lead = { person_id: 'P-2', roles: ['student', 'student_lead'] };
const manager = { person_id: 'P-9', roles: ['mentor', 'manager'] };
const req = (status) => ({ req_id: 'R-1', requester_id: 'P-1', status, total: 100, budget_line: 'Robot' });

test('only managers approve; requesters can cancel their own; leads can triage', () => {
  assert.match(D.purchaseActionBlocked('approve', req('submitted'), lead), /permission/);
  assert.equal(D.purchaseActionBlocked('approve', req('lead_review'), manager), '');
  assert.equal(D.purchaseActionBlocked('cancel', req('submitted'), student), '');
  assert.match(D.purchaseActionBlocked('cancel', req('submitted'), Object.assign({}, student, { person_id: 'P-7' })), /permission/);
  assert.equal(D.purchaseActionBlocked('lead_review', req('submitted'), lead), '');
  assert.match(D.purchaseActionBlocked('approve', req('ordered'), manager), /is ordered/);
  assert.match(D.purchaseActionBlocked('approve', req('submitted'), Object.assign({}, manager, { roles: ['mentor'], mentorViewOnly: true })), /permission/);
});

test('planPurchaseAction: order needs order details; close needs a receipt; approve stamps the approver', () => {
  const now = new Date('2027-01-10T15:00:00Z');
  const o = D.planPurchaseAction('order', req('in_cart'), manager, { order_number: 'A1', order_date: '2027-01-10' }, now);
  assert.deepEqual(Object.keys(o.errors).sort(), ['card_holder_id', 'total']);
  const o2 = D.planPurchaseAction('order', req('in_cart'), manager, { order_number: 'A1', order_date: '2027-01-10', card_holder_id: 'P-9', total: '$98.40' }, now);
  assert.equal(o2.patch.status, 'ordered'); assert.equal(o2.patch.total, 98.4);
  assert.deepEqual(Object.keys(D.planPurchaseAction('close', req('received'), manager, {}, now).errors), ['receipt_link']);
  const a = D.planPurchaseAction('approve', req('submitted'), manager, {}, now);
  assert.equal(a.patch.approver_id, 'P-9'); assert.equal(a.patch.approved_at, now);
  const r = D.planPurchaseAction('reject', req('submitted'), manager, { reason: 'Use the spare in bin 4' }, now);
  assert.equal(r.patch.status, 'rejected'); assert.equal(r.comment, 'Use the spare in bin 4');
  assert.deepEqual(Object.keys(D.planPurchaseAction('reject', req('submitted'), manager, {}, now).errors), ['reason']);
});

test('addComment appends to the JSON list', () => {
  const j = D.addComment(D.addComment('', 'Ana', 'a', 'first'), 'Bo', 'b', 'second');
  assert.deepEqual(JSON.parse(j).map((c) => c.text), ['first', 'second']);
  assert.equal(D.addComment(j, 'x', 'y', '  '), j);
});

test('seasonOf: July 1 starts the next season', () => {
  assert.equal(D.seasonOf('2026-06-30'), '2026');
  assert.equal(D.seasonOf('2026-07-01'), '2027');
  assert.equal(D.seasonOf('2027-02-10'), '2027');
});

test('budgetSummary: committed, spent, remaining and the 80 percent warning', () => {
  const budget = [{ budget_id: 'B-1', line: 'Robot', season: '2027', allocated: 1000 }, { budget_id: 'B-2', line: 'Robot', season: '2026', allocated: 50 }];
  const ps = [
    { budget_line: 'Robot', status: 'approved', total: 300, _ymd: '2027-01-02' },
    { budget_line: 'Robot', status: 'ordered', total: 200, _ymd: '2027-01-03' },
    { budget_line: 'Robot', status: 'closed', total: 350, _ymd: '2026-12-01' },
    { budget_line: 'Robot', status: 'rejected', total: 999, _ymd: '2027-01-03' },
    { budget_line: 'Robot', status: 'closed', total: 999, _ymd: '2026-05-01' }, // last season
    { budget_line: 'Tools', status: 'received', total: 40, _ymd: '2027-01-03' }
  ];
  const s = D.budgetSummary(budget, ps, D.PURCHASE_DEFAULT_LINES, '2027');
  const robot = s.find((r) => r.line === 'Robot');
  assert.deepEqual([robot.allocated, robot.committed, robot.spent, robot.remaining, robot.pct, robot.warn, robot.over], [1000, 500, 350, 150, 85, true, false]);
  const tools = s.find((r) => r.line === 'Tools');
  assert.equal(tools.warn, true); assert.equal(tools.over, true); // spending with nothing allocated
  assert.match(D.approvalWarning({ budget_line: 'Robot', total: 200 }, s), /over budget by \$50\.00/);
  assert.match(D.approvalWarning({ budget_line: 'Robot', total: 10 }, s), /86 percent/);
  assert.match(D.approvalWarning({ budget_line: 'Spares', total: 10 }, s), /no money allocated/);
});

test('vendorGroups groups approved and in-cart requests with subtotals', () => {
  const g = D.vendorGroups([
    { vendor: 'REV', status: 'approved', total: 10 }, { vendor: 'REV', status: 'in_cart', total: 5.5 },
    { vendor: 'AndyMark', status: 'approved', total: 3 }, { vendor: 'REV', status: 'ordered', total: 100 }
  ]);
  assert.deepEqual(g.map((x) => [x.vendor, x.items.length, x.subtotal]), [['AndyMark', 1, 3], ['REV', 2, 15.5]]);
});

test('purchaseFollowUps: approvals waiting over 2 days, orders not received after 10 days', () => {
  const f = D.purchaseFollowUps([
    { req_id: 'R-1', status: 'submitted', _submittedYmd: '2027-01-07' },
    { req_id: 'R-2', status: 'submitted', _submittedYmd: '2027-01-08' },
    { req_id: 'R-3', status: 'ordered', order_date: '2026-12-30' },
    { req_id: 'R-4', status: 'ordered', order_date: '2026-12-31' }
  ], '2027-01-10');
  assert.deepEqual(f.waiting.map((p) => p.req_id), ['R-1']);
  assert.deepEqual(f.late.map((p) => p.req_id), ['R-3']);
});

test('purchasesCsv quotes commas and uses names', () => {
  const csv = D.purchasesCsv([{ req_id: 'R-1', item: 'Bolts, 1/4"', requester_id: 'P-1', total: 5 }], { 'P-1': 'Ana Lee' });
  assert.match(csv, /^req_id,status,item/);
  assert.match(csv, /"Bolts, 1\/4"""/); assert.match(csv, /Ana Lee/);
});
