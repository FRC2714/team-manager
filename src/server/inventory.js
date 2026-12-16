// Inventory, batteries and the pit log (docs/inventory.md). Anyone who builds can use them; leads and staff edit items.

var INV_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];
var INV_EDIT_ = ['student_lead', 'mentor', 'manager', 'admin'];
function inv_canRemove_(access) { return isManager(access) || (hasRole(access, 'mentor') && !access.mentorViewOnly); }
function inv_canEdit_(access) { return isManager(access) || hasRole(access, 'student_lead') || (hasRole(access, 'mentor') && !access.mentorViewOnly); }

function inv_view_(i) {
  return { item_id: i.item_id, name: i.name, vendor: i.vendor, part_number: i.part_number, bin: i.bin, qty: Number(i.qty) || 0, reorder_point: Number(i.reorder_point) || 0, cost: money(i.cost), low: isLowStock(i), order_qty: reorderQty(i) };
}

function api_inventory(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, INV_ROLES_);
    return { canEdit: inv_canEdit_(access), canRemove: inv_canRemove_(access), vendors: pur_lists_().vendors, items: db_all('Inventory').map(inv_view_).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }) };
  });
}

// New item: only the name is required (the count defaults to 0). Existing item: only the fields sent change,
// and never the count (that goes through api_itemAdjust). Returns {item} or {errors}.
function api_itemSave(sessionId, itemId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_EDIT_), out;
    if (!itemId) {
      var v = validateItem(input || {});
      if (Object.keys(v.errors).length) return { errors: v.errors };
      v.clean.qty = Math.round(v.clean.qty);
      db_withLock(function () { out = db_insert('Inventory', v.clean, access.email); });
      return { item: inv_view_(out) };
    }
    var p = itemPatch(input || {});
    if (Object.keys(p.errors).length) return { errors: p.errors };
    db_withLock(function () {
      if (!db_get('Inventory', itemId)) throw new Error('USER: That item was removed.');
      out = db_update('Inventory', itemId, p.patch, access.email);
    });
    return { item: inv_view_(out) };
  });
}

// Paste a list. preview: true only reports what would happen. Both read the stock list fresh, so the
// saved result matches the list at the moment of saving.
function api_itemPaste(sessionId, text, preview) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_EDIT_), parsed = parseStockPaste(String(text || '').slice(0, 100000)), plan;
    if (parsed.rows.length > 500) throw new Error('USER: Paste 500 rows or fewer at a time.');
    if (preview) return { add: (plan = planStockPaste(parsed.rows, db_all('Inventory'))).add, update: plan.update, errors: parsed.errors };
    if (!parsed.rows.length) throw new Error('USER: Nothing to add.');
    db_withLock(function () {
      plan = planStockPaste(parsed.rows, db_all('Inventory'));
      db_insertMany('Inventory', plan.add.map(function (a) { return { name: a.name, vendor: '', part_number: a.part_number, bin: a.bin, qty: a.qty, reorder_point: 0, cost: 0 }; }), access.email);
      plan.update.forEach(function (u) {
        var cur = db_get('Inventory', u.item_id);
        db_update('Inventory', u.item_id, Object.assign({ qty: (Number(cur.qty) || 0) + u.add }, u.bin ? { bin: u.bin } : {}), access.email);
      });
    });
    return { added: plan.add.length, updated: plan.update.length };
  });
}

// Took some or put some back: a change, never a new total, so two people counting at once both count.
// The count never goes below zero.
function api_itemAdjust(sessionId, itemId, delta) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_), qty;
    delta = Math.round(Number(delta));
    if (!delta || Math.abs(delta) > 10000) throw new Error('USER: Enter a whole number.');
    db_withLock(function () {
      var i = db_get('Inventory', itemId);
      if (!i) throw new Error('USER: That item was removed.');
      qty = Math.max(0, (Number(i.qty) || 0) + delta);
      db_update('Inventory', itemId, { qty: qty }, access.email);
    });
    return { qty: qty };
  });
}

function api_itemRemove(sessionId, itemId) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['mentor', 'manager', 'admin']);
    db_withLock(function () { db_deleteWhere('Inventory', function (r) { return r.item_id === itemId; }, access.email); });
    return {};
  });
}

