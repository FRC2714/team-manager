// New events made in the web app by managers and admins (Calendar page, "New event").
// The audience picks which Google Calendar the event goes on; calendarSync then treats it like any other event
// (check-in post and attendance for the team calendar). An optional Discord announcement goes out right away.

var EVENT_AUDIENCES = [
  { key: 'team', role: 'team_meeting', label: 'Whole team (attendance is taken)' },
  { key: 'info', role: 'informational', label: 'Whole team, for information only' },
  { key: 'mentors', role: 'mentor', label: 'Mentors only' }
];

function eventAudience(key) { return EVENT_AUDIENCES.filter(function (a) { return a.key === key; })[0] || null; }

// input: { audience, title, date, allDay, start, end, endDate, location, description, optional, meals,
//          repeat ('' | 'weekly' | 'biweekly'), repeatDays (['MO', 'TH'], default the date's weekday), repeatUntil (ymd) }
// Returns { errors } (field -> text) or { audience, role, resource } where resource is a Calendar API event.
function buildCalendarEvent(input, todayYmd, tz) {
  input = input || {};
  var errors = {}, aud = eventAudience(input.audience);
  var title = String(input.title || '').replace(/\[(MEALS|OPTIONAL)\]/gi, '').replace(/\s{2,}/g, ' ').trim();
  var date = String(input.date || ''), allDay = input.allDay === true;
  var isYmd = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s); }, isTime = function (s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s); };
  if (!aud) errors.audience = 'Pick who the event is for.';
  if (!title) errors.title = 'Give the event a title.';
  else if (title.length > 150) errors.title = 'Keep the title under 150 characters.';
  if (!isYmd(date)) errors.date = 'Pick a date.';
  else if (todayYmd && date < todayYmd) errors.date = 'That date has passed.';
  var endDate = date, start = String(input.start || ''), end = String(input.end || '');
  if (allDay) {
    endDate = String(input.endDate || '') || date;
    if (!isYmd(endDate)) errors.endDate = 'Pick the last day, or leave it blank for one day.';
    else if (isYmd(date) && endDate < date) errors.endDate = 'The last day cannot be before the first.';
    else if (isYmd(date) && ymdDiffDays(date, endDate) > 13) errors.endDate = 'Events can span up to 14 days.';
  } else {
    if (!isTime(start)) errors.start = 'Pick a start time.';
    if (!isTime(end)) errors.end = 'Pick an end time.';
    else if (isTime(start) && end <= start) errors.end = 'The end has to be after the start, on the same day.';
  }
  if (String(input.description || '').length > 4000) errors.description = 'Keep the description under 4000 characters.';
  var repeat = String(input.repeat || ''), until = String(input.repeatUntil || '');
  var days = (Array.isArray(input.repeatDays) ? input.repeatDays : String(input.repeatDays || '').split(','))
    .map(function (d) { return String(d).trim().toUpperCase(); }).filter(function (d, i, a) { return EVENT_WEEKDAYS.indexOf(d) >= 0 && a.indexOf(d) === i; });
  if (repeat && repeat !== 'weekly' && repeat !== 'biweekly') errors.repeat = 'Pick how often it repeats.';
  else if (repeat) {
    if (allDay && endDate !== date) errors.repeat = 'Events that span several days cannot repeat. Make one per weekend instead.';
    if (!isYmd(until)) errors.repeatUntil = 'Pick the last date it repeats.';
    else if (isYmd(date) && until <= date) errors.repeatUntil = 'The last date has to be after the first.';
    else if (isYmd(date) && ymdDiffDays(date, until) > 366) errors.repeatUntil = 'Repeats can run up to a year. Add another series after that.';
  }
  if (Object.keys(errors).length) return { errors: errors };

  var team = aud.role === 'team_meeting';
  var summary = title + (team && input.optional === true ? ' [OPTIONAL]' : '') + (team && input.meals === true ? ' [MEALS]' : '');
  var resource = { summary: summary };
  var loc = String(input.location || '').trim(), desc = String(input.description || '').trim();
  if (loc) resource.location = loc;
  if (desc) resource.description = desc;
  if (allDay) {
    resource.start = { date: date };
    resource.end = { date: ymdAddDays(endDate, 1) }; // Google's all-day end is the day after
  } else {
    resource.start = { dateTime: atTime(date, start, tz).toISOString(), timeZone: tz };
    resource.end = { dateTime: atTime(date, end, tz).toISOString(), timeZone: tz };
  }
  if (repeat) {
    var first = EVENT_WEEKDAYS[new Date(date + 'T12:00:00Z').getUTCDay()];
    if (!days.length) days = [first];
    // UNTIL is inclusive: for timed events, the end of the last day in team time, in UTC.
    var untilStamp = allDay ? until.replace(/-/g, '') : atTime(ymdAddDays(until, 1), '00:00', tz).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    resource.recurrence = ['RRULE:FREQ=WEEKLY;' + (repeat === 'biweekly' ? 'INTERVAL=2;' : '') + 'BYDAY=' + days.sort(function (a, b) { return EVENT_WEEKDAYS.indexOf(a) - EVENT_WEEKDAYS.indexOf(b); }).join(',') + ';UNTIL=' + untilStamp];
  }
  return { audience: aud, role: aud.role, resource: resource };
}

