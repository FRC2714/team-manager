// Calendar sync (CLAUDE.md section 8): turn one Google Calendar event (as the Calendar API returns it,
// with singleEvents=true) into row operations on the Events tab. Pure: the server fetches changes with a
// sync token, loads the existing rows for that event, and applies the ops.
//
// Rows: a top-level event has gcal_event_id = the Google id. A Team Meetings multi-day event also gets one
// multi_day_child row per day with gcal_event_id = '<google id>#YYYY-MM-DD'. Children carry attendance;
// the parent does not. A finalized child (attendance taken) is never changed.
//
// last_synced_snapshot holds the event as last seen ({title, description, location, start, end}, Google's
// shape: all-day end is exclusive) and is the source of truth for code; start/end columns are for people.

var EVENT_SNAPSHOT_FIELDS = ['title', 'description', 'location', 'start', 'end'];

function eventSnapshot(item) {
  var s = item.start || {}, e = item.end || {};
  return {
    title: String(item.summary || '').trim(), description: String(item.description || '').trim(),
    location: String(item.location || '').trim(),
    start: s.dateTime ? new Date(s.dateTime).toISOString() : String(s.date || ''),
    end: e.dateTime ? new Date(e.dateTime).toISOString() : String(e.date || '')
  };
}

function snapshotChanges(oldSnap, newSnap) {
  if (!oldSnap) return EVENT_SNAPSHOT_FIELDS.slice();
  return EVENT_SNAPSHOT_FIELDS.filter(function (k) { return String(oldSnap[k] || '') !== String(newSnap[k] || ''); });
}

function parseSnapshot(v) {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return null; }
}

// Human-readable start/end for the sheet: "2027-01-12 18:00" (team time) or "2027-01-12".
// All-day end is shown inclusive (the last day), unlike Google's exclusive end.
function eventDisplayTimes(snap, tz) {
  function fmt(v, isEnd) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return isEnd ? ymdAddDays(v, -1) : v;
    var p = tzParts(new Date(v), tz);
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return p.y + '-' + pad(p.m) + '-' + pad(p.d) + ' ' + pad(p.h) + ':' + pad(p.mi);
  }
  return { start: fmt(snap.start, false), end: fmt(snap.end, true) };
}

// item: Calendar API event. role: team_meeting | informational | mentor.
// existing: Events rows whose gcal_event_id is item.id or starts with item.id + '#'.
// ctx: {allDayHours, tz, finalizedEventIds: {event_id: true}}
// Returns {ops, change: 'new'|'edited'|'cancelled'|'none', changed: [field]}
function planEventSync(item, existing, role, ctx) {
  ctx = ctx || {};
  var tz = ctx.tz || TEAM_TZ;
  var finalized = ctx.finalizedEventIds || {};
  var ops = [];
  var parent = existing.filter(function (r) { return r.gcal_event_id === item.id; })[0] || null;
  var children = existing.filter(function (r) { return r.gcal_event_id !== item.id; });
  var childDate = function (r) { return String(r.gcal_event_id).split('#')[1]; };

  function cancelRow(r) {
    if (r.status !== 'cancelled' && !finalized[r.event_id]) ops.push({ tab: 'Events', op: 'update', match: { event_id: r.event_id }, patch: { status: 'cancelled' } });
  }

  if (item.status === 'cancelled') {
    if (!parent || parent.status === 'cancelled') return { ops: [], change: 'none', changed: [] };
    cancelRow(parent);
    children.forEach(cancelRow);
    return { ops: ops, change: 'cancelled', changed: [] };
  }

  var snap = eventSnapshot(item);
  var type = meetingType(item);
  var tags = parseTitleTags(snap.title);
  var team = role === 'team_meeting';
  var shown = eventDisplayTimes(snap, tz);
  var hours = '';
  if (team && type === 'hourly') hours = eventHours(item, null);
  else if (team && type === 'all_day') hours = ctx.allDayHours == null ? '' : Number(ctx.allDayHours);
  var fields = {
    calendar_role: role, gcal_event_id: item.id, gcal_link: item.htmlLink || '', title: tags.title,
    description: snap.description, location: snap.location, start: shown.start, end: shown.end,
    meeting_type: type, hours: hours, required: isRequired(role, snap.title), meals: team && tags.meals,
    last_synced_snapshot: JSON.stringify(snap), audience: eventForOf(item)
  };

  var oldSnap = parent ? parseSnapshot(parent.last_synced_snapshot) : null;
  var changed = parent ? snapshotChanges(oldSnap, snap) : [];
  var change = 'none';
  var parentRef = parent ? parent.event_id : '$P';
  if (!parent) {
    ops.push({ tab: 'Events', op: 'insert', ref: '$P', row: Object.assign({ status: 'active', parent_event_id: '' }, fields) });
    change = 'new';
  } else if (changed.length || parent.status === 'cancelled') {
    ops.push({ tab: 'Events', op: 'update', match: { event_id: parent.event_id }, patch: Object.assign({ status: parent.status === 'cancelled' ? 'active' : 'edited' }, fields) });
    change = parent.status === 'cancelled' ? 'new' : 'edited';
  } else if (String(parent.audience || '') !== fields.audience) {
    ops.push({ tab: 'Events', op: 'update', match: { event_id: parent.event_id }, patch: { audience: fields.audience } });
  }

  if (team && type === 'multi_day') {
    var wanted = multiDayDates(snap.start, snap.end);
    var byDate = {};
    children.forEach(function (r) { byDate[childDate(r)] = r; });
    var diff = diffChildren(children.map(function (r) {
      return { date: childDate(r), status: r.status, finalized: !!finalized[r.event_id] };
    }), wanted);
    var childFields = function (d) {
      return {
        calendar_role: role, gcal_event_id: item.id + '#' + d, gcal_link: item.htmlLink || '', title: tags.title,
        description: snap.description, location: snap.location, start: d, end: d, meeting_type: 'multi_day_child',
        parent_event_id: parentRef, hours: ctx.allDayHours == null ? '' : Number(ctx.allDayHours),
        required: isRequired(role, snap.title), meals: tags.meals, audience: fields.audience,
        last_synced_snapshot: JSON.stringify({ title: snap.title, description: snap.description, location: snap.location, start: d, end: ymdAddDays(d, 1) })
      };
    };
    diff.add.forEach(function (d, i) {
      var old = byDate[d]; // a cancelled child coming back
      if (old) ops.push({ tab: 'Events', op: 'update', match: { event_id: old.event_id }, patch: Object.assign({ status: 'active' }, childFields(d)) });
      else ops.push({ tab: 'Events', op: 'insert', ref: '$C' + i, row: Object.assign({ status: 'active' }, childFields(d)) });
    });
    diff.cancel.forEach(function (d) { cancelRow(byDate[d]); });
    if (changed.length) {
      diff.keep.forEach(function (d) {
        var r = byDate[d];
        if (!finalized[r.event_id]) ops.push({ tab: 'Events', op: 'update', match: { event_id: r.event_id }, patch: Object.assign({ status: 'edited' }, childFields(d)) });
      });
    }
  } else {
    children.forEach(cancelRow); // no longer multi-day (or not a team calendar): children go away
  }
  return { ops: ops, change: change, changed: changed };
}

if (typeof module !== 'undefined') module.exports = { eventSnapshot, snapshotChanges, eventDisplayTimes, planEventSync };