// From api_purchaseAction when someone marks an order received and asks for it to be stocked. Already under the lock.
function inv_addPurchase_(p, bin, actor) {
  var plan = stockFromPurchase(p, db_all('Inventory'), String(bin || '').trim());
  if (plan.id) db_update('Inventory', plan.id, plan.patch, actor); else db_insert('Inventory', plan.row, actor);
}

// ---------- Pit: batteries and issues ----------

function inv_when_(v) { return v ? formatAt(new Date(v), TEAM_TZ) : ''; }

function api_pit(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, INV_ROLES_), names = pur_names_(), logs = {};
    db_all('BatteryLog').forEach(function (l) { (logs[l.battery_id] = logs[l.battery_id] || []).push(l); });
    return {
      canEdit: inv_canEdit_(access), actions: BATTERY_ACTIONS, buttons: BATTERY_BUTTONS,
      batteries: db_all('Batteries').map(function (b) {
        var all = logs[b.battery_id] || [], l = all.slice(-6).reverse().map(function (x) {
          return { at: inv_when_(x.at), action: x.action, match: x.match, voltage: x.voltage, resistance: x.resistance, note: x.note, by: names[x.person_id] || '' };
        });
        var state = batteryState(b.status, all.map(function (x) { return x.action; }));
        return { battery_id: b.battery_id, label: b.label, year: b.year, status: b.status, notes: b.notes, state: state, last: l[0] || null, log: l };
      }).sort(function (a, b) { return (a.status === 'retired') - (b.status === 'retired') || String(a.label).localeCompare(String(b.label), undefined, { numeric: true }); }),
      issues: db_all('PitLog').slice(-100).reverse().map(function (x) {
        return { pit_id: x.pit_id, at: inv_when_(x.at), match: x.match, issue: x.issue, fix: x.fix, status: x.status, by: names[x.person_id] || '', fixed_by: names[x.fixed_by] || '', fixed_at: inv_when_(x.fixed_at) };
      })
    };
  });
}

function api_batterySave(sessionId, batteryId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_EDIT_), label = String(input && input.label || '').trim().slice(0, 40);
    if (!label) return { errors: { label: 'Name the battery.' } };
    var row = { label: label, year: String(input.year || '').trim(), status: BATTERY_STATUS.indexOf(input.status) >= 0 ? input.status : 'good', notes: String(input.notes || '').trim().slice(0, 300) };
    db_withLock(function () { if (batteryId) db_update('Batteries', batteryId, row, access.email); else db_insert('Batteries', row, access.email); });
    return {};
  });
}

// One tap on the Pit page: charging, charged, in the robot, used in a match, or a reading. Retiring a
// battery also sets its status, so only leads and staff may do it.
function api_batteryLog(sessionId, batteryId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_), v = validateBatteryLog(input || {});
    if (Object.keys(v.errors).length) return { errors: v.errors };
    if (v.clean.action === 'retired' && !inv_canEdit_(access)) throw new Error('FORBIDDEN');
    db_withLock(function () {
      var b = db_get('Batteries', batteryId);
      if (!b) throw new Error('USER: That battery was removed.');
      if (b.status === 'retired') throw new Error('USER: That battery is retired.');
      db_insert('BatteryLog', Object.assign({ battery_id: batteryId, at: new Date(), person_id: access.person_id }, v.clean), access.email);
      if (v.clean.action === 'retired') db_update('Batteries', batteryId, { status: 'retired' }, access.email);
    });
    return {};
  });
}

function api_pitAdd(sessionId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_), issue = String(input && input.issue || '').trim().slice(0, 500);
    if (!issue) return { errors: { issue: 'Say what is wrong.' } };
    db_withLock(function () { db_insert('PitLog', { at: new Date(), match: String(input.match || '').trim().slice(0, 20), issue: issue, status: 'open', person_id: access.person_id }, access.email); });
    return {};
  });
}

// One tap. The note on what was done is optional.
function api_pitFix(sessionId, pitId, fix) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_);
    fix = String(fix || '').trim().slice(0, 500);
    db_withLock(function () {
      var x = db_get('PitLog', pitId);
      if (!x) throw new Error('USER: That issue was removed.');
      if (x.status === 'fixed') throw new Error('USER: Someone already marked that fixed.');
      db_update('PitLog', pitId, { status: 'fixed', fix: fix, fixed_by: access.person_id, fixed_at: new Date() }, access.email);
    });
    return {};
  });
}
