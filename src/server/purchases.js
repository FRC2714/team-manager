// Purchase requests, budget and reimbursements (CLAUDE.md section 10). Rules live in domain/purchaseRules.js.

var PUR_VIEW_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];

function pur_lists_() {
  return { vendors: configList(cfg_get('purchase_vendors', ''), PURCHASE_DEFAULT_VENDORS), lines: configList(cfg_get('budget_lines', ''), PURCHASE_DEFAULT_LINES) };
}

function pur_ymd_(v) { return v ? ymdOf(v instanceof Date ? v : new Date(v), TEAM_TZ) : ''; }

// Purchases rows with the created date as YYYY-MM-DD, for season and follow-up math.
function pur_all_() {
  return db_all('Purchases').map(function (p) { return Object.assign({}, p, { _ymd: pur_ymd_(p.created_at), _submittedYmd: pur_ymd_(p.created_at) }); });
}

function pur_names_() {
  var names = {};
  db_all('People').forEach(function (p) { names[p.person_id] = mem_name_(p).trim(); });
  return names;
}

function pur_isManager_(access) { return isManager(access); }

// Everything the Purchases page needs.
function api_purchases(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, PUR_VIEW_ROLES_);
    var names = pur_names_(), lists = pur_lists_(), season = String(cfg_get('season', ''));
    var all = pur_all_(), stock = db_all('Inventory');
    var canBudget = isManager(access) || hasRole(access, 'mentor');
    var summary = budgetSummary(db_all('Budget'), all, lists.lines, season);
    var view = function (p) {
      var actions = Object.keys(PURCHASE_ACTIONS).filter(function (a) { return !purchaseActionBlocked(a, p, access); });
      var comments = []; try { comments = JSON.parse(p.comments || '[]'); } catch (e) { comments = []; }
      return {
        req_id: p.req_id, item: p.item, vendor: p.vendor, part_number: p.part_number, link: p.link, qty: p.qty, unit_price: money(p.unit_price),
        shipping: money(p.shipping), total: money(p.total), budget_line: p.budget_line, priority: p.priority, need_by: p.need_by ? pur_ymd_(p.need_by) : '',
        why: p.why, subteam: p.subteam, status: p.status, group_id: p.group_id || p.req_id, inStock: purchaseInInventory(p, stock), requester: names[p.requester_id] || '', mine: p.requester_id === access.person_id,
        approver: names[p.approver_id] || '', card_holder: names[p.card_holder_id] || '', order_number: p.order_number, order_date: p.order_date ? pur_ymd_(p.order_date) : '',
        tracking: p.tracking, received_date: p.received_date ? pur_ymd_(p.received_date) : '', receipt_link: p.receipt_link, submitted: p._ymd,
        comments: comments, actions: actions,
        warning: actions.indexOf('approve') >= 0 ? approvalWarning(p, summary) : '',
        duplicates: duplicateOpen(all, p.part_number, p.req_id).map(function (d) { return d.req_id; })
      };
    };
    var out = {
      me: access.person_id, isManager: isManager(access), canBudget: canBudget, season: season,
      vendors: lists.vendors, lines: lists.lines, priorities: PURCHASE_PRIORITIES,
      subteams: configList(cfg_get('subteams', ''), []),
      mySubteam: (db_get('People', access.person_id) || {}).subteam || '', vendorHosts: PURCHASE_VENDOR_HOSTS, maxLines: PURCHASE_MAX_LINES,
      requests: all.sort(function (a, b) { return String(b.req_id).localeCompare(String(a.req_id), undefined, { numeric: true }); }).map(view)
    };
    out.subteamLines = {};
    out.subteams.concat([out.mySubteam, '']).forEach(function (t) { out.subteamLines[t] = purchaseLineForSubteam(t, lists.lines); });
    if (canBudget) out.budget = summary.map(function (r) { return Object.assign({}, r, { owner: names[r.owner_id] || '' }); });
    if (isManager(access)) {
      out.cardHolders = db_all('Roles').filter(function (r) { var x = parseList(r.roles); return x.indexOf('manager') >= 0 || x.indexOf('mentor') >= 0; })
        .map(function (r) { return { person_id: r.person_id, name: names[r.person_id] || r.email }; })
        .filter(function (x, i, arr) { return x.person_id && arr.map(function (y) { return y.person_id; }).indexOf(x.person_id) === i; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      out.reimbursements = db_all('Reimbursements').filter(function (r) { return !r.paid_date; }).map(function (r) {
        return { reimb_id: r.reimb_id, person: names[r.person_id] || r.person_id, req_id: r.req_id, amount: money(r.amount), receipt_link: r.receipt_link };
      });
    }
    return out;
  });
}

