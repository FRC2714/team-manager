// Activity log: who signed in, what changed and who looked at emergency cards.
// Pure functions. The server reads the newest rows of SignIns, Audit and AccessLog and passes them here.

var ACTIVITY_KINDS = ['signins', 'changes', 'cards', 'people'];
var ACTIVITY_LIMIT = 500;

// Names for emails and ids, so the log shows people instead of addresses: {byEmail, byId}.
function activityNames(people, households) {
  var byEmail = {}, byId = {};
  (people || []).forEach(function (p) {
    var name = String((p.preferred_name || p.first || '') + ' ' + (p.last || '')).trim() || p.person_id;
    byId[p.person_id] = name;
    [p.team_email, p.personal_email].forEach(function (e) {
      e = String(e || '').trim().toLowerCase();
      if (e && !byEmail[e]) byEmail[e] = { person_id: p.person_id, name: name };
    });
  });
  // Guardians may sign in with a Google account listed only on the household.
  (households || []).forEach(function (h) {
    var gid = h.primary_guardian_id;
    if (!gid || !byId[gid]) return;
    String(h.signin_emails || '').split(',').forEach(function (e) {
      e = e.trim().toLowerCase();
      if (e && !byEmail[e]) byEmail[e] = { person_id: gid, name: byId[gid] + ' (family account)' };
    });
  });
  return { byEmail: byEmail, byId: byId };
}

// Who an actor is: a person's name, a scheduled job, or the email itself.
function activityWho(actor, names) {
  var a = String(actor || '').trim();
  if (!a) return { name: 'Unknown', person_id: '' };
  if (/^system/.test(a) || a.indexOf('@') < 0) {
    var job = a.replace(/^system:?/, '').trim();
    return { name: job ? 'Automatic (' + job.replace(/_/g, ' ') + ')' : 'Automatic', person_id: '' };
  }
  var hit = names.byEmail[a.toLowerCase()];
  return hit ? { name: hit.name, person_id: hit.person_id } : { name: a, person_id: '' };
}

// One plain sentence for an Audit row.
function activityChangeText(row, names) {
  var tab = String(row.tab || ''), id = String(row.row_id || ''), field = String(row.field || '');
  var label = names.byId[id] ? id + ' (' + names.byId[id] + ')' : id;
  if (field === '(row)') return (row.new === 'deleted' ? 'Deleted ' : 'Added ') + tab + ' ' + label;
  var oldV = activityShort_(row.old), newV = activityShort_(row.new);
  return tab + ' ' + label + ': ' + field.replace(/_/g, ' ') + (oldV ? ' from "' + oldV + '"' : '') + ' to ' + (newV ? '"' + newV + '"' : 'blank');
}

function activityShort_(v) {
  var s = String(v === undefined || v === null ? '' : v);
  return s.length > 120 ? s.slice(0, 117) + '...' : s;
}

function activityTime_(v) {
  var t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return isNaN(t) ? 0 : t;
}

// Rows of one kind, newest first, filtered. opts: {kind, since (ms), q, tab, limit}.
// Returns {rows: [{at, who, person_id, text, tone}], more}.
function activityList(raw, names, opts) {
  opts = opts || {};
  var since = Number(opts.since) || 0, q = String(opts.q || '').trim().toLowerCase(), tab = String(opts.tab || '');
  var limit = Number(opts.limit) || ACTIVITY_LIMIT;
  var out = [];
  for (var i = raw.length - 1; i >= 0; i--) {
    var r = raw[i], at = activityTime_(r.timestamp);
    if (since && at < since) continue;
    var item = activityItem_(r, names, opts.kind);
    if (!item) continue;
    if (tab && opts.kind === 'changes' && r.tab !== tab) continue;
    if (q && (item.who + ' ' + item.email + ' ' + item.text).toLowerCase().indexOf(q) < 0) continue;
    item.at = at;
    out.push(item);
  }
  out.sort(function (a, b) { return b.at - a.at; });
  return { rows: out.slice(0, limit), more: out.length > limit };
}

function activityItem_(r, names, kind) {
  if (kind === 'signins') {
    var who = r.person_id && names.byId[r.person_id] ? { name: names.byId[r.person_id], person_id: r.person_id } : activityWho(r.email, names);
    var how = r.method === 'team_account' ? 'team account' : 'Google';
    var text = r.event === 'sign_out' ? 'Signed out'
      : r.event === 'refused' ? 'Sign-in refused: ' + activityReason(r.detail)
      : 'Signed in with ' + how + (r.roles ? ' as ' + String(r.roles).replace(/,/g, ', ').replace(/_/g, ' ') : '');
    return { who: who.name, person_id: who.person_id, email: String(r.email || ''), text: text, tone: r.event === 'refused' ? 'bad' : '' };
  }
  if (kind === 'changes') {
    var w = activityWho(r.user, names);
    return { who: w.name, person_id: w.person_id, email: String(r.user || ''), text: activityChangeText(r, names), tab: String(r.tab || ''), tone: '' };
  }
  if (kind === 'cards') {
    var v = activityWho(r.viewer_email, names);
    var whose = names.byId[r.person_id] || r.person_id;
    return { who: v.name, person_id: v.person_id, email: String(r.viewer_email || ''), text: activityCardText_(r.action) + ' ' + whose, tone: '' };
  }
  return null;
}

function activityCardText_(action) {
  var a = String(action || 'view');
  if (a === 'view') return 'Opened the emergency card of';
  if (a === 'print' || a === 'pdf') return 'Printed the emergency card of';
  return 'Emergency card (' + a.replace(/_/g, ' ') + '):';
}

// Why a sign-in was refused, in plain words.
function activityReason(code) {
  var c = String(code || '');
  return ({
    not_on_roster: 'not on the roster',
    invalid_token: 'Google did not confirm the account',
    stale_nonce: 'the sign-in link was old or used twice',
    no_nonce: 'the sign-in link was incomplete',
    wrong_audience: 'the sign-in was meant for another app',
    email_not_verified: 'the Google email is not verified',
    expired: 'the sign-in had expired'
  })[c] || (c ? c.replace(/_/g, ' ') : 'unknown reason');
}

// Last sign-in for each active person, never-signed-in first. people: People rows; signIns: SignIns rows;
// names: from activityNames, for family accounts that have no person on the sign-in row.
// Returns [{person_id, name, type, last (ms or 0), count30}].
function activityLastSeen(people, signIns, now, names) {
  var last = {}, count = {}, monthAgo = Number(now) - 30 * 86400000;
  (signIns || []).forEach(function (r) {
    if (r.event !== 'sign_in') return;
    var hit = !r.person_id && names && names.byEmail[String(r.email || '').toLowerCase()];
    var id = r.person_id || (hit && hit.person_id);
    if (!id) return;
    var at = activityTime_(r.timestamp);
    if (at > (last[id] || 0)) last[id] = at;
    if (at >= monthAgo) count[id] = (count[id] || 0) + 1;
  });
  return (people || []).filter(function (p) { return p.status === 'active' && ['student', 'mentor', 'parent'].indexOf(p.type) >= 0; })
    .map(function (p) {
      return { person_id: p.person_id, name: String((p.preferred_name || p.first || '') + ' ' + (p.last || '')).trim(), type: p.type, last: last[p.person_id] || 0, count30: count[p.person_id] || 0 };
    })
    .sort(function (a, b) { return (a.last - b.last) || a.name.localeCompare(b.name); });
}

if (typeof module !== 'undefined') module.exports = { ACTIVITY_KINDS, ACTIVITY_LIMIT, activityNames, activityWho, activityChangeText, activityList, activityReason, activityLastSeen };
