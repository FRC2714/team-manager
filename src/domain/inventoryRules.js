// Stock, batteries and the pit log (docs/inventory.md). Pure.

var BATTERY_STATUS = ['good', 'practice', 'retired'];
// What happened to a battery. The first five are the big buttons on the Pit page, in order.
// 'tested' is a reading on its own. 'charged' is the old name for 'charging' (rows logged before Dec 2026).
var BATTERY_ACTIONS = { charging: 'Charging', ready: 'Charged', in_robot: 'In the robot', used: 'Used in a match', retired: 'Retired', tested: 'Reading', charged: 'Charging' };
var BATTERY_BUTTONS = ['charging', 'ready', 'in_robot', 'used', 'retired'];
var ITEM_TEXT_FIELDS_ = ['name', 'vendor', 'part_number', 'bin'];
var ITEM_NUM_FIELDS_ = ['reorder_point', 'cost'];

function invNum_(v) { var s = String(v == null ? '' : v).trim(); return s === '' ? 0 : Number(s); }
function invKey_(s) { return String(s == null ? '' : s).trim().toLowerCase(); }

function validateItem(i) {
  var e = {}, c = { name: String(i.name || '').trim().slice(0, 120), vendor: String(i.vendor || '').trim(), part_number: String(i.part_number || '').trim(), bin: String(i.bin || '').trim(),
    qty: invNum_(i.qty), reorder_point: invNum_(i.reorder_point), cost: invNum_(String(i.cost == null ? '' : i.cost).replace(/[$,]/g, '')) };
  if (!c.name) e.name = 'Name the part.';
  ['qty', 'reorder_point', 'cost'].forEach(function (k) { if (!(c[k] >= 0)) e[k] = 'Enter 0 or more.'; });
  return { errors: e, clean: c };
}

// An edit of an existing item from the list. Only the fields sent are changed, and never the count:
// counts change only by + and - (api_itemAdjust), so an edit cannot undo someone else's count change.
function itemPatch(input) {
  var keys = Object.keys(input || {}).filter(function (k) { return ITEM_TEXT_FIELDS_.indexOf(k) >= 0 || ITEM_NUM_FIELDS_.indexOf(k) >= 0; });
  var v = validateItem(Object.assign({ name: 'x' }, input)), patch = {}, errors = {};
  keys.forEach(function (k) { if (v.errors[k]) errors[k] = v.errors[k]; else patch[k] = v.clean[k]; });
  return { errors: errors, patch: Object.keys(errors).length ? {} : patch };
}

// Low only when someone set a reorder point.
function isLowStock(i) { return Number(i.reorder_point) > 0 && Number(i.qty) <= Number(i.reorder_point); }

// How many to order when someone says an item is running low: enough to get back to twice the
// reorder point, at least 1. With no reorder point, 1.
function reorderQty(i) {
  var rp = Number(i.reorder_point) || 0, qty = Number(i.qty) || 0;
  return rp > 0 ? Math.max(1, 2 * rp - qty) : 1;
}

// Received purchase -> stock. Adds to the item with the same part number (or same name when there is none).
// Returns {id, patch} for an existing item or {row} for a new one.
function stockFromPurchase(p, items, bin) {
  var hit = items.filter(function (i) { return invKey_(p.part_number) ? invKey_(i.part_number) === invKey_(p.part_number) : invKey_(i.name) === invKey_(p.item); })[0];
  var qty = Number(p.qty) || 1;
  if (hit) return { id: hit.item_id, patch: Object.assign({ qty: (Number(hit.qty) || 0) + qty, cost: Number(p.unit_price) || hit.cost }, bin ? { bin: bin } : {}) };
  return { row: { name: p.item, vendor: p.vendor, part_number: p.part_number, bin: bin || '', qty: qty, reorder_point: 0, cost: Number(p.unit_price) || 0 } };
}

// ---------- Paste a list ----------

