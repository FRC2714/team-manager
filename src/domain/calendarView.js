// Web calendar, RSVP and meal signup rules (CLAUDE.md section 8). Pure.

// Calendar roles a signed-in person can see. Mentor-only events are for adults with a mentor or manager role.
function visibleCalendarRoles(access) {
  var roles = ['team_meeting', 'informational'];
  if (isManager(access) || hasRole(access, 'mentor')) roles.push('mentor');
  return roles;
}

// Timing for an Events row, from its snapshot: {type, start: Date, end: Date, date: 'YYYY-MM-DD' or ''}.
// For all-day kinds start is midnight team time on the first day and end is midnight after the last day.
function eventTiming(row, tz) {
  tz = tz || TEAM_TZ;
  var snap = typeof row.last_synced_snapshot === 'string' ? JSON.parse(row.last_synced_snapshot || '{}') : (row.last_synced_snapshot || {});
  var allDay = /^\d{4}-\d{2}-\d{2}$/.test(String(snap.start || ''));
  if (allDay) {
    return { type: row.meeting_type, date: snap.start, start: atTime(snap.start, '00:00', tz), end: atTime(snap.end, '00:00', tz) };
  }
  return { type: row.meeting_type, date: '', start: new Date(snap.start), end: new Date(snap.end) };
}

// Events that take attendance: Team Meetings, not cancelled, not a multi-day parent, and for students or
// mentors (a parents-only event takes none).
function takesAttendance(row) {
  return row.calendar_role === 'team_meeting' && row.status !== 'cancelled' && row.meeting_type !== 'multi_day' && eventForTakesAttendance(row.audience);
}

// RSVP is open until the check-in cutoff, and closed once attendance was finalized.
function rsvpOpen(row, now, lateTime, finalized, tz) {
  if (!takesAttendance(row) || finalized) return false;
  var t = eventTiming(row, tz);
  return now.getTime() < cutoffAt(t, lateTime, tz).getTime();
}

// Whose RSVP this person can set: themselves (a student or adult on the roster) and, for guardians,
// the active students in their households.
function rsvpTargets(access, people) {
  var out = [];
  people.forEach(function (p) {
    if (p.status !== 'active') return;
    if (p.person_id === access.person_id && (p.type === 'student' || p.type === 'mentor')) out.push(p);
    else if (p.type === 'student' && (access.householdIds || []).indexOf(p.household_id) >= 0) out.push(p);
  });
  return out;
}

// Meal headcount from RSVPs. Allergies are never shown, only how many attending have dietary notes.
// attending: [person_id]; dietaryIds: {person_id: true} for people with allergies on file.
function mealSummary(attending, dietaryIds) {
  var dietary = attending.filter(function (id) { return dietaryIds[id]; }).length;
  return { headcount: attending.length, dietary: dietary, note: dietary ? dietary + ' with dietary needs, see lead mentor' : '' };
}

if (typeof module !== 'undefined') module.exports = { visibleCalendarRoles, eventTiming, takesAttendance, rsvpOpen, rsvpTargets, mealSummary };
