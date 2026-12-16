const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const LISTS = { vendors: D.PURCHASE_DEFAULT_VENDORS, lines: D.PURCHASE_DEFAULT_LINES };

test('purchaseVendorFromLink: known shops by domain, Other for the rest, nothing without a link', () => {
  const v = (l) => D.purchaseVendorFromLink(l);
  assert.equal(v('https://www.revrobotics.com/rev-21-1652/'), 'REV');
  assert.equal(v('revrobotics.com/rev-21-1652'), 'REV');
  assert.equal(v('https://andymark.com/products/x'), 'AndyMark');
  assert.equal(v('https://wcproducts.com/products/wcp-0123'), 'WCP');
  assert.equal(v('https://www.mcmaster.com/91251A540/'), 'McMaster-Carr');
  assert.equal(v('https://www.digikey.com/en/products/detail/x'), 'DigiKey');
  assert.equal(v('https://www.amazon.com/dp/B0000000'), 'Amazon');
  assert.equal(v('https://a.co/d/abc123'), 'Amazon');
  assert.equal(v('https://amzn.to/3xyz'), 'Amazon');
  assert.equal(v('https://notrevrobotics.com/x'), 'Other');
  assert.equal(v('https://example.com/part'), 'Other');
  assert.equal(v(''), '');
  assert.equal(v('NEO Vortex'), '');
});

test('purchaseLink adds https to bare links and refuses plain words', () => {
  assert.equal(D.purchaseLink('www.example.com/a'), 'https://www.example.com/a');
  assert.equal(D.purchaseLink('http://example.com'), 'http://example.com');
  assert.equal(D.purchaseLink('two motors'), '');
});

test('purchasePartFromLink and purchaseItemFromLink read what the link shows', () => {
  assert.equal(D.purchasePartFromLink('https://www.revrobotics.com/rev-21-1652/'), 'REV-21-1652');
  assert.equal(D.purchasePartFromLink('https://www.andymark.com/products/am-4029'), 'AM-4029');
  assert.equal(D.purchasePartFromLink('https://example.com/widget'), '');
  assert.equal(D.purchaseItemFromLink('https://www.revrobotics.com/rev-21-1652/', 'REV'), 'rev-21-1652');
  assert.equal(D.purchaseItemFromLink('https://www.amazon.com/Pool-Noodles-Pack/dp/B0000000/ref=sr_1', 'Amazon'), 'Pool Noodles Pack');
  assert.equal(D.purchaseItemFromLink('https://www.mcmaster.com/91251A540/', 'McMaster-Carr'), 'McMaster-Carr part');
  assert.equal(D.purchaseItemFromLink('https://shop.example.com/', 'Other'), 'shop.example.com part');
});

test('purchaseLineForSubteam: matching line, outreach style subteams, else Robot', () => {
  const lines = D.PURCHASE_DEFAULT_LINES;
  assert.equal(D.purchaseLineForSubteam('Electrical', lines), 'Robot');
  assert.equal(D.purchaseLineForSubteam('Business', lines), 'Outreach');
  assert.equal(D.purchaseLineForSubteam('outreach', lines), 'Outreach');
  assert.equal(D.purchaseLineForSubteam('', lines), 'Robot');
  assert.equal(D.purchaseLineForSubteam('Design', ['Parts', 'Travel']), 'Parts');
});

test('parsePurchasePaste: links one per line with optional quantities', () => {
  const r = D.parsePurchasePaste('https://www.revrobotics.com/rev-21-1652/\n\n2 https://www.andymark.com/products/am-4029\nhttps://a.co/d/abc123 x3\nrevrobotics.com/rev-11-1271 , 4\n6 Pool noodles\nZip ties x10', D.PURCHASE_DEFAULT_VENDORS);
  assert.deepEqual(r.map((l) => [l.vendor, l.qty, l.part_number, l.item]), [
    ['REV', 1, 'REV-21-1652', ''], ['AndyMark', 2, 'AM-4029', ''], ['Amazon', 3, '', ''], ['REV', 4, 'REV-11-1271', ''], ['Other', 6, '', 'Pool noodles'], ['Other', 10, '', 'Zip ties']]);
  assert.equal(r[3].link, 'https://revrobotics.com/rev-11-1271');
});

