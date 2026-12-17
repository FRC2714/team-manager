// Records staff mark by hand: dues, FIRST consent, screening, drivers (CLAUDE.md sections 7 and 9). Pure.

var DUES_METHODS = ['zelle', 'paypal', 'check', 'other'];

// How families can pay dues, from the zelle_tag and paypal_email settings. Blank settings are left out.
// opts: {zelle, paypal, amount (number, 0 = let them type it), note (e.g. 'Dues 2027: Kai Lee')}.
// Returns [{method, label, to, link}]; link opens PayPal with the payment filled in.
function duesPayWays(opts) {
  var out = [], zelle = String(opts.zelle || '').trim(), paypal = String(opts.paypal || '').trim();
  if (zelle) out.push({ method: 'zelle', label: 'Zelle', to: zelle, link: '' });
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypal)) out.push({ method: 'paypal', label: 'PayPal', to: paypal, link: paypalLink(paypal, opts.amount, opts.note) });
  return out;
}

// PayPal's standard payment link: works for any PayPal account email, amount and note prefilled.
function paypalLink(email, amount, note) {
  var q = 'cmd=_xclick&business=' + encodeURIComponent(email) + '&currency_code=USD&no_shipping=1';
  var a = Number(amount);
  if (a > 0) q += '&amount=' + a.toFixed(2);
  if (note) q += '&item_name=' + encodeURIComponent(String(note).slice(0, 120));
  return 'https://www.paypal.com/cgi-bin/webscr?' + q;
}

// One sentence for emails and the registration page.
function duesPayText(ways) {
  if (!ways.length) return '';
  return 'Pay dues by ' + ways.map(function (w) { return w.label + ' to ' + w.to; }).join(' or ') + ' (put your student\'s name in the note)';
}
var DUES_SCHOLARSHIP = ['', 'requested', 'approved', 'declined'];

function recMoney_(v) {
  var s = String(v == null ? '' : v).replace(/[$,\s]/g, '');
  return s === '' || isNaN(Number(s)) ? NaN : Math.round(Number(s) * 100) / 100;
}
function recDate_(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }

// input: {amount_due, amount_paid, method, paid_date, scholarship}. Returns {errors, patch}.
function duesPatch(input) {
  var e = {}, due = recMoney_(input.amount_due), paid = recMoney_(input.amount_paid);
  if (!(due >= 0)) e.amount_due = 'Enter 0 or more.';
  if (!(paid >= 0)) e.amount_paid = 'Enter 0 or more.';
  var method = String(input.method || ''), sch = String(input.scholarship || ''), date = String(input.paid_date || '');
  if (paid > 0 && DUES_METHODS.indexOf(method) < 0) e.method = 'Choose how it was paid.';
  if (paid > 0 && !recDate_(date)) e.paid_date = 'Enter the date.';
  if (DUES_SCHOLARSHIP.indexOf(sch) < 0) e.scholarship = 'Unknown choice.';
  if (Object.keys(e).length) return { errors: e, patch: {} };
  return { errors: {}, patch: { amount_due: due, amount_paid: paid, method: paid > 0 ? method : '', paid_date: paid > 0 ? date : '', scholarship: sch,
    balance: sch === 'approved' ? 0 : Math.max(0, Math.round((due - paid) * 100) / 100) } };
}

// A bank deposit added to a Dues row.
function duesAddPayment(row, amount, method, date) {
  return duesPatch({ amount_due: Number(row.amount_due) || 0, amount_paid: (Number(row.amount_paid) || 0) + Number(amount), method: method, paid_date: date, scholarship: row.scholarship }).patch;
}

// input: {completed, expires}. Dates come from the FIRST dashboard.
function screeningPatch(input) {
  var e = {};
  if (!recDate_(input.completed)) e.completed = 'Enter the date from the FIRST dashboard.';
  if (!recDate_(input.expires)) e.expires = 'Enter the date from the FIRST dashboard.';
  if (!e.completed && !e.expires && input.expires <= input.completed) e.expires = 'This must be after the completed date.';
  return { errors: e, patch: Object.keys(e).length ? {} : { screening_completed: input.completed, screening_expires: input.expires } };
}

// Adults whose screening ends within so many days, or already has: [{person, expires, expired}], soonest first.
function screeningDue(adults, todayYmd, days) {
  return adults.map(function (p) { return { person: p, expires: toYmd(p.screening_expires) }; })
    .filter(function (x) { return x.expires && x.expires <= ymdAddDays(todayYmd, days); })
    .map(function (x) { x.expired = x.expires < todayYmd; return x; })
    .sort(function (a, b) { return a.expires < b.expires ? -1 : 1; });
}

// Families with something missing: [{emails, students: [{name, gaps: [label]}]}].
// rows: [{name, household_id, items}]. households: {id: row}.
function familyGaps(rows, households) {
  var by = {};
  rows.forEach(function (r) {
    var gaps = r.items.filter(function (i) { return !i.ok; });
    var h = households[r.household_id], to = h ? parseList(h.signin_emails) : [];
    if (!gaps.length || !to.length) return;
    (by[r.household_id] = by[r.household_id] || { emails: to, students: [] }).students.push({
      name: r.name, gaps: gaps.map(function (i) { return i.label + (i.detail ? ' (' + i.detail + ')' : ''); })
    });
  });
  return Object.keys(by).map(function (k) { return by[k]; });
}

if (typeof module !== 'undefined') module.exports = { DUES_METHODS, duesPayWays, paypalLink, duesPayText, DUES_SCHOLARSHIP, duesPatch, duesAddPayment, screeningPatch, screeningDue, familyGaps };
