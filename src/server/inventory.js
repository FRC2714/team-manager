// Inventory, batteries and the pit log (docs/inventory.md). Anyone who builds can use them; leads and staff edit items.

var INV_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];
var INV_EDIT_ = ['student_lead', 'mentor', 'manager', 'admin'];
function inv_canEdit_(access) { return isManager(access) || hasRole(access, 'student_lead') || (hasRole(access, 'mentor') && !access.mentorViewOnly); }

function api_inventory(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, INV_ROLES_);
    return { canEdit: inv_canEdit_(access), vendors: pur_lists_().vendors, items: db_all('Inventory').map(function (i) {
      return { item_id: i.item_id, name: i.name, vendor: i.vendor, part_number: i.part_number, bin: i.bin, qty: Number(i.qty) || 0, reorder_point: Number(i.reorder_point) || 0, cost: money(i.cost), low: isLowStock(i) };
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }) };
  });
}

function api_itemSave(sessionId, itemId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_EDIT_), v = validateItem(input || {});
    if (Object.keys(v.errors).length) return { errors: v.errors };
    db_withLock(function () { if (itemId) db_update('Inventory', itemId, v.clean, access.email); else db_insert('Inventory', v.clean, access.email); });
    return {};
  });
}

// Took some or put some back. The count never goes below zero.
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
      canEdit: inv_canEdit_(access), actions: BATTERY_ACTIONS,
      batteries: db_all('Batteries').map(function (b) {
        var l = (logs[b.battery_id] || []).slice(-6).reverse().map(function (x) {
          return { at: inv_when_(x.at), action: x.action, match: x.match, voltage: x.voltage, resistance: x.resistance, note: x.note, by: names[x.person_id] || '' };
        });
        return { battery_id: b.battery_id, label: b.label, year: b.year, status: b.status, notes: b.notes, last: l[0] || null, log: l };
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

function api_batteryLog(sessionId, batteryId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_), v = validateBatteryLog(input || {});
    if (Object.keys(v.errors).length) return { errors: v.errors };
    db_withLock(function () {
      if (!db_get('Batteries', batteryId)) throw new Error('USER: That battery was removed.');
      db_insert('BatteryLog', Object.assign({ battery_id: batteryId, at: new Date(), person_id: access.person_id }, v.clean), access.email);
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

function api_pitFix(sessionId, pitId, fix) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, INV_ROLES_);
    fix = String(fix || '').trim().slice(0, 500);
    if (!fix) throw new Error('USER: Say what you did.');
    db_withLock(function () { db_update('PitLog', pitId, { status: 'fixed', fix: fix, fixed_by: access.person_id, fixed_at: new Date() }, access.email); });
    return {};
  });
}