test('parsePurchasePaste: spreadsheet rows with a header in any order', () => {
  const text = 'Qty\tDescription\tLink\tPart #\tUnit cost\tTotal\tSupplier\n4\tNEO Vortex\thttps://www.revrobotics.com/rev-21-1652/\tREV-21-1652\t$110.00\t$440\tREV Robotics\n2\tBearing\t\tFR8ZZ\t1.5\t3\tMcMaster\n\t\t\t\t\t\t';
  const r = D.parsePurchasePaste(text, D.PURCHASE_DEFAULT_VENDORS);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { item: 'NEO Vortex', link: 'https://www.revrobotics.com/rev-21-1652/', vendor: 'REV', part_number: 'REV-21-1652', qty: 4, unit_price: 110, need_by: '' });
  assert.deepEqual([r[1].item, r[1].part_number, r[1].qty, r[1].unit_price, r[1].vendor], ['Bearing', 'FR8ZZ', 2, 1.5, 'McMaster-Carr']);
});

test('parsePurchasePaste: spreadsheet rows without a header are guessed cell by cell', () => {
  const r = D.parsePurchasePaste('Hex bearing\t217-2738\t8\t$3.99\thttps://wcproducts.com/products/wcp-0123\nhttps://example.com/x\t2', D.PURCHASE_DEFAULT_VENDORS);
  assert.deepEqual([r[0].item, r[0].part_number, r[0].qty, r[0].unit_price, r[0].vendor], ['Hex bearing', '217-2738', 8, 3.99, 'WCP']);
  assert.deepEqual([r[1].link, r[1].qty, r[1].vendor], ['https://example.com/x', 2, 'Other']);
  assert.deepEqual(D.parsePurchasePaste('  \n'), []);
});

test('purchaseVendorName matches typed names to the vendor list', () => {
  const V = D.PURCHASE_DEFAULT_VENDORS;
  assert.equal(D.purchaseVendorName('rev robotics', '', V), 'REV');
  assert.equal(D.purchaseVendorName('McMaster', '', V), 'McMaster-Carr');
  assert.equal(D.purchaseVendorName('', 'https://www.digikey.com/x', V), 'DigiKey');
  assert.equal(D.purchaseVendorName('Some shop', '', V), 'Other');
});

test('validatePurchaseLine: a link or a name, and a whole quantity; the rest is filled in', () => {
  const a = D.validatePurchaseLine({ link: 'https://www.revrobotics.com/rev-21-1652/', qty: '2', unit_price: '$110' }, LISTS);
  assert.deepEqual(a.errors, {});
  assert.deepEqual([a.clean.vendor, a.clean.part_number, a.clean.item, a.clean.total], ['REV', 'REV-21-1652', 'rev-21-1652', 220]);
  const b = D.validatePurchaseLine({ item: 'Zip ties', qty: 1, unit_price: '' }, LISTS);
  assert.deepEqual(b.errors, {});
  assert.deepEqual([b.clean.vendor, b.clean.unit_price, b.clean.total], ['Other', '', 0]);
  const c = D.validatePurchaseLine({ item: 'Bolts', vendor: 'AndyMark', qty: 1 }, LISTS);
  assert.equal(c.clean.vendor, 'AndyMark');
  const bad = D.validatePurchaseLine({ link: 'not a link', qty: '1.5', unit_price: 'abc', need_by: 'soon' }, LISTS);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['link', 'need_by', 'qty', 'unit_price']);
  assert.deepEqual(Object.keys(D.validatePurchaseLine({ qty: 1, part_number: 'X' }, LISTS).errors), ['item']);
});

test('validatePurchaseList: one why for the list, defaults, blank lines dropped, errors by line', () => {
  const ok = D.validatePurchaseList({ why: 'Swerve spares', subteam: 'Business', lines: [{ link: 'https://a.co/d/abc123', qty: 1 }, {}, { item: 'Tape', qty: 2 }] }, LISTS);
  assert.equal(D.purchaseListHasErrors(ok), false);
  assert.deepEqual([ok.clean.budget_line, ok.clean.priority, ok.clean.lines.length], ['Outreach', 'this_week', 2]);
  assert.deepEqual(ok.index, [0, 2]);
  const bad = D.validatePurchaseList({ why: ' ', budget_line: 'Pizza', priority: 'now', lines: [{ item: 'A', qty: 1 }, { qty: 1 }, { item: 'B', qty: 0 }] }, LISTS);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['budget_line', 'priority', 'why']);
  assert.deepEqual(Object.keys(bad.lineErrors), ['2']);
  assert.equal(D.purchaseListHasErrors(bad), true);
  assert.match(D.validatePurchaseList({ why: 'x', lines: [{ qty: 1 }] }, LISTS).errors._, /at least one line/);
  const many = Array.from({ length: 51 }, (_, i) => ({ item: 'x' + i, qty: 1 }));
  assert.match(D.validatePurchaseList({ why: 'x', lines: many }, LISTS).errors._, /50 lines/);
});

