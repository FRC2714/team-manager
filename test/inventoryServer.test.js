// Runs the real inventory and pit endpoints against in-memory sheets. Made-up people only.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MGR = 'mgr@team2714.com', LEAD = 'lead@team2714.com', KID = 'kid@team2714.com', LAPSED = 'lapsed@team2714.com', MOM = 'guardian@example.com';

function team() {
  const e = fake('2027-03-18T12:00:00-05:00');
  e.seed('_config', [['season', '2027']].map(([key, value]) => ({ key, value })));
  e.seed('Households', [{ household_id: 'H-0001', signin_emails: MOM }]);
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Kit', last: 'Sample', status: 'active', team_email: KID, household_id: 'H-0001' },
    { person_id: 'P-0002', type: 'student', first: 'Lee', last: 'Example', status: 'active', team_email: LEAD },
    { person_id: 'P-0010', type: 'mentor', first: 'Max', last: 'Test', status: 'active', team_email: MGR, screening_expires: '2029-01-01' },
    { person_id: 'P-0011', type: 'mentor', first: 'Lou', last: 'Demo', status: 'active', team_email: LAPSED, screening_expires: '2026-12-01' },
    { person_id: 'P-0020', type: 'parent', first: 'Gia', last: 'Sample', status: 'active', personal_email: MOM, household_id: 'H-0001' }
  ]);
  e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }, { email: LEAD, person_id: 'P-0002', roles: 'student, student_lead' }, { email: LAPSED, person_id: 'P-0011', roles: 'mentor' }]);
  [MGR, LEAD, KID, LAPSED, MOM].forEach(e.signIn);
  return e;
}

test('who may do what on Inventory and Pit', () => {
  const e = team();
  assert.strictEqual(e.call(MOM, 'api_inventory').error, 'FORBIDDEN');
  assert.strictEqual(e.call(MOM, 'api_pit').error, 'FORBIDDEN');
  const k = e.ok(KID, 'api_inventory');
  assert.deepStrictEqual([k.canEdit, k.canRemove], [false, false]);
  assert.deepStrictEqual([e.ok(LEAD, 'api_inventory').canEdit, e.ok(LEAD, 'api_inventory').canRemove], [true, false]);
  assert.deepStrictEqual([e.ok(MGR, 'api_inventory').canEdit, e.ok(MGR, 'api_inventory').canRemove], [true, true]);
  assert.strictEqual(e.call(KID, 'api_itemSave', '', { name: 'x' }).error, 'FORBIDDEN');
  assert.strictEqual(e.call(KID, 'api_itemPaste', 'x, 1', true).error, 'FORBIDDEN');
  assert.match(e.call(LAPSED, 'api_itemPaste', 'x, 1', true).error, /view-only/);
  const id = e.ok(LEAD, 'api_itemSave', '', { name: 'Zip ties', qty: '5' }).item.item_id;
  assert.strictEqual(e.call(LEAD, 'api_itemRemove', id).error, 'FORBIDDEN');
  e.ok(MGR, 'api_batterySave', '', { label: '2027-A' });
  const b = e.ok(KID, 'api_pit').batteries[0].battery_id;
  assert.strictEqual(e.call(KID, 'api_batteryLog', b, { action: 'retired' }).error, 'FORBIDDEN', 'students cannot retire a battery');
  assert.match(e.call(LAPSED, 'api_pitFix', 'PL-0001', '').error, /view-only/);
});

test('adding needs only a name; edits change the fields sent and leave the count alone', () => {
  const e = team();
  assert.ok(e.ok(LEAD, 'api_itemSave', '', { name: ' ' }).errors.name);
  const item = e.ok(LEAD, 'api_itemSave', '', { name: 'Zip ties', qty: '25' }).item;
  assert.deepStrictEqual([item.name, item.qty, item.bin, item.low, item.order_qty], ['Zip ties', 25, '', false, 1]);
  e.ok(KID, 'api_itemAdjust', item.item_id, -3);
  const saved = e.ok(LEAD, 'api_itemSave', item.item_id, { bin: 'A-1', reorder_point: '30', qty: 999 }).item;
  assert.deepStrictEqual([saved.qty, saved.bin, saved.reorder_point, saved.low, saved.order_qty], [22, 'A-1', 30, true, 38], 'the count is not overwritten');
  assert.ok(e.ok(LEAD, 'api_itemSave', item.item_id, { cost: 'lots' }).errors.cost);
  assert.match(e.call(LEAD, 'api_itemSave', 'I-0099', { bin: 'B' }).error, /removed/);
  const audit = e.rows('Audit').filter((a) => a.tab === 'Inventory' && a.field === 'bin');
  assert.strictEqual(audit.length, 1, 'edits are audited');
});