// A new request: one "why" and one or more lines. input: {why, subteam, budget_line, priority, lines: [{item, link,
// vendor, part_number, qty, unit_price, need_by}], confirmDuplicate}. Each line becomes its own Purchases row; the
// rows share group_id, which is the first line's req_id. Errors and duplicate warnings are keyed by line index.
function api_purchaseSubmit(sessionId, input) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, PUR_VIEW_ROLES_);
    if (!access.person_id) throw new Error('USER: Your account is not linked to a person on the roster.');
    var v = validatePurchaseList(input || {}, pur_lists_());
    if (purchaseListHasErrors(v)) return { errors: v.errors, lineErrors: v.lineErrors };
    var found = purchaseLineDuplicates(db_all('Purchases'), v.clean.lines);
    if (Object.keys(found).length && !(input && input.confirmDuplicate)) {
      var dupes = {};
      Object.keys(found).forEach(function (k) { dupes[v.index[k]] = found[k]; });
      return { duplicates: dupes };
    }
    var rows;
    db_withLock(function () {
      var ids = db_nextIds_('Purchases', v.clean.lines.length);
      rows = db_insertMany('Purchases', v.clean.lines.map(function (l, i) {
        return Object.assign({}, l, { req_id: ids[i], group_id: ids[0], requester_id: access.person_id, why: v.clean.why, subteam: v.clean.subteam,
          budget_line: v.clean.budget_line, priority: v.clean.priority, status: 'submitted', comments: '[]' });
      }), access.email);
    });
    return { req_id: rows[0].req_id, group_id: rows[0].group_id, count: rows.length };
  });
}

// Pasted links or spreadsheet rows -> lines for the new request table (rules in purchaseRules.parsePurchasePaste).
function api_purchaseParse(sessionId, text) {
  return api_wrap_(function () {
    auth_require(sessionId, PUR_VIEW_ROLES_);
    var lines = parsePurchasePaste(String(text || '').slice(0, 50000), pur_lists_().vendors);
    if (!lines.length) throw new Error('USER: No links or items found. Paste one link per line, or rows copied from a spreadsheet.');
    return { lines: lines };
  });
}

// action: a key of PURCHASE_ACTIONS, or 'comment'. fields: values entered for that action.
function api_purchaseAction(sessionId, reqId, action, fields) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, PUR_VIEW_ROLES_);
    var result = {};
    db_withLock(function () {
      var p = db_get('Purchases', reqId);
      if (!p) throw new Error('USER: That request no longer exists.');
      var who = mem_name_(db_get('People', access.person_id) || {}).trim() || access.email;
      var now = new Date();
      if (action === 'comment') {
        if (!String(fields && fields.text || '').trim()) throw new Error('USER: Write a comment first.');
        db_update('Purchases', reqId, { comments: addComment(p.comments, who, now.toISOString(), fields.text) }, access.email);
        return;
      }
      var plan = planPurchaseAction(action, p, access, fields, now);
      if (Object.keys(plan.errors).length) {
        if (plan.errors._) throw new Error('USER: ' + plan.errors._);
        result.errors = plan.errors; return;
      }
      if (plan.comment) plan.patch.comments = addComment(p.comments, who, now.toISOString(), (action === 'reject' ? 'Rejected: ' : '') + plan.comment);
      db_update('Purchases', reqId, plan.patch, access.email);
      if (action === 'order' && fields.personal) {
        db_insert('Reimbursements', { person_id: plan.patch.card_holder_id, req_id: reqId, amount: plan.patch.total }, access.email);
      }
      if (action === 'receive' && fields && fields.stock) inv_addPurchase_(p, fields.bin, access.email);
      pur_notifyRequesters_([p], action, plan.comment);
    });
    return result;
  });
}

var PUR_BULK_ACTIONS_ = ['approve', 'reject', 'cart', 'uncart', 'order', 'receive', 'close'];

