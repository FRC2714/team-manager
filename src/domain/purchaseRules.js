// Purchase requests and budget (CLAUDE.md section 10). Pure functions.

var PURCHASE_DEFAULT_VENDORS = ['REV', 'AndyMark', 'WCP', 'McMaster-Carr', 'DigiKey', 'Amazon', 'Other'];
var PURCHASE_DEFAULT_LINES = ['Robot', 'Spares', 'Tools', 'Outreach', 'Travel', 'Shop'];
var PURCHASE_PRIORITIES = ['blocking', 'this_week', 'nice_to_have'];
var PURCHASE_OPEN = ['submitted', 'lead_review', 'approved', 'in_cart', 'ordered'];
var PURCHASE_COMMITTED = ['approved', 'in_cart', 'ordered'];
var PURCHASE_SPENT = ['received', 'closed'];

function money(n) { return Math.round((Number(n) || 0) * 100) / 100; }

// Comma list from _config, or the default.
function configList(value, fallback) {
  var list = String(value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return list.length ? list : fallback.slice();
}

// Validates a new request. lists: {vendors, lines}. Returns {errors: {field: msg}, clean}.
function validatePurchase(input, lists) {
  var e = {}, c = {};
  var str = function (k, max) { return String(input[k] == null ? '' : input[k]).trim().slice(0, max || 500); };
  c.item = str('item', 200); if (!c.item) e.item = 'Say what to buy.';
  c.why = str('why', 1000); if (!c.why) e.why = 'Say why the team needs it.';
  c.vendor = str('vendor', 60); if (lists.vendors.indexOf(c.vendor) < 0) e.vendor = 'Pick a vendor.';
  c.link = str('link', 500); if (c.link && !/^https?:\/\/\S+$/i.test(c.link)) e.link = 'Paste a full web link starting with https://';
  c.part_number = str('part_number', 80);
  var qty = Number(input.qty); c.qty = qty;
  if (!(qty > 0) || Math.floor(qty) !== qty) e.qty = 'Quantity must be a whole number above 0.';
  var price = Number(String(input.unit_price).replace(/[$,]/g, '')); c.unit_price = money(price);
  if (!(price >= 0) || String(input.unit_price).trim() === '') e.unit_price = 'Enter the price for one.';
  var ship = String(input.shipping == null ? '' : input.shipping).trim() === '' ? 0 : Number(String(input.shipping).replace(/[$,]/g, ''));
  c.shipping = money(ship); if (!(ship >= 0)) e.shipping = 'Shipping must be 0 or more.';
  c.total = money(c.qty * c.unit_price + c.shipping);
  c.budget_line = str('budget_line', 60); if (lists.lines.indexOf(c.budget_line) < 0) e.budget_line = 'Pick a budget line.';
  c.priority = str('priority', 20); if (PURCHASE_PRIORITIES.indexOf(c.priority) < 0) e.priority = 'Pick a priority.';
  c.need_by = str('need_by', 10); if (c.need_by && !/^\d{4}-\d{2}-\d{2}$/.test(c.need_by)) e.need_by = 'Use a date.';
  c.subteam = str('subteam', 60);
  return { errors: e, clean: c };
}

function normPart_(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }

// Open requests with the same part number (to warn about duplicates).
function duplicateOpen(purchases, partNumber, excludeId) {
  var key = normPart_(partNumber);
  if (!key) return [];
  return purchases.filter(function (p) {
    return p.req_id !== excludeId && PURCHASE_OPEN.indexOf(p.status) >= 0 && normPart_(p.part_number) === key;
  });
}

// Status changes. roles: who may do it ('requester' = the person who asked). needs: required fields.
var PURCHASE_ACTIONS = {
  lead_review: { from: ['submitted'], to: 'lead_review', roles: ['student_lead', 'mentor', 'manager', 'admin'] },
  approve: { from: ['submitted', 'lead_review'], to: 'approved', roles: ['manager', 'admin'] },
  reject: { from: ['submitted', 'lead_review', 'approved', 'in_cart'], to: 'rejected', roles: ['manager', 'admin'], needs: ['reason'] },
  cancel: { from: ['submitted', 'lead_review', 'approved', 'in_cart'], to: 'cancelled', roles: ['requester', 'manager', 'admin'] },
  cart: { from: ['approved'], to: 'in_cart', roles: ['manager', 'admin'] },
  uncart: { from: ['in_cart'], to: 'approved', roles: ['manager', 'admin'] },
  order: { from: ['approved', 'in_cart'], to: 'ordered', roles: ['manager', 'admin'], needs: ['order_number', 'order_date', 'card_holder_id', 'total'] },
  receive: { from: ['ordered'], to: 'received', roles: ['student', 'student_lead', 'mentor', 'manager', 'admin'] },
  close: { from: ['received'], to: 'closed', roles: ['manager', 'admin'], needs: ['receipt_link'] }
};

// Can this person take this action on this request? access: {person_id, roles}. Returns '' or the reason not.
function purchaseActionBlocked(action, p, access) {
  var a = PURCHASE_ACTIONS[action];
  if (!a) return 'Unknown action.';
  if (a.from.indexOf(p.status) < 0) return 'This request is ' + String(p.status).replace(/_/g, ' ') + ', so that cannot be done now.';
  var ok = a.roles.some(function (r) { return r === 'requester' ? p.requester_id === access.person_id : access.roles.indexOf(r) >= 0; });
  if (!ok) return 'You do not have permission to do that.';
  if (access.mentorViewOnly && access.roles.indexOf('manager') < 0 && access.roles.indexOf('admin') < 0 && action !== 'cancel') return 'Your access is view-only until your screening is renewed.';
  return '';
}

// Applies an action. fields: values the person entered. Returns {errors, patch, comment} (patch empty if errors).
function planPurchaseAction(action, p, access, fields, now) {
  fields = fields || {};
  var blocked = purchaseActionBlocked(action, p, access);
  if (blocked) return { errors: { _: blocked }, patch: {} };
  var a = PURCHASE_ACTIONS[action], e = {};
  (a.needs || []).forEach(function (k) { if (String(fields[k] == null ? '' : fields[k]).trim() === '') e[k] = 'Required.'; });
  if (fields.total != null && String(fields.total).trim() !== '' && !(Number(String(fields.total).replace(/[$,]/g, '')) >= 0)) e.total = 'Enter the amount charged.';
  if (fields.order_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(fields.order_date))) e.order_date = 'Use a date.';
  if (Object.keys(e).length) return { errors: e, patch: {} };
  var patch = { status: a.to };
  if (action === 'approve') { patch.approver_id = access.person_id; patch.approved_at = now; }
  if (action === 'order') {
    patch.order_number = String(fields.order_number).trim(); patch.order_date = String(fields.order_date);
    patch.card_holder_id = String(fields.card_holder_id); patch.total = money(String(fields.total).replace(/[$,]/g, ''));
    if (fields.tracking) patch.tracking = String(fields.tracking).trim();
  }
  if (action === 'receive') patch.received_date = now;
  if (action === 'close') patch.receipt_link = String(fields.receipt_link);
  var comment = fields.reason ? String(fields.reason).trim().slice(0, 1000) : '';
  return { errors: {}, patch: patch, comment: comment };
}

