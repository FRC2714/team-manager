// Who an event is for (Calendar page, "Who's it for"). Pure.
// An event's audience is a comma list of: students, leads (student leaders: captains and subteam leads, the
// student_lead role), mentors, parents, sub:<Subteam>. Blank means the old
// default: everyone who can see that calendar, with active students and mentors on the attendance roster.
// The list is kept on the Google event (extendedProperties.private.team_manager_for) and copied to Events.audience.

var EVENT_FOR_BASE = ['students', 'leads', 'mentors', 'parents'];

function eventForList(v) {
  return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(function (s, i, a) {
    return s && a.indexOf(s) === i && (EVENT_FOR_BASE.indexOf(s) >= 0 || /^sub:\S/.test(s));
  });
}

// Checks the picks against the subteams that exist. Returns {list, error}.
function eventForPick(picks, subteams) {
  var list = eventForList((Array.isArray(picks) ? picks : String(picks || '').split(',')).join(','));
  var bad = list.filter(function (k) { return /^sub:/.test(k) && (subteams || []).indexOf(k.slice(4)) < 0; });
  if (bad.length) return { list: [], error: 'Unknown subteam: ' + bad.map(function (k) { return k.slice(4); }).join(', ') };
  if (!list.length) return { list: [], error: 'Pick at least one group.' };
  return { list: list, error: '' };
}

// What the audience is read from on a Google event.
function eventForOf(item) {
  var p = item && item.extendedProperties && item.extendedProperties.private;
  return eventForList(p && p.team_manager_for).join(',');
}

// Google Group emails to add as guests. groups: {students, mentors, parents}, subteamGroups: {Subteam: email}.
function eventForGuests(list, groups, subteamGroups) {
  var out = [];
  eventForList(list.join ? list.join(',') : list).forEach(function (k) {
    var g = /^sub:/.test(k) ? (subteamGroups || {})[k.slice(4)] : (groups || {})[k];
    if (g && out.indexOf(g) < 0) out.push(g);
  });
  return out;
}

// Which Google Groups can see each team calendar. Events reach people through the shared calendar instead of
// per-event guests (Google caps outside guests per account; decided 2026-12-16). role: Calendars.role.
function calendarShareGroups(role, groups) {
  var keys = role === 'mentor' ? ['mentors'] : role === 'team_meeting' || role === 'informational' ? ['students', 'parents', 'mentors'] : [];
  var out = [];
  keys.forEach(function (k) { var g = String((groups || {})[k] || '').trim().toLowerCase(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

// Groups from `wanted` with no access rule on the calendar yet. acl: Calendar.Acl.list items.
function calendarSharesMissing(acl, wanted) {
  var have = {};
  (acl || []).forEach(function (r) { if (r.scope && r.role && r.role !== 'none' && r.role !== 'freeBusyReader') have[String(r.scope.value || '').toLowerCase()] = true; });
  return wanted.filter(function (g) { return !have[g]; });
}

// True when the audience includes students or mentors, the people attendance is taken for.
function eventForTakesAttendance(audience) {
  var l = eventForList(audience);
  return !l.length || l.some(function (k) { return k === 'students' || k === 'leads' || k === 'mentors' || /^sub:/.test(k); });
}

// Is this person on the attendance roster for an event with this audience? p: People row (active), with
// p.isLead true for student leaders (set by the server from the Roles tab).
function eventForOnRoster(audience, p) {
  var l = eventForList(audience);
  if (p.type === 'mentor') return !l.length || l.indexOf('mentors') >= 0;
  if (p.type === 'student') return !l.length || l.indexOf('students') >= 0 || (!!p.subteam && l.indexOf('sub:' + p.subteam) >= 0) || (!!p.isLead && l.indexOf('leads') >= 0);
  return false;
}

// Should this viewer see the event in the app? staff (mentors, managers, admins) see everything they can
// already see; students see student and their own subteam's events; guardians see parent events and
// events their students are on the roster for. kids: the viewer's active students (People rows).
function eventForVisible(audience, viewer) {
  var l = eventForList(audience);
  if (!l.length || viewer.staff) return true;
  if (viewer.person && eventForOnRoster(audience, viewer.person)) return true;
  if (viewer.guardian && l.indexOf('parents') >= 0) return true;
  return (viewer.kids || []).some(function (k) { return eventForOnRoster(audience, k); });
}

// Short label for the page, e.g. "Students, Mentors, Business".
function eventForLabel(audience) {
  return eventForList(audience).map(function (k) { return /^sub:/.test(k) ? k.slice(4) : k === 'leads' ? 'Student leaders' : k.charAt(0).toUpperCase() + k.slice(1); }).join(', ');
}

if (typeof module !== 'undefined') module.exports = { EVENT_FOR_BASE, eventForList, eventForPick, eventForOf, eventForGuests, calendarShareGroups, calendarSharesMissing, eventForTakesAttendance, eventForOnRoster, eventForVisible, eventForLabel };