var EVENT_WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
var EVENT_DAY_NAMES = { SU: 'Sunday', MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday' };

// Plain words for a recurrence line we made, e.g. "Every Tuesday and Thursday until Mar 31".
function describeRepeat(rrule, untilYmd) {
  var m = /BYDAY=([A-Z,]+)/.exec(String(rrule || ''));
  if (!m) return '';
  var names = m[1].split(',').map(function (d) { return EVENT_DAY_NAMES[d]; }).filter(Boolean);
  var list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  var until = /^\d{4}-\d{2}-\d{2}$/.test(untilYmd || '') ? new Date(untilYmd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '';
  return (/INTERVAL=2/.test(rrule) ? 'Every other ' : 'Every ') + list + (until ? ' until ' + until : '');
}

// Google names each occurrence of a repeating event <series id>_<date or UTC time>. Returns the series id, or ''.
function seriesIdOf(gcalId) {
  var m = /^(.+)_(\d{8}(T\d{6}Z)?)$/.exec(String(gcalId || '').split('#')[0]);
  return m ? m[1] : '';
}

// Ends a series before the occurrence that starts at startIso (timed) or on startYmd (all day).
// recurrence: the series' Calendar API recurrence lines. Any COUNT or UNTIL is replaced.
function endSeriesBefore(recurrence, occurrence) {
  var stamp = occurrence.allDay
    ? ymdAddDays(occurrence.startYmd, -1).replace(/-/g, '')
    : new Date(new Date(occurrence.startIso).getTime() - 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return (recurrence || []).map(function (line) {
    if (!/^RRULE:/.test(line)) return line;
    var parts = line.slice(6).split(';').filter(function (p) { return p && !/^(UNTIL|COUNT)=/.test(p); });
    return 'RRULE:' + parts.concat(['UNTIL=' + stamp]).join(';');
  });
}

// The Discord announcement for a new event. when: formatted date and time. mention: ping @everyone.
function eventAnnouncement(o) {
  var lines = ['**When:** ' + o.when];
  if (o.repeats) lines.push('**Repeats:** ' + o.repeats);
  if (o.location) lines.push('**Where:** ' + o.location);
  if (o.description) {
    var d = String(o.description);
    lines.push('', d.length > 1500 ? d.slice(0, 1500) + '...' : d);
  }
  if (o.role === 'team_meeting') {
    lines.push('', o.required ? 'Attendance is required.' : 'Attendance is optional.');
    lines.push('A check-in post goes up before the event: react there to RSVP' + (o.appUrl ? ', or RSVP on the web: ' + o.appUrl + '#calendar' : '') + '.');
  } else if (o.appUrl) {
    lines.push('', 'Team calendar: ' + o.appUrl + '#calendar');
  }
  var embed = { title: o.title, description: lines.join('\n'), color: o.role === 'mentor' ? 0x6a1b9a : o.role === 'informational' ? 0x57534e : 0xc2410c };
  if (o.link) embed.url = o.link;
  return {
    content: (o.mention ? '@everyone ' : '') + (o.role === 'informational' ? 'Added to the calendar' : 'New event'),
    embeds: [embed],
    allowed_mentions: { parse: o.mention ? ['everyone'] : [] }
  };
}

// Why an event cannot be cancelled from the web app, or '' if it can.
// ev: Events row; end: its end Date; finalized: attendance already closed for it (or one of its days).
function cancelBlock(ev, end, now, finalized) {
  if (!ev) return 'That event is not on the calendar anymore.';
  if (ev.status === 'cancelled') return 'That event is already cancelled.';
  if (ev.meeting_type === 'multi_day_child') return 'Cancel the whole event, or change its dates in Google Calendar.';
  if (finalized) return 'Attendance for this event is already closed, so it cannot be cancelled.';
  if (end.getTime() < now.getTime()) return 'This event is over.';
  return '';
}

// Discord notice that an event is cancelled. o: {title, when, location, reason, role, mention, hadCheckin}
function eventCancellation(o) {
  var lines = ['~~**When:** ' + o.when + '~~'];
  if (o.location) lines.push('~~**Where:** ' + o.location + '~~');
  var reason = String(o.reason || '').trim();
  if (reason) lines.push('', reason.length > 1500 ? reason.slice(0, 1500) + '...' : reason);
  if (o.series) lines.push('', 'Every later one in this series is cancelled too' + (o.series > 1 ? ' (' + o.series + ' in all)' : '') + '.');
  if (o.hadCheckin) lines.push('', 'The check-in post for it is closed. No attendance is taken.');
  return {
    content: (o.mention ? '@everyone ' : '') + '**Cancelled:** ' + o.title,
    embeds: [{ title: 'Cancelled: ' + o.title, description: lines.join('\n'), color: 0x9e9e9e }],
    allowed_mentions: { parse: o.mention ? ['everyone'] : [] }
  };
}

if (typeof module !== 'undefined') module.exports = { EVENT_AUDIENCES, EVENT_WEEKDAYS, eventAudience, buildCalendarEvent, eventAnnouncement, cancelBlock, eventCancellation, seriesIdOf, endSeriesBefore, describeRepeat };
