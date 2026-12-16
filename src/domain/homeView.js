// Home page summaries: what is waiting on this person, and how far along the team is.

// parts: whichever module payloads the caller may see {purchases, fab, provisioning, posts, findings: count, chaperones: count}; missing ones are skipped.
// Returns [{key, label, count, href, tone}] with a count above zero, most urgent first.
function homeTodos(parts) {
  var out = [];
  var add = function (key, label, count, href, tone) { if (count > 0) out.push({ key: key, label: label, count: count, href: href, tone: tone }); };
  if (parts.posts) add('posts', 'Attendance posts that failed to close', parts.posts.posts.filter(function (p) { return p.status === 'failed'; }).length, '#attendance', 'bad');
  add('findings', 'Youth protection findings to review', parts.findings || 0, '#compliance', 'bad');
  add('chaperones', 'Chaperones to confirm', parts.chaperones || 0, '#help', 'warn');
  add('help', 'Open spots you could help with in the next 2 weeks', parts.help || 0, '#help', 'info');
  if (parts.purchases) {
    add('approve', 'Purchase requests to approve', parts.purchases.requests.filter(function (p) { return p.actions.indexOf('approve') >= 0; }).length, '#purchases', 'warn');
  }
  if (parts.fab) {
    if (parts.fab.isLead) add('review', 'Fab jobs to review', parts.fab.jobs.filter(function (j) { return j.status === 'review'; }).length, '#fab', 'warn');
    add('sent_back', 'Parts of yours sent back', parts.fab.jobs.filter(function (j) { return j.mine && j.send_back_reason && j.status !== 'done' && j.status !== 'review'; }).length, '#fab', 'bad');
    if (parts.fab.isLead) add('down', 'Machines down', parts.fab.machines.filter(function (m) { return m.status === 'maintenance'; }).length, '#fab/machines', 'bad');
  }
  if (parts.provisioning) {
    add('access', 'Account changes to approve', parts.provisioning.open.filter(function (r) { return r.status === 'pending'; }).length, '#provisioning', 'info');
    add('access_run', 'Approved account changes to run', parts.provisioning.open.filter(function (r) { return r.status === 'approved'; }).length, '#provisioning', 'info');
    add('onshape', 'People to add in Onshape', parts.provisioning.onshape.length, '#provisioning', 'info');
  }
  return out;
}

// rows: readiness rows {items: [{label, ok}]}. Returns {total, ready, gaps: [{label, count}]}, most common gaps first.
function homeReadiness(rows) {
  var counts = {}, ready = 0;
  rows.forEach(function (r) {
    var missing = r.items.filter(function (i) { return !i.ok; });
    if (!missing.length) ready++;
    missing.forEach(function (i) { counts[i.label] = (counts[i.label] || 0) + 1; });
  });
  return { total: rows.length, ready: ready,
    gaps: Object.keys(counts).map(function (l) { return { label: l, count: counts[l] }; })
      .sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); }) };
}

// The next few events that have not ended and are not cancelled.
function homeUpcoming(events, nowMs, limit) {
  return events.filter(function (e) { return e.status !== 'cancelled' && new Date(e.end).getTime() > nowMs; }).slice(0, limit);
}

if (typeof module !== 'undefined') module.exports = { homeTodos, homeReadiness, homeUpcoming };
