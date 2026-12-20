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
    return { action: 'in', patch: { checked_in_at: now, checked_out_at: '', checkin_via: 'kiosk', checkin_place: '' } };
  }
  return { action: 'out', patch: { checked_out_at: now } };
}

// ---------- Phone check-in (docs/attendance.md): one tap, counts for the whole scheduled meeting ----------

// "41.88, -87.63" -> {lat, lng}, or null when blank or not a valid position.
function parseLatLng(s) {
  var m = String(s == null ? '' : s).trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  var lat = Number(m[1]), lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: lat, lng: lng };
}

// Great-circle distance in meters.
function distanceMeters(a, b) {
  var r = 6371000, rad = Math.PI / 180;
  var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Is this meeting held at the shop? A blank location counts, and so does a location containing any of
// the comma-separated words in `placeNames` (case ignored).
function eventAtShop(ev, placeNames) {
  var loc = String(ev.location || '').toLowerCase().trim();
  if (!loc) return true;
  return String(placeNames || '').split(',').map(function (w) { return w.trim().toLowerCase(); })
    .some(function (w) { return w && loc.indexOf(w) >= 0; });
}

// Where a phone check-in happened. Only this word is saved, never the position.
// shop: {lat, lng} or null (no shop set: '' = not checked). pos: {lat, lng, accuracy} or null (phone gave none).
// Indoors a phone's fix can be off, so up to 150 m of the phone's own reported accuracy is added to the radius.
// Returns '' (not checked), 'shop', 'away' or 'unknown' (no position).
function checkinPlace(shop, radiusM, pos) {
  if (!shop) return '';
  if (!pos || pos.lat == null || pos.lng == null || isNaN(Number(pos.lat)) || isNaN(Number(pos.lng))) return 'unknown';
  var slack = Math.min(150, Math.max(0, Number(pos.accuracy) || 0));
  var radius = Number(radiusM) > 0 ? Number(radiusM) : 150;
  return distanceMeters(shop, { lat: Number(pos.lat), lng: Number(pos.lng) }) <= radius + slack ? 'shop' : 'away';
}

// What a phone check-in writes. A second tap changes nothing (check-in only; no check-out).
// Returns {already: true} or {patch}.
function phoneCheckin(row, now, place) {
  if (row && row.checked_in_at) return { already: true };
  return { patch: { checked_in_at: now, checked_out_at: '', checkin_via: 'phone', checkin_place: place } };
}

if (typeof module !== 'undefined') module.exports = { noResponseList, noResponseMessage, kioskEvents, kioskTap, parseLatLng, distanceMeters, eventAtShop, checkinPlace, phoneCheckin };