// One action on many lines at once (approve a whole list, order a vendor's cart, receive an order).
// fields: as for api_purchaseAction; for order, total is the whole order's actual total and is split across the lines
// by their estimated totals (splitOrderTotal); for receive, stock is {req_id: true} for lines to add to Inventory.
// Lines that cannot take the action are skipped and listed. Returns {done, skipped: [{req_id, reason}]} or {errors}.
function api_purchaseBulk(sessionId, reqIds, action, fields) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, PUR_VIEW_ROLES_);
    if (PUR_BULK_ACTIONS_.indexOf(action) < 0) throw new Error('USER: That cannot be done to several lines at once.');
    fields = fields || {};
    var ids = (Array.isArray(reqIds) ? reqIds : []).map(String).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 200);
    var result = {};
    db_withLock(function () {
      var byId = {};
      db_all('Purchases').forEach(function (p) { byId[p.req_id] = p; });
      var gone = ids.filter(function (id) { return !byId[id]; }).map(function (id) { return { req_id: id, reason: 'That request no longer exists.' }; });
      var now = new Date();
      var plan = planPurchaseBulk(action, ids.filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; }), access, fields, now);
      if (Object.keys(plan.errors).length) {
        if (plan.errors._) throw new Error('USER: ' + plan.errors._);
        result.errors = plan.errors; return;
      }
      var who = mem_name_(db_get('People', access.person_id) || {}).trim() || access.email;
      var stock = fields.stock === true ? null : (fields.stock || {});
      var done = plan.plans.map(function (pl) {
        var p = byId[pl.req_id], before = Object.assign({}, p);
        if (pl.comment) pl.patch.comments = addComment(p.comments, who, now.toISOString(), (action === 'reject' ? 'Rejected: ' : '') + pl.comment);
        db_update('Purchases', pl.req_id, pl.patch, access.email);
        if (action === 'receive' && (stock === null || stock[pl.req_id])) inv_addPurchase_(before, fields.bin, access.email);
        return Object.assign(before, pl.patch);
      });
      // One reimbursement for the whole order; req_id lists every line on it.
      if (action === 'order' && fields.personal) {
        db_insert('Reimbursements', { person_id: done[0].card_holder_id, req_id: done.map(function (p) { return p.req_id; }).join(', '),
          amount: money(String(fields.total).replace(/[$,]/g, '')) }, access.email);
      }
      pur_notifyRequesters_(done, action, plan.plans[0].comment);
      result = { done: done.length, skipped: plan.skipped.concat(gone) };
    });
    return result;
  });
}

// Emails each requester (their team account) once when their lines are approved, rejected or ordered.
// rows: Purchases rows as they are after the change.
function pur_notifyRequesters_(rows, action, comment) {
  if (['approve', 'reject', 'order'].indexOf(action) < 0) return;
  var byPerson = {};
  rows.forEach(function (p) { (byPerson[p.requester_id] = byPerson[p.requester_id] || []).push(p); });
  Object.keys(byPerson).forEach(function (pid) { pur_notifyOne_(byPerson[pid], action, comment); });
}

function pur_notifyOne_(list, action, comment) {
  var p = list[0], many = list.length > 1;
  var person = db_get('People', p.requester_id);
  var to = person && (person.team_email || person.personal_email);
  if (!to) return;
  var verb = { approve: 'was approved', reject: 'was not approved', order: 'was ordered' }[action];
  var verbs = { approve: 'were approved', reject: 'were not approved', order: 'were ordered' }[action];
  var tone = { approve: 'ok', reject: 'bad', order: 'info' }[action];
  var detail;
  if (many) {
    detail = { heading: 'Items', list: list.map(function (x) { return x.item + (x.qty ? ' x' + x.qty : '') + ' (' + x.req_id + ', ' + x.vendor + ')'; }) };
  } else {
    var rows = [['Request', p.req_id], ['Item', p.item], ['Vendor', p.vendor]];
    if (p.qty) rows.push(['Quantity', String(p.qty)]);
    if (money(p.total) > 0) rows.push(['Total', '$' + money(p.total).toFixed(2)]);
    detail = { heading: 'Details', rows: rows };
  }
  var tracking = action === 'order' ? list.map(function (x) { return x.tracking; }).filter(Boolean)[0] : '';
  try {
    mail_send_(to, many ? 'Purchase request ' + (p.group_id || p.req_id) + ': ' + list.length + ' items ' + verbs : 'Purchase request ' + p.req_id + ' ' + verb, {
      title: many ? list.length + ' items on your purchase request ' + verbs : 'Your purchase request ' + verb,
      blocks: [
        { callout: many ? list.length + ' items ' + verbs + '.' : '"' + p.item + '" ' + verb + '.', tone: tone },
        comment ? { heading: 'Note from the manager', text: comment } : null,
        detail,
        tracking ? { heading: 'Tracking', text: tracking } : null
      ],
      button: { label: 'Open purchases', path: '#purchases' }
    });
  } catch (e) { console.error('Purchase email failed: ' + e.message); }
}

