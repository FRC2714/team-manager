// Pure rules for stock, pasted lists and batteries (src/domain/inventoryRules.js).
const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

test('a new item needs only a name; numbers default to 0', () => {
  const v = D.validateItem({ name: ' Zip ties ' });
  assert.deepStrictEqual(v.errors, {});
  assert.deepStrictEqual([v.clean.name, v.clean.qty, v.clean.reorder_point, v.clean.cost], ['Zip ties', 0, 0, 0]);
  assert.ok(D.validateItem({ name: '' }).errors.name);
  assert.ok(D.validateItem({ name: 'x', qty: '-1' }).errors.qty);
  assert.strictEqual(D.validateItem({ name: 'x', cost: '$1,250.50' }).clean.cost, 1250.5);
});

test('an edit changes only the fields sent, and never the count', () => {
  assert.deepStrictEqual(D.itemPatch({ bin: ' A-3 ' }), { errors: {}, patch: { bin: 'A-3' } });
  assert.deepStrictEqual(D.itemPatch({ qty: 99, item_id: 'I-9', reorder_point: '5' }), { errors: {}, patch: { reorder_point: 5 } });
  assert.deepStrictEqual(D.itemPatch({ name: '  ' }), { errors: { name: 'Name the part.' }, patch: {} });
  assert.deepStrictEqual(D.itemPatch({ cost: 'abc', bin: 'B' }).patch, {}, 'nothing saves when one field is wrong');
  assert.ok(D.itemPatch({ cost: 'abc' }).errors.cost);
  assert.deepStrictEqual(D.itemPatch(null), { errors: {}, patch: {} });
});

test('low stock and how many to order', () => {
  assert.strictEqual(D.isLowStock({ qty: 2, reorder_point: 2 }), true);
  assert.strictEqual(D.isLowStock({ qty: 3, reorder_point: 2 }), false);
  assert.strictEqual(D.isLowStock({ qty: 0, reorder_point: 0 }), false, 'no reorder point, never low');
  assert.strictEqual(D.reorderQty({ qty: 1, reorder_point: 4 }), 7);
  assert.strictEqual(D.reorderQty({ qty: 20, reorder_point: 4 }), 1, 'at least 1');
  assert.strictEqual(D.reorderQty({ qty: 0, reorder_point: 0 }), 1);
  assert.strictEqual(D.reorderQty({ qty: '', reorder_point: '' }), 1);
});

test('received parts top up the matching item by part number, or by name without one', () => {
  const items = [{ item_id: 'I-1', name: 'Motor', part_number: 'R-1', qty: 2, cost: 5 }, { item_id: 'I-2', name: 'Belt', part_number: '', qty: 1, cost: 3 }];
  assert.deepStrictEqual(D.stockFromPurchase({ item: 'Motor', part_number: 'r-1', qty: 3, unit_price: 9 }, items, ''), { id: 'I-1', patch: { qty: 5, cost: 9 } });
  assert.deepStrictEqual(D.stockFromPurchase({ item: 'belt', qty: 2 }, items, 'B-1'), { id: 'I-2', patch: { qty: 3, cost: 3, bin: 'B-1' } });
  assert.strictEqual(D.stockFromPurchase({ item: 'Motor', part_number: 'R-2', qty: 1 }, items, 'B').row.bin, 'B');
});

test('a pasted list: commas or tabs, header optional', () => {
  assert.deepStrictEqual(D.parseStockPaste('Zip ties, 100, A-1\n\nM5 screw,40\n'), { rows: [{ line: 1, name: 'Zip ties', qty: 100, bin: 'A-1', part_number: '' }, { line: 3, name: 'M5 screw', qty: 40, bin: '', part_number: '' }], errors: [] });
  const tabs = D.parseStockPaste('Bin\tQuantity\tItem\tPart number\nC-2\t4\tNEO motor\tREV-21-1650\r\nD-1\t2\t"Wheel, 4 in"\t');
  assert.deepStrictEqual(tabs.rows.map((r) => [r.name, r.qty, r.bin, r.part_number]), [['NEO motor', 4, 'C-2', 'REV-21-1650'], ['"Wheel, 4 in"', 2, 'D-1', '']], 'tabs keep commas and quotes as typed');
  assert.deepStrictEqual(D.parseStockPaste('"Wheel, 4 in", 2, "D ""1"""').rows[0], { line: 1, name: 'Wheel, 4 in', qty: 2, bin: 'D "1"', part_number: '' });
  assert.deepStrictEqual(D.parseStockPaste('name,qty\nTape').errors, [{ line: 2, text: 'Tape', error: 'No quantity' }]);
  assert.deepStrictEqual(D.parseStockPaste('Tape, 2.5\n, 3\nGlue, -1').errors.map((e) => [e.line, e.error]), [[1, 'Quantity is not a whole number'], [2, 'No name'], [3, 'Quantity is not a whole number']]);
  assert.deepStrictEqual(D.parseStockPaste('Tape, many').errors[0].error, 'Quantity is not a whole number');
  assert.deepStrictEqual(D.parseStockPaste(''), { rows: [], errors: [] });
  assert.strictEqual(D.parseStockPaste('qty,bin\n3,A').errors[0].error, 'No name', 'a header without a name column');
});

