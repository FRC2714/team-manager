// Attendance totals, exports, lettering and bank deposit matching (CLAUDE.md sections 8, 10, 14). Pure.

// CSV text from rows of values. Cells that a spreadsheet would run as a formula are made plain text.
function csvText(rows) {
  return rows.map(function (r) {
    return r.map(function (v) {
      v = v == null ? '' : String(v);
      if (/^[=@\t]|^[+-](?![\d(.\s])/.test(v)) v = "'" + v;
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(',');
  }).join('\n');
}

// Per person, over past events only. events: {event_id: {required}}, already limited to the season and the past.
// Returns {person_id: {tracked, attended, hours, required, requiredAttended, pct}}. pct: of required meetings, null if none.
function attendanceTotals(rows, events) {
  var out = {};
  rows.forEach(function (a) {
    var e = events[a.event_id]; if (!e) return;
    var s = out[a.person_id] = out[a.person_id] || { tracked: 0, attended: 0, hours: 0, required: 0, requiredAttended: 0 };
    var here = !!a.checked_in_at || Number(a.hours_credited) > 0;
    s.tracked++; if (here) s.attended++;
    if (e.required) { s.required++; if (here) s.requiredAttended++; }
    s.hours += Number(a.hours_credited) || 0;
  });
  Object.keys(out).forEach(function (k) {
    var s = out[k];
    s.hours = Math.round(s.hours * 4) / 4;
    s.pct = s.required ? Math.round(s.requiredAttended / s.required * 100) : null;
  });
  return out;
}

// "attendance 75, hours 100, outreach 10" -> {attendance: 75, hours: 100, outreach: 10}.
// {rules, unknown}: unknown lists the parts that could not be read, so a typo is never silently dropped.
function letteringRules(text) {
  var rules = {}, unknown = [];
  String(text || '').split(/[,;\n]/).forEach(function (part) {
    if (!part.trim()) return;
    var m = /^\s*(attendance|hours|outreach)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:%|percent|hours?|hrs)?\s*$/i.exec(part);
    if (m) rules[m[1].toLowerCase()] = Number(m[2]); else unknown.push(part.trim());
  });
  return { rules: rules, unknown: unknown };
}

// What a person still needs to letter. [] = earned. null = no rules are set.
function letteringGaps(stats, outreachHours, rules) {
  if (!Object.keys(rules).length) return null;
  var s = stats || { pct: null, hours: 0 }, gaps = [];
  if (rules.attendance != null && (s.pct == null || s.pct < rules.attendance)) gaps.push((s.pct == null ? 0 : s.pct) + '% of ' + rules.attendance + '% attendance');
  if (rules.hours != null && s.hours < rules.hours) gaps.push(s.hours + ' of ' + rules.hours + ' hours');
  if (rules.outreach != null && outreachHours < rules.outreach) gaps.push(outreachHours + ' of ' + rules.outreach + ' outreach hours');
  return gaps;
}

// "70%", "70" or "0.7" -> 70, or null when blank.
function percentSetting(v) {
  var s = String(v == null ? '' : v), n = parseFloat(s);
  return isNaN(n) ? null : n > 0 && n <= 1 && !/%/.test(s) ? n * 100 : n;
}

// ---------- Bank deposits (a CSV exported from QuickBooks or the bank) ----------

function depDate_(s) {
  s = String(s || '').trim();
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), p = m ? [m[1], m[2], m[3]] : null;
  if (!p && (m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s))) p = [m[3].length === 2 ? '20' + m[3] : m[3], m[1], m[2]];
  if (!p || +p[1] < 1 || +p[1] > 12 || +p[2] < 1 || +p[2] > 31) return '';
  return ymdFormat({ y: +p[0], m: +p[1], d: +p[2] });
}