test('counts change by a delta, so two people at once both count, and never go below zero', () => {
  const e = team();
  const id = e.ok(LEAD, 'api_itemSave', '', { name: 'Bolt', qty: 10 }).item.item_id;
  assert.strictEqual(e.ok(KID, 'api_itemAdjust', id, -2).qty, 8);
  assert.strictEqual(e.ok(LEAD, 'api_itemAdjust', id, 5).qty, 13);
  assert.strictEqual(e.ok(KID, 'api_itemAdjust', id, -50).qty, 0);
  assert.match(e.call(KID, 'api_itemAdjust', id, 0).error, /whole number/);
  assert.match(e.call(KID, 'api_itemAdjust', 'I-0099', 1).error, /removed/);
});

test('a pasted list previews, then adds new items and tops up ones you have', () => {
  const e = team();
  e.ok(LEAD, 'api_itemSave', '', { name: 'Zip ties', qty: 10 });
  const text = 'Name\tQty\tBin\nzip ties\t5\tA-1\nTape\t2\t\nTape\t1\tE-2\nGlue\t\t';
  const p = e.ok(LEAD, 'api_itemPaste', text, true);
  assert.deepStrictEqual(p.add, [{ name: 'Tape', qty: 3, bin: 'E-2', part_number: '' }]);
  assert.deepStrictEqual(p.update.map((u) => [u.name, u.from, u.to, u.bin]), [['Zip ties', 10, 15, 'A-1']]);
  assert.deepStrictEqual(p.errors.map((x) => x.line), [5]);
  assert.strictEqual(e.rows('Inventory').length, 1, 'preview saves nothing');
  assert.deepStrictEqual(e.ok(LEAD, 'api_itemPaste', text, false), { added: 1, updated: 1 });
  const items = e.ok(KID, 'api_inventory').items;
  assert.deepStrictEqual(items.map((i) => [i.name, i.qty, i.bin]), [['Tape', 3, 'E-2'], ['Zip ties', 15, 'A-1']]);
  assert.match(e.call(LEAD, 'api_itemPaste', 'Glue,', false).error, /Nothing to add/);
});

test('the purchases receive step still stocks items', () => {
  const e = team();
  e.seed('Purchases', [{ item: 'Motor', part_number: 'M-1', qty: 4, unit_price: 90, status: 'ordered' }]);
  e.ok(LEAD, 'api_itemSave', '', { name: 'Motor', part_number: 'm-1', qty: '1' });
  e.ok(KID, 'api_purchaseAction', 'R-0001', 'receive', { stock: true, bin: 'C-02' });
  const i = e.ok(KID, 'api_inventory').items;
  assert.deepStrictEqual([i.length, i[0].qty, i[0].bin], [1, 5, 'C-02']);
});

test('pit: batteries change color with each tap; retire; issues fixed in one tap', () => {
  const e = team();
  e.ok(MGR, 'api_batterySave', '', { label: '2027-A' });
  const b = e.ok(KID, 'api_pit').batteries[0];
  assert.deepStrictEqual(b.state.key, 'unknown');
  e.ok(KID, 'api_batteryLog', b.battery_id, { action: 'charging' });
  e.ok(KID, 'api_batteryLog', b.battery_id, { action: 'ready', voltage: '12.9' });
  e.ok(KID, 'api_batteryLog', b.battery_id, { action: 'tested', resistance: '0.014' });
  let p = e.ok(KID, 'api_pit');
  assert.deepStrictEqual([p.batteries[0].state.label, p.batteries[0].last.action, p.buttons.length], ['Charged', 'tested', 5]);
  e.ok(KID, 'api_batteryLog', b.battery_id, { action: 'used', match: 'Q14' });
  assert.deepStrictEqual(e.ok(KID, 'api_pit').batteries[0].state.tone, 'bad');
  e.ok(LEAD, 'api_batteryLog', b.battery_id, { action: 'retired' });
  p = e.ok(KID, 'api_pit');
  assert.deepStrictEqual([p.batteries[0].status, p.batteries[0].state.key], ['retired', 'retired']);
  assert.match(e.call(KID, 'api_batteryLog', b.battery_id, { action: 'charging' }).error, /retired/);

  e.ok(KID, 'api_pitAdd', { issue: 'Belt slipping', match: 'Q14' });
  e.ok(KID, 'api_pitAdd', { issue: 'Bumper loose' });
  assert.ok(e.ok(KID, 'api_pitAdd', { issue: ' ' }).errors.issue);
  const [loose, belt] = e.ok(KID, 'api_pit').issues;
  e.ok(KID, 'api_pitFix', loose.pit_id, '');
  e.ok(LEAD, 'api_pitFix', belt.pit_id, 'New belt');
  assert.match(e.call(KID, 'api_pitFix', belt.pit_id, '').error, /already/);
  const issues = e.ok(KID, 'api_pit').issues;
  assert.deepStrictEqual(issues.map((i) => [i.issue, i.status, i.fix, i.fixed_by]), [['Bumper loose', 'fixed', '', 'Kit Sample'], ['Belt slipping', 'fixed', 'New belt', 'Lee Example']]);
});
