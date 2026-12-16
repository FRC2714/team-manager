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

// ---------- New requests: one list, many lines ----------

// Link host -> vendor. A host matches itself and its subdomains (www.revrobotics.com).
var PURCHASE_VENDOR_HOSTS = {
  'revrobotics.com': 'REV', 'andymark.com': 'AndyMark', 'wcproducts.com': 'WCP', 'mcmaster.com': 'McMaster-Carr',
  'digikey.com': 'DigiKey', 'amazon.com': 'Amazon', 'a.co': 'Amazon', 'amzn.to': 'Amazon'
};
var PURCHASE_MAX_LINES = 50;

function purNum_(v) { return Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')); }

// Full https link from what was typed: 'revrobotics.com/x' -> 'https://revrobotics.com/x'. '' when it is not a link.
function purchaseLink(s) {
  s = String(s || '').trim();
  if (!s) return '';
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) return 'https://' + s;
  return '';
}

function purHost_(link) {
  var m = /^https?:\/\/([^\/?#:]+)/i.exec(purchaseLink(link));
  return m ? m[1].toLowerCase() : '';
}

// Vendor from a link's domain; 'Other' for unknown sites and '' when there is no link.
function purchaseVendorFromLink(link) {
  var host = purHost_(link);
  if (!host) return '';
  var hit = Object.keys(PURCHASE_VENDOR_HOSTS).filter(function (h) { return host === h || host.slice(-h.length - 1) === '.' + h; })[0];
  return hit ? PURCHASE_VENDOR_HOSTS[hit] : 'Other';
}

// Part number when the link shows one: REV-21-1652, am-1234, WCP-0123. '' otherwise.
function purchasePartFromLink(link) {
  var m = /\b(rev-\d{2}-\d{4}(?:-[a-z0-9]+)?|am-\d{3,5}[a-z]?|wcp-\d{4})\b/i.exec(purchaseLink(link));
  return m ? m[1].toUpperCase() : '';
}

// A readable name from a link when no item name was typed: the longest path part with words in it.
var PUR_STOP_SEGMENTS_ = ['dp', 'gp', 'product', 'products', 'p', 'item', 'items', 'en-us', 'shop', 'catalog', 'd', 'ref'];
function purchaseItemFromLink(link, vendor) {
  var url = purchaseLink(link);
  if (!url) return '';
  var path = url.replace(/^https?:\/\/[^\/]+/i, '').split(/[?#]/)[0];
  var parts = path.split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } })
    .filter(function (x) { return x && /[a-z]{3,}/i.test(x) && PUR_STOP_SEGMENTS_.indexOf(x.toLowerCase()) < 0 && !/\.(html?|aspx?|php)$/i.test(x); });
  var best = parts.sort(function (a, b) { return b.length - a.length; })[0];
  if (!best) return (vendor && vendor !== 'Other' ? vendor : purHost_(url).replace(/^www\./, '')) + ' part';
  // Part numbers keep their dashes; product names get spaces.
  if (!/^[a-z]{1,4}-[\d-]+[a-z0-9-]*$/i.test(best)) best = best.replace(/[-_+]+/g, ' ').trim();
  return best.slice(0, 200);
}

// Budget line a subteam usually spends from. A line named like the subteam wins; business and outreach
// style subteams go to Outreach; everything else to Robot (or the first line when there is no Robot line).
function purchaseLineForSubteam(subteam, lines) {
  var s = String(subteam || '').trim().toLowerCase();
  var named = lines.filter(function (l) { return l.toLowerCase() === s; })[0];
  if (s && named) return named;
  if (/business|outreach|media|marketing|award/.test(s) && lines.indexOf('Outreach') >= 0) return 'Outreach';
  return lines.indexOf('Robot') >= 0 ? 'Robot' : (lines[0] || '');
}

// Header cell -> line field, for rows copied from a spreadsheet or BOM.
function purPasteHeader_(cell) {
  var c = String(cell || '').trim().toLowerCase();
  if (!c) return '';
  if (/link|url|website/.test(c)) return 'link';
  if (/^(qty|quantity|count|#|needed|number needed|amount needed)$/.test(c) || /qty|quant/.test(c)) return 'qty';
  if (/total/.test(c)) return 'ignore';
  if (/price|cost|each|unit/.test(c)) return 'unit_price';
  if (/need.?by|due|date/.test(c)) return 'need_by';
  if (/vendor|supplier|store|source/.test(c)) return 'vendor';
  if (/name|desc|item|product|title/.test(c)) return 'item';
  if (/part|sku|p\/n|^pn$|mfr|catalog|model/.test(c)) return 'part_number';
  return '';
}

function purBlankLine_() { return { item: '', link: '', vendor: '', part_number: '', qty: 1, unit_price: '', need_by: '' }; }

// Fills vendor and part number from the link when they are blank.
function purFinishLine_(l) {
  l.link = purchaseLink(l.link) || String(l.link || '').trim();
  if (!l.vendor) l.vendor = purchaseVendorFromLink(l.link);
  if (!l.part_number) l.part_number = purchasePartFromLink(l.link);
  return l;
}

// One spreadsheet row with no header: links, prices ($ or decimals) and whole numbers are easy to tell
// apart; the first other text is the item and a later one without spaces is the part number.
function purGuessCells_(cells) {
  var l = purBlankLine_(), qtySet = false;
  cells.forEach(function (c) {
    c = String(c || '').trim();
    if (!c) return;
    if (!l.link && (/^https?:\/\//i.test(c) || (/\//.test(c) && purchaseLink(c)))) { l.link = c; return; }
    if (/^\$\s*[\d,]+(\.\d+)?$/.test(c) || /^\d+\.\d+$/.test(c)) { if (l.unit_price === '') l.unit_price = money(purNum_(c)); return; }
    if (/^\d+$/.test(c) && !qtySet) { l.qty = Number(c); qtySet = true; return; }
    if (!l.item) { l.item = c; return; }
    if (!l.part_number && !/\s/.test(c)) l.part_number = c;
  });
  return l;
}

// One typed line: a link with an optional quantity before or after it ('2 https://...', 'https://... x2'),
// or an item name with an optional quantity ('4 NEO Vortex', 'NEO Vortex x4').
function purParseLine_(text) {
  var l = purBlankLine_();
  var m = /(https?:\/\/\S+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S*)/i.exec(text);
  var rest = text;
  if (m) { l.link = m[1]; rest = text.slice(0, m.index) + ' ' + text.slice(m.index + m[1].length); }
  rest = rest.replace(/\s+/g, ' ').trim().replace(/^[,;|:\-]+\s*|\s*[,;|:\-]+$/g, '').trim();
  var q;
  if ((q = /^(?:qty:?\s*)?x?\s*(\d+)\s*(?:x|pcs|ea)?$/i.exec(rest))) { l.qty = Number(q[1]); rest = ''; }
  else if ((q = /^(\d+)\s*(?:x\b|pcs\b|ea\b)?\s*[,;|:\-]?\s+(.+)$/i.exec(rest))) { l.qty = Number(q[1]); rest = q[2]; }
  else if ((q = /^(.+?)\s*[,;|:\-]?\s+(?:qty:?\s*)?x?\s*(\d+)\s*(?:x|pcs|ea)?$/i.exec(rest))) { l.qty = Number(q[2]); rest = q[1]; }
  l.item = rest.trim();
  return l;
}

// Pasted text -> lines. Links one per line (with optional quantity), or tab-separated rows copied from a
// spreadsheet, with or without a header row. Returns [{item, link, vendor, part_number, qty, unit_price, need_by}].
// vendors (optional): the vendor list, so every line's vendor is one of them.
function parsePurchasePaste(text, vendors) {
  var rows = String(text || '').split(/\r?\n/).filter(function (r) { return r.trim(); });
  if (!rows.length) return [];
  var out;
  if (rows.some(function (r) { return r.indexOf('\t') >= 0; })) {
    var cells = rows.map(function (r) { return r.split('\t').map(function (c) { return c.trim(); }); });
    var keys = cells[0].map(purPasteHeader_);
    var known = keys.filter(function (k) { return k && k !== 'ignore'; }).length;
    var isHeader = known >= 2 && !cells[0].some(function (c) { return /^https?:\/\//i.test(c); });
    if (isHeader) {
      var used = {};
      keys = keys.map(function (k) { if (!k || k === 'ignore' || used[k]) return ''; used[k] = 1; return k; });
      out = cells.slice(1).map(function (r) {
        var l = purBlankLine_();
        keys.forEach(function (k, i) {
          var c = r[i] == null ? '' : String(r[i]).trim();
          if (!k || !c) return;
          if (k === 'qty') l.qty = purNum_(c) > 0 ? purNum_(c) : 1;
          else if (k === 'unit_price') l.unit_price = purNum_(c) >= 0 ? money(purNum_(c)) : '';
          else l[k] = c;
        });
        return l;
      });
    } else {
      out = cells.map(purGuessCells_);
    }
  } else {
    out = rows.map(purParseLine_);
  }
  return out.filter(function (l) { return l.item || l.link || l.part_number; }).slice(0, PURCHASE_MAX_LINES).map(function (l) {
    l = purFinishLine_(l);
    if (vendors) l.vendor = purchaseVendorName(l.vendor, l.link, vendors);
    return l;
  });
}

// A vendor from the list for whatever was typed or pasted: same name ignoring case and spaces, else from the link, else Other.
function purchaseVendorName(typed, link, vendors) {
  var k = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var hit = k(typed) && vendors.filter(function (v) { var a = k(typed), b = k(v); return a === b || (a.indexOf(b) === 0 && b.length >= 3) || (b.indexOf(a) === 0 && a.length >= 3); })[0];
  if (hit) return hit;
  var fromLink = purchaseVendorFromLink(link);
  if (fromLink && vendors.indexOf(fromLink) >= 0) return fromLink;
  return vendors.indexOf('Other') >= 0 ? 'Other' : '';
}

// One line of a new request. Needs a link or an item name, and a whole-number quantity.
// Returns {errors: {field: msg}, clean} with vendor, part number and item filled from the link when blank.
function validatePurchaseLine(input, lists) {
  var e = {}, c = {};
  var str = function (k, max) { return String(input[k] == null ? '' : input[k]).trim().slice(0, max || 500); };
  var rawLink = str('link', 500);
  c.link = purchaseLink(rawLink);
  if (rawLink && !c.link) e.link = 'Paste a full web link, like https://...';
  c.vendor = str('vendor', 60) || purchaseVendorFromLink(c.link) || 'Other';
  if (lists.vendors.indexOf(c.vendor) < 0) c.vendor = lists.vendors.indexOf('Other') >= 0 ? 'Other' : c.vendor;
  if (lists.vendors.indexOf(c.vendor) < 0) e.vendor = 'Pick a vendor.';
  c.part_number = str('part_number', 80) || purchasePartFromLink(c.link);
  c.item = str('item', 200) || (c.link ? purchaseItemFromLink(c.link, c.vendor) : '');
  if (!c.item && !rawLink) e.item = 'Add a link or say what to buy.';
  var qty = purNum_(input.qty); c.qty = qty;
  if (!(qty > 0) || Math.floor(qty) !== qty) e.qty = 'Whole number above 0.';
  var rawPrice = String(input.unit_price == null ? '' : input.unit_price).trim();
  var price = purNum_(rawPrice);
  c.unit_price = rawPrice === '' ? '' : money(price);
  if (rawPrice !== '' && !(price >= 0)) e.unit_price = 'Enter a price, or leave it blank.';
  c.shipping = 0;
  c.total = money((Number(c.qty) || 0) * (Number(c.unit_price) || 0));
  c.need_by = str('need_by', 10); if (c.need_by && !/^\d{4}-\d{2}-\d{2}$/.test(c.need_by)) e.need_by = 'Use a date.';
  return { errors: e, clean: c };
}

function purLineIsBlank_(l) {
  return ['item', 'link', 'part_number', 'unit_price', 'need_by'].every(function (k) { return String(l[k] == null ? '' : l[k]).trim() === ''; });
}

// A whole new request. input: {why, subteam, budget_line, priority, lines: [...]}. Blank lines are dropped.
// Returns {errors: {why, budget_line, priority, _}, lineErrors: {input line index: {field: msg}}, index: input line
// index of each kept line, clean: {why, subteam, budget_line, priority, lines}}. Budget line defaults from the subteam.
function validatePurchaseList(input, lists) {
  input = input || {};
  var e = {}, str = function (k, max) { return String(input[k] == null ? '' : input[k]).trim().slice(0, max); };
  var c = { why: str('why', 1000), subteam: str('subteam', 60), budget_line: str('budget_line', 60), priority: str('priority', 20) || 'this_week' };
  if (!c.why) e.why = 'Say why the team needs these.';
  if (!c.budget_line) c.budget_line = purchaseLineForSubteam(c.subteam, lists.lines);
  if (lists.lines.indexOf(c.budget_line) < 0) e.budget_line = 'Pick a budget line.';
  if (PURCHASE_PRIORITIES.indexOf(c.priority) < 0) e.priority = 'Pick a priority.';
  var index = [], lineErrors = {};
  c.lines = [];
  (Array.isArray(input.lines) ? input.lines : []).forEach(function (l, i) {
    if (!l || purLineIsBlank_(l)) return;
    var x = validatePurchaseLine(l, lists);
    if (Object.keys(x.errors).length) lineErrors[i] = x.errors;
    index.push(i); c.lines.push(x.clean);
  });
  if (!c.lines.length) e._ = 'Add at least one line with a link or an item name.';
  if (c.lines.length > PURCHASE_MAX_LINES) e._ = 'Split this into requests of ' + PURCHASE_MAX_LINES + ' lines or fewer.';
  return { errors: e, lineErrors: lineErrors, index: index, clean: c };
}

// Is there a list problem or a line problem?
function purchaseListHasErrors(v) { return Object.keys(v.errors).length > 0 || Object.keys(v.lineErrors).length > 0; }

function normPart_(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }

// Open requests with the same part number (to warn about duplicates).
function duplicateOpen(purchases, partNumber, excludeId) {
  var key = normPart_(partNumber);
  if (!key) return [];
  return purchases.filter(function (p) {
    return p.req_id !== excludeId && PURCHASE_OPEN.indexOf(p.status) >= 0 && normPart_(p.part_number) === key;
  });
}

// Per line of a new request: open requests with the same part number, as 'R-0035 (approved)'. Index -> list.
function purchaseLineDuplicates(purchases, lines) {
  var out = {};
  lines.forEach(function (l, i) {
    var d = duplicateOpen(purchases, l.part_number);
    if (d.length) out[i] = d.map(function (p) { return p.req_id + ' (' + String(p.status).replace(/_/g, ' ') + ')'; });
  });
  return out;
}

// Is this request's item already in Inventory? Yes when the part number or the name matches (case and spaces ignored).
function purchaseInInventory(p, items) {
  var key = function (s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); };
  var part = key(p.part_number), name = key(p.item);
  return items.some(function (i) { return (part && key(i.part_number) === part) || (name && key(i.name) === name); });
}

// Splits one order's actual total across its lines in proportion to their estimated totals (by quantity when no
// line has a price), to the cent, so each line's budget spent adds up to exactly what was charged.
function splitOrderTotal(rows, total) {
  var cents = Math.round(money(total) * 100);
  var w = rows.map(function (r) { return Math.max(0, money(r.total)); });
  if (!w.some(function (x) { return x > 0; })) w = rows.map(function (r) { return Math.max(0, Number(r.qty) || 0); });
  if (!w.some(function (x) { return x > 0; })) w = rows.map(function () { return 1; });
  var sum = w.reduce(function (a, b) { return a + b; }, 0);
  var exact = w.map(function (x) { return cents * x / sum; });
  var share = exact.map(Math.floor);
  var left = cents - share.reduce(function (a, b) { return a + b; }, 0);
  exact.map(function (x, i) { return { i: i, f: x - Math.floor(x) }; }).sort(function (a, b) { return b.f - a.f || a.i - b.i; })
    .slice(0, left).forEach(function (x) { share[x.i]++; });
  return share.map(function (c) { return c / 100; });
}

// One action on many lines. Lines that cannot take it (wrong status, no permission) are skipped with the reason.
// order: fields.total is the whole order's actual total, split across the lines. Returns
// {errors, plans: [{req_id, patch, comment}], skipped: [{req_id, reason}]}; plans is empty when there are errors.
function planPurchaseBulk(action, rows, access, fields, now) {
  fields = fields || {};
  if (!PURCHASE_ACTIONS[action]) return { errors: { _: 'Unknown action.' }, plans: [], skipped: [] };
  if (!rows.length) return { errors: { _: 'Pick at least one line.' }, plans: [], skipped: [] };
  var ok = [], skipped = [];
  rows.forEach(function (r) {
    var why = purchaseActionBlocked(action, r, access);
    if (why) skipped.push({ req_id: r.req_id, reason: why }); else ok.push(r);
  });
  if (!ok.length) return { errors: { _: skipped[0].reason }, plans: [], skipped: skipped };
  var shares = null;
  if (action === 'order') {
    var raw = String(fields.total == null ? '' : fields.total).trim();
    if (raw === '' || !(purNum_(raw) >= 0)) return { errors: { total: 'Enter the amount charged.' }, plans: [], skipped: skipped };
    shares = splitOrderTotal(ok, purNum_(raw));
  }
  var plans = [], errors = {};
  ok.forEach(function (r, i) {
    var f = shares ? Object.assign({}, fields, { total: shares[i] }) : fields;
    var plan = planPurchaseAction(action, r, access, f, now);
    Object.keys(plan.errors).forEach(function (k) { errors[k] = plan.errors[k]; });
    plans.push({ req_id: r.req_id, patch: plan.patch, comment: plan.comment });
  });
  if (Object.keys(errors).length) return { errors: errors, plans: [], skipped: skipped };
  return { errors: {}, plans: plans, skipped: skipped };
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

if (typeof module !== 'undefined') module.exports = { PURCHASE_DEFAULT_VENDORS, PURCHASE_DEFAULT_LINES, PURCHASE_PRIORITIES, PURCHASE_OPEN, PURCHASE_ACTIONS, PURCHASE_VENDOR_HOSTS, PURCHASE_MAX_LINES, money, configList,
  purchaseLink, purchaseVendorFromLink, purchasePartFromLink, purchaseItemFromLink, purchaseLineForSubteam, parsePurchasePaste, purchaseVendorName, validatePurchaseLine, validatePurchaseList, purchaseListHasErrors,
  purchaseLineDuplicates, purchaseInInventory, splitOrderTotal, planPurchaseBulk, duplicateOpen, purchaseActionBlocked, planPurchaseAction, addComment, seasonOf, budgetSummary, approvalWarning, vendorGroups, purchaseFollowUps, purchasesCsv };