test('a paste adds to items you have, by part number or name, and adds up repeats', () => {
  const items = [{ item_id: 'I-1', name: 'NEO motor', part_number: 'REV-1', qty: 2, bin: '' }, { item_id: 'I-2', name: 'Zip ties', part_number: '', qty: 10, bin: 'A-1' }];
  const rows = [
    { name: 'Brushless motor', qty: 1, bin: 'C-2', part_number: 'rev-1' },
    { name: 'zip TIES', qty: 5, bin: 'Z-9', part_number: '' },
    { name: 'Tape', qty: 2, bin: '', part_number: '' },
    { name: 'tape', qty: 3, bin: 'E-1', part_number: 'T-1' },
    { name: 'NEO motor', qty: 4, bin: '', part_number: '' }
  ];
  assert.deepStrictEqual(D.planStockPaste(rows, items), {
    add: [{ name: 'Tape', qty: 5, bin: 'E-1', part_number: 'T-1' }],
    update: [{ item_id: 'I-1', name: 'NEO motor', from: 2, add: 5, to: 7, bin: 'C-2' }, { item_id: 'I-2', name: 'Zip ties', from: 10, add: 5, to: 15 }]
  });
});

test('battery log: the buttons, readings and the old action name', () => {
  assert.deepStrictEqual(D.BATTERY_BUTTONS.map((a) => D.BATTERY_ACTIONS[a]), ['Charging', 'Charged', 'In the robot', 'Used in a match', 'Retired']);
  assert.deepStrictEqual(D.validateBatteryLog({ action: 'used', match: ' Q14 ' }), { errors: {}, clean: { action: 'used', match: 'Q14', voltage: '', resistance: '', note: '' } });
  assert.ok(D.validateBatteryLog({ action: 'charged' }).errors.action, 'old rows only; new taps say charging');
  assert.ok(D.validateBatteryLog({ action: 'nap' }).errors.action);
  assert.ok(D.validateBatteryLog({ action: 'tested' }).errors.voltage, 'a reading needs a number');
  assert.deepStrictEqual(D.validateBatteryLog({ action: 'tested', resistance: '0.012' }).errors, {});
  assert.ok(D.validateBatteryLog({ action: 'ready', voltage: '127' }).errors.voltage);
  assert.ok(D.validateBatteryLog({ action: 'ready', resistance: '12' }).errors.resistance);
});

test('battery color comes from its status and last move; readings do not move it', () => {
  assert.deepStrictEqual(D.batteryState('retired', ['ready']), { key: 'retired', label: 'Retired', tone: 'retired' });
  assert.deepStrictEqual(D.batteryState('good', []), { key: 'unknown', label: 'Not logged', tone: '' });
  assert.deepStrictEqual(D.batteryState('good', ['charging', 'ready', 'tested']), { key: 'ready', label: 'Charged', tone: 'ok' });
  assert.deepStrictEqual(D.batteryState('good', ['ready', 'in_robot', 'used']), { key: 'used', label: 'Needs a charge', tone: 'bad' });
  assert.strictEqual(D.batteryState('practice', ['charged']).key, 'charging', 'old rows read as charging');
  assert.strictEqual(D.batteryState('good', ['in_robot', 'retired']).key, 'in_robot', 'brought back from retired');
  assert.strictEqual(D.batteryState('good', ['tested']).key, 'unknown');
});
