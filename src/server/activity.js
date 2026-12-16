// Activity log (managers): sign-ins, changes (the Audit tab) and emergency card views (AccessLog).
// Sign-ins are written here. Changes are written by db.js on every save. Rules: src/domain/activityRules.js.
// Runbook: docs/activity.md.

var ACTIVITY_TAIL_ = 5000; // newest rows read per page load; older ones stay in the sheet

// Records a sign-in, sign-out or refused sign-in. Never throws: a logging problem must not block sign-in.
// access: from auth_access_ when known (saves reading the roster twice).
function act_logSignIn_(email, event, method, detail, access) {
  try {
    var a = access || (email && event !== 'refused' ? auth_access_(email) : null);
    db_sheet_('SignIns').appendRow([new Date(), String(email || ''), (a && a.person_id) || '', a && a.roles ? a.roles.join(',') : '', event, method || '', String(detail || '').slice(0, 200)]);
  } catch (e) {
    console.warn('sign-in log: ' + e.message);
  }
}

// The newest rows of a log tab as objects (log tabs are only ever appended to).
function act_tail_(tab, n) {
  var sh = db_sheet_(tab);
  var last = sh.getLastRow(), width = sh.getLastColumn();
  if (last < 2 || !width) return [];
  var headers = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
  var start = Math.max(2, last - n + 1);
  return sh.getRange(start, 1, last - start + 1, width).getValues().map(function (r) {
    var o = {};
    headers.forEach(function (h, i) { if (h) o[h] = r[i]; });
    return o;
  });
}

// opts: {kind: signins|changes|cards|people, days, q, tab}
function api_activity(sessionId, opts) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    opts = opts || {};
    var kind = ACTIVITY_KINDS.indexOf(opts.kind) >= 0 ? opts.kind : 'signins';
    var people = db_all('People');
    var now = Date.now();
    var names = activityNames(people, db_all('Households'));
    if (kind === 'people') {
      return { kind: kind, people: activityLastSeen(people, act_tail_('SignIns', 20000), now, names) };
    }
    var tab = { signins: 'SignIns', changes: 'Audit', cards: 'AccessLog' }[kind];
    var raw = act_tail_(tab, ACTIVITY_TAIL_);
    var days = Number(opts.days) || 0;
    var list = activityList(raw, names, { kind: kind, since: days ? now - days * 86400000 : 0, q: opts.q, tab: opts.tab });
    var tabs = kind === 'changes' ? Object.keys(raw.reduce(function (m, r) { if (r.tab) m[r.tab] = 1; return m; }, {})).sort() : [];
    return { kind: kind, rows: list.rows, more: list.more, tabs: tabs, oldest: raw.length ? new Date(raw[0].timestamp).getTime() || 0 : 0, capped: raw.length >= ACTIVITY_TAIL_ };
  });
}
