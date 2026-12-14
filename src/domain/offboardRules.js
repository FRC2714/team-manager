// People leaving the team, data retention and the yearly rollover (CLAUDE.md sections 9, 13, 15). Pure.

var RETENTION_DAYS = 90;
var ROLLOVER_STEPS = ['backup', 'archive', 'graduates', 'season'];

function hasLeft(p) { return p.status === 'inactive' || p.status === 'alumni'; }

// When did each person leave? Stamps today on people newly marked inactive or alumni, and clears it if they are back.
function leftDateChanges(people, todayYmd) {
  return people.filter(function (p) { return hasLeft(p) ? !toYmd(p.left_date) : p.status === 'active' && !!p.left_date; })
    .map(function (p) { return { person_id: p.person_id, left_date: hasLeft(p) ? todayYmd : '' }; });
}

// Accounts queue rows for people gone longer than the grace period: first a reminder to move their Drive files, then,
// once that is done or skipped, suspending the team account. Staff are never suggested. A manager approves each.
// rows: Provisioning rows. Returns {add: [row], cancel: [prov_id]} (cancel: they came back).
function planOffboarding(people, rolesRows, rows, todayYmd, graceDays) {
  var out = { add: [], cancel: [] }, staff = {}, byId = {};
  rolesRows.forEach(function (r) { if (parseList(r.roles).some(function (x) { return ['mentor', 'manager', 'admin'].indexOf(x) >= 0; })) staff[r.person_id] = true; });
  people.forEach(function (p) { byId[p.person_id] = p; });
  var ours = rows.filter(function (r) { return r.action === 'transfer_drive' || r.action === 'suspend_user'; });
  ours.forEach(function (r) {
    if ((r.status === 'pending' || r.status === 'approved') && !(byId[r.person_id] && hasLeft(byId[r.person_id]))) out.cancel.push(r.prov_id);
  });
  people.forEach(function (p) {
    var left = toYmd(p.left_date);
    if (!hasLeft(p) || !p.team_email || !left || staff[p.person_id] || ymdDiffDays(left, todayYmd) < graceDays) return;
    var since = function (action) { return ours.filter(function (r) { return r.person_id === p.person_id && r.action === action && toYmd(r.created_at) >= left; }); };
    var add = function (action) { out.add.push({ person_id: p.person_id, service: 'workspace', action: action, target: p.team_email, reason: 'Offboarding: left ' + left, status: 'pending' }); };
    var move = since('transfer_drive'), suspend = since('suspend_user');
    if (!move.length) return add('transfer_drive');
    if (!suspend.length && move.some(function (r) { return r.status === 'done' || r.status === 'skipped'; })) add('suspend_user');
  });
  return out;
}

// People whose medical, insurance and consent records are past the retention limit.
// restrictedIds: {person_id: how many rows}. Returns [{person, left, rows, due}]; due is false until day 90.
function retentionList(people, restrictedIds, todayYmd) {
  return people.filter(function (p) { return hasLeft(p) && toYmd(p.left_date) && restrictedIds[p.person_id]; }).map(function (p) {
    var left = toYmd(p.left_date);
    return { person: p, left: left, rows: restrictedIds[p.person_id], deleteOn: ymdAddDays(left, RETENTION_DAYS), due: ymdDiffDays(left, todayYmd) >= RETENTION_DAYS };
  }).sort(function (a, b) { return a.left < b.left ? -1 : 1; });
}

// Drive file ids in the insurance rows being deleted that no remaining row still uses (siblings often share a card).
function orphanCardFiles(gone, kept) {
  var ids = function (rows) {
    var out = {};
    rows.forEach(function (r) { [r.card_front_link, r.card_back_link].forEach(function (u) { var m = /[-\w]{25,}/.exec(String(u || '')); if (m) out[m[0]] = true; }); });
    return out;
  };
  var keep = ids(kept);
  return Object.keys(ids(gone)).filter(function (id) { return !keep[id]; });
}

// ---------- Season rollover ----------

// Open from June 1 of the season's last year, so it cannot be started by accident in the middle of a season.
function rolloverOpen(season, todayYmd) { return todayYmd >= season + '-06-01'; }

function graduates(people, season) {
  return people.filter(function (p) { return p.type === 'student' && p.status === 'active' && Number(p.grad_year) > 0 && Number(p.grad_year) <= Number(season); });
}

// Which rows move to the season file. Open purchases, unfinished parts and anything still being worked on stay.
// tables: {Attendance, Purchases, FabJobs, StatusHistory, CheckinPosts, Events}. Returns {tab: [id]}.
function archivePlan(tables, nowMs) {
  var ended = {}, open = {}, archivedJobs = {}, liveJobs = {};
  tables.Events.forEach(function (e) { var t = eventTiming(e, TEAM_TZ).end.getTime(); if (t < nowMs || e.status === 'cancelled') ended[e.event_id] = true; });
  tables.CheckinPosts.forEach(function (p) { if (p.status === 'open' || p.status === 'failed') open[p.event_id] = true; });
  var known = {}; tables.Events.forEach(function (e) { known[e.event_id] = true; });
  var past = function (id) { return (ended[id] || !known[id]) && !open[id]; };
  tables.FabJobs.forEach(function (j) { (j.status === 'done' ? archivedJobs : liveJobs)[j.job_id] = true; });
  return {
    Attendance: tables.Attendance.filter(function (a) { return past(a.event_id); }).map(function (a) { return a.attendance_id; }),
    Purchases: tables.Purchases.filter(function (p) { return ['closed', 'rejected', 'cancelled'].indexOf(p.status) >= 0; }).map(function (p) { return p.req_id; }),
    StatusHistory: tables.StatusHistory.filter(function (h) { return !liveJobs[h.job_id]; }).map(function (h) { return h.history_id; }),
    FabJobs: Object.keys(archivedJobs),
    CheckinPosts: tables.CheckinPosts.filter(function (p) { return (p.status === 'closed' || p.status === 'cancelled') && past(p.event_id); }).map(function (p) { return p.post_id; })
  };
}

if (typeof module !== 'undefined') module.exports = { RETENTION_DAYS, ROLLOVER_STEPS, hasLeft, leftDateChanges, planOffboarding, retentionList, orphanCardFiles, rolloverOpen, graduates, archivePlan };
