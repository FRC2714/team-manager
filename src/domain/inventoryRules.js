// Stock, batteries and the pit log (CLAUDE.md section 14, Phase 3). Pure.

var BATTERY_STATUS = ['good', 'practice', 'retired'];
var BATTERY_ACTIONS = { charged: 'On the charger', ready: 'Ready', in_robot: 'In the robot', used: 'Came off the robot', tested: 'Tested' };

function invNum_(v) { var s = String(v == null ? '' : v).trim(); return s === '' ? 0 : Number(s); }

function validateItem(i) {
  var e = {}, c = { name: String(i.name || '').trim().slice(0, 120), vendor: String(i.vendor || '').trim(), part_number: String(i.part_number || '').trim(), bin: String(i.bin || '').trim(),
    qty: invNum_(i.qty), reorder_point: invNum_(i.reorder_point), cost: invNum_(String(i.cost == null ? '' : i.cost).replace(/[$,]/g, '')) };
  if (!c.name) e.name = 'Name the part.';
  ['qty', 'reorder_point', 'cost'].forEach(function (k) { if (!(c[k] >= 0)) e[k] = 'Enter 0 or more.'; });
  return { errors: e, clean: c };
}

// Low only when someone set a reorder point.
function isLowStock(i) { return Number(i.reorder_point) > 0 && Number(i.qty) <= Number(i.reorder_point); }

// Received purchase -> stock. Adds to the item with the same part number (or same name when there is none).
// Returns {id, patch} for an existing item or {row} for a new one.
function stockFromPurchase(p, items, bin) {
  var key = function (s) { return String(s || '').trim().toLowerCase(); };
  var hit = items.filter(function (i) { return key(p.part_number) ? key(i.part_number) === key(p.part_number) : key(i.name) === key(p.item); })[0];
  var qty = Number(p.qty) || 1;
  if (hit) return { id: hit.item_id, patch: Object.assign({ qty: (Number(hit.qty) || 0) + qty, cost: Number(p.unit_price) || hit.cost }, bin ? { bin: bin } : {}) };
  return { row: { name: p.item, vendor: p.vendor, part_number: p.part_number, bin: bin || '', qty: qty, reorder_point: 0, cost: Number(p.unit_price) || 0 } };
}

// input: {action, match, voltage, resistance, note}
function validateBatteryLog(i) {
  var e = {}, v = String(i.voltage == null ? '' : i.voltage).trim(), r = String(i.resistance == null ? '' : i.resistance).trim();
  if (!BATTERY_ACTIONS[i.action]) e.action = 'Choose what happened.';
  if (v && !(Number(v) > 0 && Number(v) < 20)) e.voltage = 'Enter volts, like 12.7.';
  if (r && !(Number(r) > 0 && Number(r) < 1)) e.resistance = 'Enter ohms, like 0.015.';
  return { errors: e, clean: { action: i.action, match: String(i.match || '').trim().slice(0, 20), voltage: v ? Number(v) : '', resistance: r ? Number(r) : '', note: String(i.note || '').trim().slice(0, 300) } };
}

if (typeof module !== 'undefined') module.exports = { BATTERY_STATUS, BATTERY_ACTIONS, validateItem, isLowStock, stockFromPurchase, validateBatteryLog };