// Comments live as a JSON list on the request.
function addComment(json, by, at, text) {
  var list = [];
  try { list = JSON.parse(json || '[]'); } catch (e) { list = []; }
  if (String(text || '').trim()) list.push({ by: by, at: at, text: String(text).trim().slice(0, 1000) });
  return JSON.stringify(list);
}

// Season of a date: July 1 to June 30, named by the year it ends (2026-07-01 -> '2027').
function seasonOf(ymd) {
  var y = Number(String(ymd).slice(0, 4)), m = Number(String(ymd).slice(5, 7));
  return String(m >= 7 ? y + 1 : y);
}

// Budget per line for a season. budget: Budget rows. purchases: Purchases rows with created ymd in p._ymd.
// Returns [{line, allocated, committed, spent, remaining, pct, warn, over, owner_id, budget_id}].
function budgetSummary(budget, purchases, lines, season) {
  var out = {};
  lines.forEach(function (l) { out[l] = { line: l, allocated: 0, committed: 0, spent: 0, owner_id: '', budget_id: '' }; });
  budget.forEach(function (b) {
    if (String(b.season) !== String(season)) return;
    var r = out[b.line] = out[b.line] || { line: b.line, allocated: 0, committed: 0, spent: 0 };
    r.allocated = money(b.allocated); r.owner_id = b.owner_id || ''; r.budget_id = b.budget_id || '';
  });
  purchases.forEach(function (p) {
    if (seasonOf(p._ymd) !== String(season)) return;
    var r = out[p.budget_line]; if (!r) return;
    if (PURCHASE_COMMITTED.indexOf(p.status) >= 0) r.committed = money(r.committed + money(p.total));
    if (PURCHASE_SPENT.indexOf(p.status) >= 0) r.spent = money(r.spent + money(p.total));
  });
  return Object.keys(out).map(function (k) {
    var r = out[k], used = money(r.committed + r.spent);
    r.remaining = money(r.allocated - used);
    r.pct = r.allocated > 0 ? Math.round(used / r.allocated * 100) : (used > 0 ? 100 : 0);
    r.warn = r.allocated > 0 ? used >= 0.8 * r.allocated : used > 0;
    r.over = used > r.allocated;
    return r;
  });
}

