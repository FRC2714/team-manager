// Weekly summaries (CLAUDE.md section 8). Pure.
// Team summary: Sunday 12:00, the 7 days starting the next day, edited in place all week.
// Mentor summary: Sunday 12:00, 14 days, includes events already underway, never edited.

// 'SUN 12:00' -> the most recent scheduled instant at or before now (team time).
function lastScheduled(spec, now, tz) {
  tz = tz || TEAM_TZ;
  var m = /^(SUN|MON|TUE|WED|THU|FRI|SAT)\s+(\d{1,2}:\d{2})$/i.exec(String(spec).trim());
  if (!m) throw new Error('Bad schedule: ' + spec);
  var want = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].indexOf(m[1].toUpperCase());
  var today = ymdOf(now, tz), dow = tzParts(now, tz).dow;
  var back = (dow - want + 7) % 7;
  var at = atTime(ymdAddDays(today, -back), m[2], tz);
  if (at.getTime() > now.getTime()) at = atTime(ymdAddDays(today, -back - 7), m[2], tz);
  return at;
}

// Window for a summary posted for the run at `scheduled`. Team: next day for 7 days. Mentor: from now for 14 days.
// Returns {start: Date, end: Date, startYmd, endYmd (inclusive)}.
function summaryWindow(kind, scheduled, tz) {
  tz = tz || TEAM_TZ;
  var day = ymdOf(scheduled, tz);
  if (kind === 'team') {
    var s = ymdAddDays(day, 1);
    return { start: atTime(s, '00:00', tz), end: atTime(ymdAddDays(s, 7), '00:00', tz), startYmd: s, endYmd: ymdAddDays(s, 6) };
  }
  return { start: scheduled, end: atTime(ymdAddDays(day, 15), '00:00', tz), startYmd: day, endYmd: ymdAddDays(day, 14) };
}

// Events for a summary. Multi-day children never listed (the parent is, once, with its range).
// Team: only events that start inside the window. Mentor: anything overlapping the window.
function summaryEvents(events, kind, win, roles, tz) {
  return events.filter(function (e) {
    if (e.meeting_type === 'multi_day_child' || roles.indexOf(e.calendar_role) < 0) return false;
    if (e.status === 'cancelled' && kind === 'mentor') return false;
    var t = eventTiming(e, tz);
    if (kind === 'team') return t.start.getTime() >= win.start.getTime() && t.start.getTime() < win.end.getTime();
    return t.end.getTime() > win.start.getTime() && t.start.getTime() < win.end.getTime();
  }).sort(function (a, b) { return eventTiming(a, tz).start.getTime() - eventTiming(b, tz).start.getTime(); });
}

function summaryLine(e, tz) {
  return formatWhen(eventTiming(e, tz), tz) + ' · ' + e.title + (e.location ? ' · ' + e.location : '');
}

// What a summary records about each event when it is first shown.
function summaryItem(e, tz) {
  return { event_id: e.event_id, line: summaryLine(e, tz), title: e.title, location: e.location || '', when: formatWhen(eventTiming(e, tz), tz) };
}

// Render a team summary against what it first showed.
// shown: [summaryItem] as first posted; current: events now in the window (summaryEvents) plus any
// shown events that moved out or were cancelled (pass all Events rows as byId to find them).
function renderTeamSummary(shown, current, byId, tz) {
  var lines = [];
  var shownIds = {};
  shown.forEach(function (s) {
    shownIds[s.event_id] = true;
    var e = byId[s.event_id];
    if (!e || e.status === 'cancelled') { lines.push('~~' + s.line + '~~ **Cancelled**'); return; }
    var now = summaryItem(e, tz);
    if (now.line === s.line) { lines.push(s.line); return; }
    var fields = [];
    if (now.when !== s.when) fields.push('time');
    if (now.title !== s.title) fields.push('title');
    if (now.location !== s.location) fields.push('location');
    lines.push('~~' + s.line + '~~');
    lines.push(now.line + ' (updated: ' + fields.join(', ') + ')');
  });
  current.forEach(function (e) {
    if (shownIds[e.event_id] || e.status === 'cancelled') return;
    lines.push('**New** ' + summaryLine(e, tz));
  });
  return lines;
}

function summaryHeader(kind, win) {
  var f = function (ymd) { var p = ymdParse(ymd); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.m - 1] + ' ' + p.d; };
  return (kind === 'team' ? '**This week on the team calendar**' : '**Next two weeks (mentors)**') + ' (' + f(win.startYmd) + ' to ' + f(win.endYmd) + ')';
}

if (typeof module !== 'undefined') module.exports = { lastScheduled, summaryWindow, summaryEvents, summaryLine, summaryItem, renderTeamSummary, summaryHeader };
