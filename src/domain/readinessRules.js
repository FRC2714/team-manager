// Readiness: which required items each student has done (CLAUDE.md section 9).
// Inputs are already-loaded rows. Restricted data comes in as presence flags only, never values.

var READINESS_ITEMS = [
  { key: 'registration', label: 'Registration' },
  { key: 'first_consent', label: 'FIRST consent' },
  { key: 'media_release', label: 'Media release' },
  { key: 'handbook_ack', label: 'Handbook' },
  { key: 'code_of_conduct', label: 'Code of conduct' },
  { key: 'emergency', label: 'Emergency info' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'consent', label: 'Medical consent' },
  { key: 'dues', label: 'Dues' },
  { key: 'workspace', label: 'Team account' },
  { key: 'discord', label: 'Discord linked' }
];

var READINESS_FORM_DONE = ['received', 'complete', 'approved', 'granted', 'declined'];

function readinessToDate_(v) {
  if (!v) return null;
  var d = Object.prototype.toString.call(v) === '[object Date]' ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// Whether a Consent row counts today: {ok, detail}.
function readinessConsent(c, now) {
  if (!c) return { ok: false };
  var exp = readinessToDate_(c.expires_on);
  var auth = c.medical_authorization === true || String(c.medical_authorization).toUpperCase() === 'TRUE';
  if (!auth) return { ok: false, detail: 'Medical authorization not given.' };
  if (!exp || exp.getTime() <= now.getTime()) return { ok: false, detail: 'Expired. Renew with registration.' };
  return { ok: true };
}

// input: {person, season, now, forms, dues, accounts, hasEmergency, hasInsurance, consent}
// consentCheck: a readinessConsent result, when the caller already has one, instead of consent.
// forms/accounts: rows for this person. dues/consent: this season's row or null.
// Returns [{key, label, ok, detail}] in READINESS_ITEMS order.
function studentReadiness(input) {
  var season = String(input.season);
  var now = input.now;
  var forms = (input.forms || []).filter(function (f) { return String(f.season) === season; });
  function formDone(type) {
    return forms.some(function (f) { return f.form_type === type && READINESS_FORM_DONE.indexOf(String(f.status)) >= 0; });
  }
  function account(svc) { return (input.accounts || []).filter(function (a) { return a.service === svc; })[0] || null; }

  var checks = {
    registration: { ok: formDone('team_registration') },
    first_consent: { ok: formDone('first_consent'), detail: 'Done on the FIRST dashboard; a manager marks it here.' },
    media_release: { ok: formDone('media_release') },
    handbook_ack: { ok: formDone('handbook_ack') },
    code_of_conduct: { ok: formDone('code_of_conduct') },
    emergency: { ok: !!input.hasEmergency },
    insurance: { ok: !!input.hasInsurance },
    consent: input.consentCheck || readinessConsent(input.consent, now),
    dues: (function () {
      var d = input.dues;
      if (!d) return { ok: false, detail: 'No dues record.' };
      if (String(d.scholarship) === 'approved') return { ok: true, detail: 'Scholarship' };
      var bal = Number(d.balance);
      if (isNaN(bal)) bal = Number(d.amount_due || 0) - Number(d.amount_paid || 0);
      if (bal <= 0) return { ok: true };
      return { ok: false, detail: String(d.scholarship) === 'requested' ? 'Scholarship requested' : 'Owes $' + bal };
    })(),
    workspace: (function () {
      var a = account('workspace');
      return { ok: !!String(input.person.team_email || '').trim() || (a && a.status === 'active'), detail: a && a.status !== 'active' ? 'Status: ' + a.status : '' };
    })(),
    discord: { ok: !!String(input.person.discord_user_id || '').trim() }
  };

  return READINESS_ITEMS.map(function (it) {
    var c = checks[it.key];
    return { key: it.key, label: it.label, ok: !!c.ok, detail: c.detail || '' };
  });
}

function readinessGaps(items) { return items.filter(function (i) { return !i.ok; }).length; }

// rows: [{items}] ; filter: all | gaps | ready
function readinessFilter(rows, filter) {
  if (filter === 'gaps') return rows.filter(function (r) { return readinessGaps(r.items) > 0; });
  if (filter === 'ready') return rows.filter(function (r) { return readinessGaps(r.items) === 0; });
  return rows.slice();
}

// Season "2027" runs July 1, 2026 to June 30, 2027. Returns date strings, end exclusive.
function seasonBounds(season) {
  var y = Number(season);
  return { start: (y - 1) + '-07-01', end: y + '-07-01' };
}

if (typeof module !== 'undefined') module.exports = { READINESS_ITEMS, studentReadiness, readinessConsent, readinessGaps, readinessFilter, seasonBounds };