// Finds the header row, then the date, amount (or credit) and text columns. Money out and unreadable rows are skipped.
// Returns {rows: [{date, amount, description, source_key}], skipped, error}. The key makes pasting the same export twice harmless.
function parseDeposits(csvRows) {
  var find = function (h, re) { for (var i = 0; i < h.length; i++) if (re.test(String(h[i]).trim())) return i; return -1; };
  var hi = -1, dc, ac, tc = [];
  for (var i = 0; i < Math.min(csvRows.length, 10) && hi < 0; i++) {
    dc = find(csvRows[i], /^(transaction |posting |posted )?date$/i);
    ac = find(csvRows[i], /^(credit|deposits?|received|money in)( amount)?$/i);
    if (ac < 0) ac = find(csvRows[i], /^amount$/i);
    if (dc >= 0 && ac >= 0) hi = i;
  }
  if (hi < 0) return { rows: [], skipped: 0, error: 'Could not find a Date column and an Amount column in the first rows.' };
  csvRows[hi].forEach(function (x, k) { if (/^(description|memo|memo\/description|name|payee|customer|details|reference|from|received from)$/i.test(String(x).trim())) tc.push(k); });
  var out = [], skipped = 0, seen = {};
  csvRows.slice(hi + 1).forEach(function (r) {
    if (!r.some(function (c) { return String(c).trim(); })) return;
    var raw = String(r[ac] || '').replace(/[$,\s]/g, ''), amount = Math.round(Number(raw) * 100) / 100, date = depDate_(r[dc]);
    if (!date || !raw || !(amount > 0)) { skipped++; return; }
    var text = tc.map(function (k) { return String(r[k] || '').trim(); }).filter(Boolean).join(' · ').slice(0, 300);
    var key = [date, amount, text.toLowerCase()].join('|');
    seen[key] = (seen[key] || 0) + 1; // two equal payments on one day are two deposits
    out.push({ date: date, amount: amount, description: text, source_key: key + '|' + seen[key] });
  });
  return { rows: out, skipped: skipped, error: '' };
}

// Best guesses at whose dues a deposit pays. dues: [{dues_id, name, names: [{first, last}] in the family, balance}].
// Returns [{dues_id, name, balance, why}], best first, at most 3. Nothing is applied without a click.
function suggestDues(deposit, dues) {
  var clean = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var text = ' ' + clean(deposit.description) + ' ';
  var has = function (w) { w = clean(w); return w.length > 1 && text.indexOf(' ' + w + ' ') >= 0; };
  return dues.filter(function (d) { return d.balance > 0; }).map(function (d) {
    var best = 0, why = [];
    d.names.forEach(function (n) { best = Math.max(best, has(n.first + ' ' + n.last) || has(n.last + ' ' + n.first) ? 3 : has(n.last) ? 2 : 0); });
    if (best) why.push(best === 3 ? 'name matches' : 'last name matches');
    var amount = d.balance === deposit.amount;
    if (amount) why.push('amount matches');
    return { dues_id: d.dues_id, name: d.name, balance: d.balance, why: why.join(', '), score: best * 2 + (amount ? 1 : 0), named: best > 0 };
  }).filter(function (x) { return x.named; }).sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name); }).slice(0, 3)
    .map(function (x) { return { dues_id: x.dues_id, name: x.name, balance: x.balance, why: x.why }; });
}

// ---------- Printable pages ----------

function htmlEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

// Purchases for the treasurer: totals per budget line, then every request.
function purchasesHtml(rows, names, season) {
  var usd = function (n) { return '$' + (Number(n) || 0).toFixed(2); }, lines = {}, total = 0;
  rows.filter(function (p) { return ['approved', 'in_cart', 'ordered', 'received', 'closed'].indexOf(p.status) >= 0; }).forEach(function (p) {
    var k = p.budget_line || 'None';
    lines[k] = (lines[k] || 0) + (Number(p.total) || 0); total += Number(p.total) || 0;
  });
  var tr = function (cells) { return '<tr>' + cells.map(function (v) { return '<td>' + htmlEsc(v) + '</td>'; }).join('') + '</tr>'; };
  return '<html><head><style>body{font:10px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px;text-align:left}</style></head><body><h1>FRC 2714 purchases, season ' + htmlEsc(season) + '</h1>' +
    '<h2>Approved and spent, by budget line</h2><table><tr><th>Line</th><th>Total</th></tr>' + Object.keys(lines).sort().map(function (l) { return tr([l, usd(lines[l])]); }).join('') + '<tr><th>Total</th><th>' + usd(total) + '</th></tr></table>' +
    '<h2>All requests</h2><table><tr><th>ID</th><th>Status</th><th>Item</th><th>Vendor</th><th>Line</th><th>Total</th><th>Approved by</th><th>Card</th><th>Order</th><th>Ordered</th></tr>' +
    rows.map(function (p) { return tr([p.req_id, String(p.status).replace(/_/g, ' '), p.item, p.vendor, p.budget_line, usd(p.total), names[p.approver_id], names[p.card_holder_id], p.order_number, p.order_date]); }).join('') + '</table></body></html>';
}

if (typeof module !== 'undefined') module.exports = { csvText, attendanceTotals, letteringRules, letteringGaps, percentSetting, parseDeposits, suggestDues, htmlEsc, purchasesHtml };
