// Attendance follow-up and the shop kiosk (CLAUDE.md section 8). Pure functions.

// People whose last n tracked team meetings were all no_response. Skips anyone with fewer than n.
// closedEvents: [{event_id, start (Date or ISO)}] for team meetings whose attendance was finalized.
// attendance: Attendance rows. people: People rows (active students and mentors are considered).
// Returns {students: [{person_id, name}], mentors: [...]} sorted by name.
function noResponseList(closedEvents, attendance, people, n) {
  n = Number(n) || 3;
  var order = {};
  closedEvents.slice().sort(function (a, b) { return new Date(b.start) - new Date(a.start); })
    .forEach(function (e, i) { order[e.event_id] = i; });
  var byPerson = {};
  attendance.forEach(function (a) {
    if (!(a.event_id in order)) return;
    (byPerson[a.person_id] = byPerson[a.person_id] || []).push(a);
  });
  var out = { students: [], mentors: [] };
  people.forEach(function (p) {
    if (p.status !== 'active' || (p.type !== 'student' && p.type !== 'mentor')) return;
    var rows = (byPerson[p.person_id] || []).sort(function (a, b) { return order[a.event_id] - order[b.event_id]; }).slice(0, n);
    if (rows.length < n) return;
    if (!rows.every(function (a) { return (a.rsvp || 'no_response') === 'no_response' && !a.checked_in_at; })) return;
    var name = ((p.preferred_name || p.first || '') + ' ' + (p.last || '')).trim() || p.person_id;
    out[p.type === 'student' ? 'students' : 'mentors'].push({ person_id: p.person_id, name: name });
  });
  var byName = function (a, b) { return a.name.localeCompare(b.name); };
  out.students.sort(byName); out.mentors.sort(byName);
  return out;
}

// Message for #mentors. Names only; no contact details.
function noResponseMessage(list, n) {
  var lines = ['**No response to the last ' + n + ' team meetings**'];
  if (!list.students.length && !list.mentors.length) return lines.concat('Everyone has responded at least once. Nice.').join('\n');
  if (list.students.length) lines.push('Students: ' + list.students.map(function (x) { return x.name; }).join(', '));
  if (list.mentors.length) lines.push('Mentors: ' + list.mentors.map(function (x) { return x.name; }).join(', '));
  lines.push('A quick check-in from a mentor helps. People not linked to Discord can only answer in the web app.');
  return lines.join('\n');
}

// Team events the shop kiosk offers right now: active team_meeting events (not multi-day parents) that
// started up to `beforeMin` minutes from now or are underway, until `afterMin` minutes after they end.
// timing(e) -> {start: Date, end: Date}. Sorted by start.
function kioskEvents(events, now, timing, beforeMin, afterMin) {
  beforeMin = beforeMin == null ? 120 : beforeMin;
  afterMin = afterMin == null ? 120 : afterMin;
  var t = now.getTime();
  return events.filter(function (e) {
    if (e.calendar_role !== 'team_meeting' || e.status === 'cancelled' || e.meeting_type === 'multi_day') return false;
    var w = timing(e);
    return t >= w.start.getTime() - beforeMin * 60000 && t <= w.end.getTime() + afterMin * 60000;
  }).sort(function (a, b) { return timing(a).start - timing(b).start; });
}

// What a kiosk tap does for one person: 'in' if not checked in (or already checked out, starting again),
// 'out' if checked in and not out. Returns {action, patch}.
function kioskTap(row, now) {
  if (!row || !row.checked_in_at || row.checked_out_at) {
    return { action: 'in', patch: { checked_in_at: now, checked_out_at: '' } };
  }
  return { action: 'out', patch: { checked_out_at: now } };
}

if (typeof module !== 'undefined') module.exports = { noResponseList, noResponseMessage, kioskEvents, kioskTap };
