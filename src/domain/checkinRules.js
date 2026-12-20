// Discord check-in posts (CLAUDE.md section 8): what to post when, the message bodies, merging reactions
// into Attendance rows, and the attendance report. Pure.

var CHECKIN_EMOJI = ['👍', '🕐', '❌'];
var CHECKIN_LEGEND = 'React 👍 coming · 🕐 late or leaving early · ❌ can\'t make it';
var DAY_NAMES_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var MONTH_NAMES_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtDay_(p) { return DAY_NAMES_[p.dow] + ' ' + MONTH_NAMES_[p.m - 1] + ' ' + p.d; }
function fmtTime_(p) {
  var h = p.h % 12 || 12;
  return h + ':' + (p.mi < 10 ? '0' : '') + p.mi + (p.h < 12 ? ' am' : ' pm');
}

// "Tue Jan 12, 6:00 pm to 9:00 pm", "Sat Jan 16, all day", "Thu Mar 18 to Sat Mar 20".
// timing: eventTiming() result.
function formatWhen(timing, tz) {
  tz = tz || TEAM_TZ;
  if (timing.date) {
    var first = tzParts(timing.start, tz), last = tzParts(new Date(timing.end.getTime() - 3600000), tz);
    var a = fmtDay_(first), b = fmtDay_(last);
    return a === b ? a + ', all day' : a + ' to ' + b;
  }
  var s = tzParts(timing.start, tz), e = tzParts(timing.end, tz);
  var sameDay = s.y === e.y && s.m === e.m && s.d === e.d;
  return fmtDay_(s) + ', ' + fmtTime_(s) + ' to ' + (sameDay ? '' : fmtDay_(e) + ', ') + fmtTime_(e);
}

function formatAt(date, tz) { var p = tzParts(date, tz || TEAM_TZ); return fmtDay_(p) + ' at ' + fmtTime_(p); }

// Team events that need a check-in post now. events: Events rows; posted: {event_id: true} for any post
// already made (any status). Multi-day children post at their parent's post time.
// cfg: {hourlyHoursBefore, allDayTime, multiDayDaysBefore}
function duePosts(events, posted, now, cfg, tz) {
  tz = tz || TEAM_TZ;
  var byId = {};
  events.forEach(function (e) { byId[e.event_id] = e; });
  return events.filter(function (e) {
    if (!takesAttendance(e) || posted[e.event_id]) return false;
    var t = eventTiming(e, tz);
    if (now.getTime() >= t.end.getTime()) return false; // never post for something already over
    var at;
    if (e.meeting_type === 'multi_day_child') {
      var parent = byId[e.parent_event_id];
      if (!parent || parent.status === 'cancelled') return false;
      at = checkinPostAt('multi_day_child', null, cfg, eventTiming(parent, tz).date, tz);
    } else {
      at = checkinPostAt(e.meeting_type, e.meeting_type === 'hourly' ? { start: { dateTime: t.start.toISOString() } } : { start: { date: t.date } }, cfg, null, tz);
    }
    return now.getTime() >= at.getTime();
  });
}

