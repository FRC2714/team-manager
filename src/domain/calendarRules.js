// Calendar rules (CLAUDE.md section 8): meeting type, title tags, check-in post time, multi-day children.
// Events use Google Calendar shape: start/end are {dateTime} (timed) or {date} (all-day, end exclusive).

function meetingType(ev) {
  if (ev.start && ev.start.dateTime) return 'hourly';
  if (!ev.start || !ev.start.date || !ev.end || !ev.end.date) throw new Error('Event has no start or end');
  return ymdDiffDays(ev.start.date, ev.end.date) > 1 ? 'multi_day' : 'all_day';
}

// [MEALS] creates meal slots; [OPTIONAL] makes a Team Meetings event not required. Tags are removed from the shown title.
function parseTitleTags(title) {
  var t = String(title || '');
  var meals = /\[MEALS\]/i.test(t);
  var optional = /\[OPTIONAL\]/i.test(t);
  var clean = t.replace(/\[(MEALS|OPTIONAL)\]/gi, '').replace(/\s{2,}/g, ' ').trim();
  return { title: clean, meals: meals, optional: optional };
}

function isRequired(calendarRole, title) {
  return calendarRole === 'team_meeting' && !parseTitleTags(title).optional;
}

// Hours credited for attending. Timed events: event length, rounded to the quarter hour.
// All-day kinds have no clock length; the caller supplies a configured default (null if none).
function eventHours(ev, allDayHours) {
  var type = meetingType(ev);
  if (type === 'hourly') {
    var ms = new Date(ev.end.dateTime).getTime() - new Date(ev.start.dateTime).getTime();
    return Math.round(ms / 900000) / 4;
  }
  return allDayHours == null ? null : Number(allDayHours);
}

// When the Discord check-in post goes out.
// type: hourly | all_day | multi_day_child. For children pass parentFirstDay ('YYYY-MM-DD').
// cfg: {hourlyHoursBefore: 4, allDayTime: '16:00', multiDayDaysBefore: 2}
function checkinPostAt(type, ev, cfg, parentFirstDay, tz) {
  tz = tz || TEAM_TZ;
  cfg = cfg || {};
  var allDayTime = cfg.allDayTime || '16:00';
  if (type === 'hourly') {
    var hrs = cfg.hourlyHoursBefore == null ? 4 : Number(cfg.hourlyHoursBefore);
    return new Date(new Date(ev.start.dateTime).getTime() - hrs * 3600000);
  }
  if (type === 'all_day') return atTime(ymdAddDays(ev.start.date, -1), allDayTime, tz);
  if (type === 'multi_day_child') {
    var days = cfg.multiDayDaysBefore == null ? 2 : Number(cfg.multiDayDaysBefore);
    return atTime(ymdAddDays(parentFirstDay, -days), allDayTime, tz);
  }
  throw new Error('No check-in post for meeting type ' + type);
}

// Days covered by a multi-day all-day event (end exclusive).
function multiDayDates(startDate, endDateExclusive) {
  var out = [];
  for (var d = startDate; ymdDiffDays(d, endDateExclusive) > 0; d = ymdAddDays(d, 1)) out.push(d);
  return out;
}

// Reconcile children after the parent's span changes. Never alter a finalized child.
// existing: [{date, status, finalized}] ; wanted: ['YYYY-MM-DD']
// Returns {add: [date], cancel: [date], keep: [date], blocked: [date]} (blocked = finalized child outside the new span).
function diffChildren(existing, wanted) {
  var want = {}, have = {};
  wanted.forEach(function (d) { want[d] = true; });
  var res = { add: [], cancel: [], keep: [], blocked: [] };
  existing.forEach(function (c) {
    if (c.status === 'cancelled') return;
    have[c.date] = true;
    if (want[c.date]) res.keep.push(c.date);
    else if (c.finalized) res.blocked.push(c.date);
    else res.cancel.push(c.date);
  });
  wanted.forEach(function (d) { if (!have[d]) res.add.push(d); });
  return res;
}

if (typeof module !== 'undefined') module.exports = { meetingType, parseTitleTags, isRequired, eventHours, checkinPostAt, multiDayDates, diffChildren };