// Splits one line on tabs, or on commas when there are no tabs. Commas inside "quotes" stay.
function splitPasteLine_(line, tab) {
  if (tab) return line.split('\t').map(function (s) { return s.trim(); });
  var out = [], cur = '', q = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line.charAt(i);
    if (ch === '"') { if (q && line.charAt(i + 1) === '"') { cur += '"'; i++; } else q = !q; } else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

var PASTE_HEADERS_ = { name: /^(name|item|part|part name|description|what)$/, qty: /^(qty|quantity|count|how many|amount|#)$/, bin: /^(bin|location|shelf|where|drawer)$/, part_number: /^(part number|part_number|part #|part no\.?|pn|sku)$/ };

// Rows typed or copied from a spreadsheet: name, quantity, bin (tab or comma separated).
// A header row is optional; when there is one, its names pick the columns and may add a part number column.
// Returns {rows: [{line, name, qty, bin, part_number}], errors: [{line, text, error}]}.
function parseStockPaste(text) {
  var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(function (l, n) { return { n: n + 1, text: l }; }).filter(function (l) { return l.text.trim(); });
  var tab = lines.some(function (l) { return l.text.indexOf('\t') >= 0; });
  var cols = { name: 0, qty: 1, bin: 2, part_number: -1 }, rows = [], errors = [];
  if (lines.length) {
    var head = splitPasteLine_(lines[0].text, tab).map(invKey_), found = {};
    Object.keys(PASTE_HEADERS_).forEach(function (k) { head.forEach(function (h, i) { if (!(k in found) && PASTE_HEADERS_[k].test(h)) found[k] = i; }); });
    if ('name' in found || 'qty' in found) {
      cols = { name: 'name' in found ? found.name : -1, qty: 'qty' in found ? found.qty : -1, bin: 'bin' in found ? found.bin : -1, part_number: 'part_number' in found ? found.part_number : -1 };
      lines.shift();
    }
  }
  var at = function (cells, i) { return i >= 0 && i < cells.length ? cells[i] : ''; };
  lines.forEach(function (l) {
    var cells = splitPasteLine_(l.text, tab), name = at(cells, cols.name).slice(0, 120), q = at(cells, cols.qty), qty = Number(q);
    if (!name) return errors.push({ line: l.n, text: l.text.trim(), error: 'No name' });
    if (q === '' || !(qty >= 0) || Math.round(qty) !== qty) return errors.push({ line: l.n, text: l.text.trim(), error: q === '' ? 'No quantity' : 'Quantity is not a whole number' });
    rows.push({ line: l.n, name: name, qty: qty, bin: at(cells, cols.bin).slice(0, 60), part_number: at(cells, cols.part_number).slice(0, 60) });
  });
  return { rows: rows, errors: errors };
}

// What a paste does to the stock list. An existing item with the same part number, or the same name
// (case ignored), gets the quantity added; it gets the bin only if it had none. Repeats in the paste add up.
// Returns {add: [{name, qty, bin, part_number}], update: [{item_id, name, from, add, to, bin?}]}.
function planStockPaste(rows, items) {
  var add = [], update = [], byId = {};
  var match = function (r, list) {
    return list.filter(function (i) { return (invKey_(r.part_number) && invKey_(i.part_number) === invKey_(r.part_number)) || invKey_(i.name) === invKey_(r.name); })[0];
  };
  rows.forEach(function (r) {
    var hit = match(r, items);
    if (hit) {
      var u = byId[hit.item_id];
      if (!u) { u = byId[hit.item_id] = { item_id: hit.item_id, name: hit.name, from: Number(hit.qty) || 0, add: 0, to: 0 }; update.push(u); }
      u.add += r.qty; u.to = u.from + u.add;
      if (r.bin && !String(hit.bin || '').trim() && !u.bin) u.bin = r.bin;
      return;
    }
    var same = match(r, add);
    if (same) { same.qty += r.qty; if (!same.bin) same.bin = r.bin; if (!same.part_number) same.part_number = r.part_number; return; }
    add.push({ name: r.name, qty: r.qty, bin: r.bin, part_number: r.part_number });
  });
  return { add: add, update: update };
}

// ---------- Batteries ----------

// input: {action, match, voltage, resistance, note}
function validateBatteryLog(i) {
  var e = {}, v = String(i.voltage == null ? '' : i.voltage).trim(), r = String(i.resistance == null ? '' : i.resistance).trim();
  if (!BATTERY_ACTIONS[i.action] || i.action === 'charged') e.action = 'Choose what happened.';
  if (v && !(Number(v) > 0 && Number(v) < 20)) e.voltage = 'Enter volts, like 12.7.';
  if (r && !(Number(r) > 0 && Number(r) < 1)) e.resistance = 'Enter ohms, like 0.015.';
  if (i.action === 'tested' && !v && !r) e.voltage = 'Enter the volts or the resistance.';
  return { errors: e, clean: { action: i.action, match: String(i.match || '').trim().slice(0, 20), voltage: v ? Number(v) : '', resistance: r ? Number(r) : '', note: String(i.note || '').trim().slice(0, 300) } };
}

// Where a battery is now, for the color on its tile. status: the Batteries row status; actions: its log
// actions, oldest first. A reading ('tested') does not move it. Returns {key, label, tone}.
function batteryState(status, actions) {
  if (status === 'retired') return { key: 'retired', label: 'Retired', tone: 'retired' };
  var last = (actions || []).filter(function (a) { return a && a !== 'tested' && a !== 'retired'; }).pop();
  if (last === 'charged') last = 'charging';
  var tones = { charging: 'warn', ready: 'ok', in_robot: 'info', used: 'bad' };
  if (!tones[last]) return { key: 'unknown', label: 'Not logged', tone: '' };
  return { key: last, label: last === 'used' ? 'Needs a charge' : BATTERY_ACTIONS[last], tone: tones[last] };
}

if (typeof module !== 'undefined') module.exports = { BATTERY_STATUS, BATTERY_ACTIONS, BATTERY_BUTTONS, validateItem, itemPatch, isLowStock, reorderQty, stockFromPurchase, parseStockPaste, planStockPaste, validateBatteryLog, batteryState };