function trimText_(s, n) { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function detailLines_(ev, timing, tz) {
  var lines = ['**When:** ' + formatWhen(timing, tz)];
  if (ev.location) lines.push('**Where:** ' + trimText_(ev.location, 200));
  if (ev.description) lines.push('', trimText_(ev.description, 1500));
  return lines;
}

// The check-in post. ctx: {cutoff: Date, appUrl, tz}
function checkinMessage(ev, timing, ctx) {
  var lines = detailLines_(ev, timing, ctx.tz);
  if (ev.gcal_link) lines.push('', '[Calendar event](' + ev.gcal_link + ')');
  lines.push('', CHECKIN_LEGEND + '. Closes ' + formatAt(ctx.cutoff, ctx.tz) + '.');
  if (ctx.appUrl) lines.push('Parents and anyone not on Discord: [RSVP in the team app](' + ctx.appUrl + '#calendar)');
  return {
    content: '@everyone Check in for **' + ev.title + '**',
    embeds: [{ title: ev.title, description: lines.join('\n'), color: 0x1565c0 }],
    allowed_mentions: { parse: ['everyone'] }
  };
}

// After an edit: same post with ✏️ and what changed. changed: field names from snapshotChanges.
function editedMessage(ev, timing, ctx, changed) {
  var m = checkinMessage(ev, timing, ctx);
  m.content = '✏️ Updated (' + changedLabel(changed) + '). Check in for **' + ev.title + '**';
  m.embeds[0].title = '✏️ ' + ev.title;
  m.allowed_mentions = { parse: [] }; // do not ping everyone again
  return m;
}

function changedLabel(changed) {
  var names = { title: 'title', description: 'details', location: 'location', start: 'time', end: 'time' };
  var out = [];
  (changed || []).forEach(function (f) { var n = names[f] || f; if (out.indexOf(n) < 0) out.push(n); });
  return out.join(', ') || 'details';
}

// Cancelled: details struck through line by line, notice on top, no legend.
function cancelledMessage(ev, timing, tz) {
  var lines = detailLines_(ev, timing, tz).map(function (l) { return l ? '~~' + l + '~~' : l; });
  return {
    content: '**Cancelled:** ' + ev.title,
    embeds: [{ title: '~~' + ev.title + '~~', description: '**This event is cancelled.**\n\n' + lines.join('\n'), color: 0x9e9e9e }],
    allowed_mentions: { parse: [] }
  };
}

// At cutoff: header changes, @everyone and the legend go, details stay.
function closedMessage(ev, timing, tz) {
  var lines = detailLines_(ev, timing, tz);
  if (ev.gcal_link) lines.push('', '[Calendar event](' + ev.gcal_link + ')');
  return {
    content: 'Attendance closed: **' + ev.title + '**',
    embeds: [{ title: 'Attendance closed: ' + ev.title, description: lines.join('\n'), color: 0x616161 }],
    allowed_mentions: { parse: [] }
  };
}

// Merge the reactions read now into Attendance rows. A person's Discord answer only overrides a web
// answer when their reactions changed since the last read (so the most recent answer wins).
// existing: Attendance rows for the event. final: true at cutoff (everyone on the roster gets a row).
// Returns {inserts: [row], updates: [{attendance_id, patch}], unmatched: [discord id], notLinked: [person_id]}
function mergeReactions(existing, roster, people, reactionsByUser, now, final, hours) {
  var plan = planAttendance(roster, people, reactionsByUser);
  var byPerson = {};
  existing.forEach(function (a) { byPerson[a.person_id] = a; });
  var inserts = [], updates = [];
  plan.rows.forEach(function (r) {
    var raw = r.reactions.join(' ');
    var a = byPerson[r.person_id];
    var patch = null;
    if (!a) {
      if (r.reactions.length || final) {
        patch = { rsvp: r.rsvp, rsvp_source: r.reactions.length ? 'discord' : '', rsvp_at: r.reactions.length ? now : '', reactions: raw, has_clock: r.has_clock };
        if (final) patch.hours_credited = r.rsvp === 'attending' ? hours : 0;
        inserts.push(Object.assign({ person_id: r.person_id }, patch));
      }
      return;
    }
    if (String(a.reactions || '') !== raw) patch = { rsvp: r.rsvp, rsvp_source: 'discord', rsvp_at: now, reactions: raw, has_clock: r.has_clock };
    if (final) {
      // A kiosk check-in wins over any RSVP.
      var rsvp = a.checked_in_at ? 'attending' : (patch ? patch.rsvp : a.rsvp);
      patch = Object.assign(patch || {}, { hours_credited: rsvp === 'attending' ? hours : 0 });
      if (a.checked_in_at && a.rsvp !== 'attending') patch.rsvp = 'attending';
    }
    if (patch) updates.push({ attendance_id: a.attendance_id, patch: patch });
  });
  // People with a web RSVP who are not on the Discord roster (none expected) still get hours at cutoff.
  if (final) existing.forEach(function (a) {
    if (plan.rows.some(function (r) { return r.person_id === a.person_id; })) return;
    var on = a.checked_in_at || a.rsvp === 'attending';
    updates.push({ attendance_id: a.attendance_id, patch: Object.assign({ hours_credited: on ? hours : 0 }, a.checked_in_at && a.rsvp !== 'attending' ? { rsvp: 'attending' } : {}) });
  });
  return { inserts: inserts, updates: updates, unmatched: plan.unmatched, notLinked: plan.notLinked };
}

// Report for #attendance-report: a top line and a monospace table for the thread.
// rows: [{name, rsvp, reactions, note, linked, checkedIn, place}]. When anyone checked in (tablet or phone),
// anyone who said yes but never checked in is flagged in the note column, and so is a phone check-in made
// away from the shop (place 'away') or without a location (place 'unknown').
function attendanceReport(title, hours, rows) {
  var kioskUsed = rows.some(function (r) { return r.checkedIn; });
  rows = rows.map(function (r) {
    if (!kioskUsed) return r;
    var where = r.place === 'away' ? ', away from the shop' : r.place === 'unknown' ? ', no location' : '';
    var flag = r.checkedIn ? 'checked in' + where : (r.rsvp === 'attending' ? 'RSVP yes, never checked in' : '');
    return Object.assign({}, r, { note: [flag, r.note].filter(Boolean).join('; ') });
  });
  var n = function (s) { return rows.filter(function (r) { return r.rsvp === s; }).length; };
  var top = '**' + title + '**: ' + n('attending') + ' attended (' + (hours === '' || hours == null ? '?' : hours) + ' hrs each) · ' +
    n('not_attending') + ' didn\'t attend · ' + n('no_response') + ' no response';
  var label = { attending: 'Attended', not_attending: 'Not attending', no_response: 'No response' };
  var order = { attending: 0, not_attending: 1, no_response: 2 };
  var sorted = rows.slice().sort(function (a, b) { return order[a.rsvp] - order[b.rsvp] || a.name.localeCompare(b.name); });
  var cols = [['Name', 'Status', 'Reactions', 'Note']].concat(sorted.map(function (r) {
    return [r.name + (r.linked ? '' : ' (not linked)'), label[r.rsvp] || r.rsvp, r.reactions || '', trimText_(r.note, 40)];
  }));
  var w = [0, 1, 2].map(function (i) { return Math.max.apply(null, cols.map(function (c) { return c[i].length; })); });
  var lines = cols.map(function (c) { return [0, 1, 2].map(function (i) { return c[i] + Array(w[i] - c[i].length + 1).join(' '); }).join('  ') + '  ' + c[3]; });
  // Discord messages max out at 2000 characters: split the table into chunks.
  var chunks = [], cur = [];
  lines.forEach(function (l) {
    if ((cur.join('\n') + '\n' + l).length > 1900) { chunks.push(cur); cur = [lines[0]]; }
    cur.push(l);
  });
  if (cur.length) chunks.push(cur);
  return { top: top, tables: chunks.map(function (c) { return '```\n' + c.join('\n').replace(/`/g, "'") + '\n```'; }) };
}

if (typeof module !== 'undefined') module.exports = { CHECKIN_EMOJI, formatWhen, formatAt, duePosts, checkinMessage, editedMessage, changedLabel, cancelledMessage, closedMessage, mergeReactions, attendanceReport };