// Receipt upload (JPG, PNG or PDF) into the Receipts folder. Returns {link}; the client then closes the request with it.
function api_receiptUpload(sessionId, reqId, dataUrl) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    var p = db_get('Purchases', reqId);
    if (!p) throw new Error('USER: That request no longer exists.');
    var m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!m || !MEM_UPLOAD_TYPES[m[1].toLowerCase()]) throw new Error('USER: Upload a JPG, PNG or PDF.');
    var bytes = Utilities.base64Decode(m[2]);
    if (bytes.length > MEM_UPLOAD_MAX_BYTES) throw new Error('USER: That file is too large (5 MB max).');
    var name = reqId + '-receipt-' + Utilities.formatDate(new Date(), TEAM_TZ, 'yyyyMMdd-HHmmss') + '.' + MEM_UPLOAD_TYPES[m[1].toLowerCase()];
    var file = DriveApp.getFolderById(cfg_secret('FOLDER_RECEIPTS')).createFile(Utilities.newBlob(bytes, m[1].toLowerCase(), name));
    var link = file.getUrl();
    db_withLock(function () {
      db_where('Reimbursements', function (r) { return parseList(r.req_id).indexOf(String(reqId).toLowerCase()) >= 0 && !r.receipt_link; })
        .forEach(function (r) { db_update('Reimbursements', r.reimb_id, { receipt_link: link }, access.email); });
    });
    return { link: link };
  });
}

// Budget line allocation for the current season (managers).
function api_budgetSave(sessionId, line, allocated, ownerId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    var season = String(cfg_get('season', ''));
    if (pur_lists_().lines.indexOf(line) < 0) throw new Error('USER: Unknown budget line.');
    var amt = money(String(allocated).replace(/[$,]/g, ''));
    if (!(amt >= 0)) throw new Error('USER: Enter an amount of 0 or more.');
    db_withLock(function () {
      var row = db_where('Budget', function (b) { return b.line === line && String(b.season) === season; })[0];
      if (row) db_update('Budget', row.budget_id, { allocated: amt, owner_id: ownerId || row.owner_id || '' }, access.email);
      else db_insert('Budget', { line: line, season: season, allocated: amt, owner_id: ownerId || '' }, access.email);
    });
    return {};
  });
}

function api_reimbursePaid(sessionId, reimbId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    db_withLock(function () { db_update('Reimbursements', reimbId, { paid_date: ymdOf(new Date(), TEAM_TZ) }, access.email); });
    return {};
  });
}

// Season CSV for the treasurer, emailed to the manager who asked (never posted anywhere).
function api_purchaseExport(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    var season = String(cfg_get('season', ''));
    var rows = pur_all_().filter(function (p) { return seasonOf(p._ymd) === season; });
    var csv = purchasesCsv(rows.map(function (p) {
      return Object.assign({}, p, { approved_at: pur_ymd_(p.approved_at), order_date: pur_ymd_(p.order_date), received_date: pur_ymd_(p.received_date) });
    }), pur_names_());
    mail_send_(access.email, 'Purchases, season ' + season, {
      audience: 'staff', title: 'Purchases export, season ' + season,
      intro: rows.length + ' purchase request' + (rows.length === 1 ? ' is' : 's are') + ' in the attached CSV file.'
    }, [Utilities.newBlob(csv, 'text/csv', 'purchases-' + season + '.csv')]);
    return { count: rows.length, to: access.email };
  });
}

// Daily: email managers the approvals waiting over 2 days and orders not received 10 days after ordering.
function purchaseFollowUp() {
  job_run('purchaseFollowUp', function (ctx) {
    var f = purchaseFollowUps(pur_all_(), ymdOf(new Date(), TEAM_TZ));
    if (!f.waiting.length && !f.late.length) return;
    var names = pur_names_();
    var line = function (p) { return p.req_id + ': ' + p.item + ' (' + p.vendor + ', $' + money(p.total).toFixed(2) + ', ' + (names[p.requester_id] || '') + ')'; };
    var to = db_where('Roles', function (r) { return parseList(r.roles).indexOf('manager') >= 0; }).map(function (r) { return r.email; });
    mail_send_(to, '[Team Manager] Purchases need attention', {
      audience: 'staff', title: 'Purchases need attention',
      blocks: [
        f.waiting.length ? { heading: 'Waiting for approval over 2 days (' + f.waiting.length + ')', list: f.waiting.map(line) } : null,
        f.late.length ? { heading: 'Ordered over 10 days ago, not received (' + f.late.length + ')', list: f.late.map(line) } : null
      ],
      button: { label: 'Open purchases', path: '#purchases' }
    });
    ctx.done(f.waiting.length + f.late.length);
  }, { lock: false });
}