test('purchaseLineDuplicates: warns per line about open requests with the same part', () => {
  const ps = [{ req_id: 'R-1', part_number: 'REV-21-1652', status: 'in_cart' }, { req_id: 'R-2', part_number: 'AM-1', status: 'closed' }];
  assert.deepEqual(D.purchaseLineDuplicates(ps, [{ part_number: 'AM-1' }, { part_number: 'rev-21-1652' }, { part_number: '' }]), { 1: ['R-1 (in cart)'] });
});

test('purchaseInInventory: part number or name matches', () => {
  const items = [{ name: 'NEO Vortex', part_number: 'REV-21-1652' }, { name: 'Zip ties', part_number: '' }];
  assert.equal(D.purchaseInInventory({ item: 'Motor', part_number: 'rev-21-1652' }, items), true);
  assert.equal(D.purchaseInInventory({ item: 'zip  ties', part_number: 'ZT-1' }, items), true);
  assert.equal(D.purchaseInInventory({ item: 'Bolts', part_number: '' }, items), false);
  assert.equal(D.purchaseInInventory({ item: '', part_number: '' }, [{ name: '', part_number: '' }]), false);
});

test('splitOrderTotal: by estimated totals, then by quantity, to the cent', () => {
  assert.deepEqual(D.splitOrderTotal([{ total: 100 }, { total: 300 }], 410), [102.5, 307.5]);
  const thirds = D.splitOrderTotal([{ total: 10 }, { total: 10 }, { total: 10 }], 100);
  assert.deepEqual(thirds, [33.34, 33.33, 33.33]);
  assert.equal(Math.round(thirds.reduce((a, b) => a + b, 0) * 100), 10000);
  assert.deepEqual(D.splitOrderTotal([{ total: 0, qty: 1 }, { total: 0, qty: 3 }], 20), [5, 15]);
  assert.deepEqual(D.splitOrderTotal([{ total: 0, qty: 0 }, { total: '', qty: '' }], 9), [4.5, 4.5]);
  assert.deepEqual(D.splitOrderTotal([{ total: 50 }, { total: 0 }], 60), [60, 0]);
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

test('planPurchaseBulk: skips lines that cannot take the action and splits an order total', () => {
  const now = new Date('2027-01-10T15:00:00Z');
  const rows = [Object.assign(req('submitted'), { req_id: 'R-1' }), Object.assign(req('ordered'), { req_id: 'R-2' }), Object.assign(req('lead_review'), { req_id: 'R-3' })];
  const a = D.planPurchaseBulk('approve', rows, manager, {}, now);
  assert.deepEqual(a.plans.map((p) => [p.req_id, p.patch.status, p.patch.approver_id]), [['R-1', 'approved', 'P-9'], ['R-3', 'approved', 'P-9']]);
  assert.deepEqual(a.skipped.map((s) => s.req_id), ['R-2']);
  assert.match(D.planPurchaseBulk('approve', rows, lead, {}, now).errors._, /permission/);
  assert.match(D.planPurchaseBulk('approve', [], manager, {}, now).errors._, /at least one/);
  assert.match(D.planPurchaseBulk('nope', rows, manager, {}, now).errors._, /Unknown/);
  assert.deepEqual(Object.keys(D.planPurchaseBulk('reject', rows, manager, {}, now).errors), ['reason']);
  const rj = D.planPurchaseBulk('reject', rows, manager, { reason: 'Not this season' }, now);
  assert.deepEqual(rj.plans.map((p) => p.comment), ['Not this season', 'Not this season']);

  const cart = [{ req_id: 'R-4', status: 'in_cart', total: 100, requester_id: 'P-1' }, { req_id: 'R-5', status: 'in_cart', total: 300, requester_id: 'P-1' }];
  assert.deepEqual(Object.keys(D.planPurchaseBulk('order', cart, manager, { order_number: 'A1', order_date: '2027-01-10', card_holder_id: 'P-9' }, now).errors), ['total']);
  assert.deepEqual(Object.keys(D.planPurchaseBulk('order', cart, manager, { total: '400' }, now).errors).sort(), ['card_holder_id', 'order_date', 'order_number']);
  const o = D.planPurchaseBulk('order', cart, manager, { order_number: 'A1', order_date: '2027-01-10', card_holder_id: 'P-9', total: '$420.00', tracking: '1Z' }, now);
  assert.deepEqual(o.plans.map((p) => [p.patch.total, p.patch.order_number, p.patch.tracking]), [[105, 'A1', '1Z'], [315, 'A1', '1Z']]);
  const rcv = D.planPurchaseBulk('receive', [Object.assign(req('ordered'), { req_id: 'R-2' })], student, {}, now);
  assert.equal(rcv.plans[0].patch.status, 'received');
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