// Would approving this request push its line past 80 percent or over? Returns '' or a warning.
function approvalWarning(p, summary) {
  var r = summary.filter(function (s) { return s.line === p.budget_line; })[0];
  if (!r) return 'No budget line "' + p.budget_line + '" this season.';
  var after = money(r.committed + r.spent + money(p.total));
  if (r.allocated <= 0) return 'The ' + p.budget_line + ' line has no money allocated this season.';
  if (after > r.allocated) return 'Approving puts ' + p.budget_line + ' over budget by $' + money(after - r.allocated).toFixed(2) + '.';
  if (after >= 0.8 * r.allocated) return 'Approving brings ' + p.budget_line + ' to ' + Math.round(after / r.allocated * 100) + ' percent of its budget.';
  return '';
}

// Approved and in-cart requests grouped by vendor for ordering day.
function vendorGroups(purchases) {
  var g = {};
  purchases.forEach(function (p) {
    if (p.status !== 'approved' && p.status !== 'in_cart') return;
    var v = g[p.vendor] = g[p.vendor] || { vendor: p.vendor, items: [], subtotal: 0 };
    v.items.push(p); v.subtotal = money(v.subtotal + money(p.total));
  });
  return Object.keys(g).sort().map(function (k) { return g[k]; });
}

// Daily follow-up: approvals waiting more than 2 days; orders not received 10 days after ordering.
// p._submittedYmd and p.order_date are YYYY-MM-DD; today is YYYY-MM-DD.
function purchaseFollowUps(purchases, today) {
  var days = function (a) { return a ? ymdDiffDays(String(a).slice(0, 10), today) : 0; };
  return {
    waiting: purchases.filter(function (p) { return (p.status === 'submitted' || p.status === 'lead_review') && days(p._submittedYmd) > 2; }),
    late: purchases.filter(function (p) { return p.status === 'ordered' && days(p.order_date) > 10; })
  };
}

// CSV for the treasurer. rows: Purchases rows; names: {person_id: name}.
function purchasesCsv(rows, names) {
  var cols = ['req_id', 'status', 'item', 'vendor', 'part_number', 'qty', 'unit_price', 'shipping', 'total', 'budget_line', 'subteam', 'requester', 'approver', 'approved_at', 'card_holder', 'order_number', 'order_date', 'received_date', 'receipt_link'];
  var q = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  var nm = function (id) { return names[id] || id || ''; };
  return [cols.join(',')].concat(rows.map(function (p) {
    var r = Object.assign({}, p, { requester: nm(p.requester_id), approver: nm(p.approver_id), card_holder: nm(p.card_holder_id) });
    return cols.map(function (c) { return q(r[c]); }).join(',');
  })).join('\n');
}

if (typeof module !== 'undefined') module.exports = { PURCHASE_DEFAULT_VENDORS, PURCHASE_DEFAULT_LINES, PURCHASE_PRIORITIES, PURCHASE_OPEN, PURCHASE_ACTIONS, money, configList, validatePurchase, duplicateOpen, purchaseActionBlocked, planPurchaseAction, addComment, seasonOf, budgetSummary, approvalWarning, vendorGroups, purchaseFollowUps, purchasesCsv };
