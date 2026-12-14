// Travel rosters and emergency packets (CLAUDE.md sections 9, 13, 15). Pure.

var TRIP_PACKET_DAYS = 3;      // built this many days before the trip
var TRIP_EXPIRE_HOURS = 48;    // chaperones lose the packet this long after it ends

function validateTrip(t) {
  var e = {}, date = /^\d{4}-\d{2}-\d{2}$/;
  if (!String(t.name || '').trim()) e.name = 'Give the trip a name.';
  if (!date.test(t.start_date || '')) e.start_date = 'Enter the first day.';
  if (!date.test(t.end_date || '')) e.end_date = 'Enter the last day.';
  if (!e.start_date && !e.end_date && t.end_date < t.start_date) e.end_date = 'The last day is before the first day.';
  if (!e.start_date && !e.end_date && ymdDiffDays(t.start_date, t.end_date) > 14) e.end_date = 'A trip can be at most 14 days.';
  return { errors: e, clean: { name: String(t.name || '').trim().slice(0, 100), start_date: t.start_date, end_date: t.end_date, notes: String(t.notes || '').trim().slice(0, 2000) } };
}

// Emergency cards open for chaperones from the start of the first day to the end of the last, in team time (ms).
function tripWindow(t) {
  return { from: atTime(toYmd(t.start_date), '00:00', TEAM_TZ).getTime(), to: atTime(ymdAddDays(toYmd(t.end_date), 1), '00:00', TEAM_TZ).getTime() };
}

// Everyone on the packet, as one comparable string: a different string means it must be built again.
function tripRosterKey(people) {
  return people.map(function (p) { return p.role + ':' + p.person_id; }).sort().join(',');
}

// What the hourly job does for a trip: 'build', 'expire' or ''.
function tripPacketAction(t, people, now) {
  var w = tripWindow(t), ms = now.getTime();
  if (t.packet_file_id && (t.status === 'cancelled' || ms >= w.to + TRIP_EXPIRE_HOURS * 3600000)) return 'expire';
  if (t.status === 'cancelled' || ms >= w.to || ms < atTime(ymdAddDays(toYmd(t.start_date), -TRIP_PACKET_DAYS), '00:00', TEAM_TZ).getTime()) return '';
  var has = function (role) { return people.some(function (p) { return p.role === role; }); };
  if (!has('student') || !has('chaperone')) return t.packet_file_id ? 'expire' : ''; // no one left who should have it
  return !t.packet_file_id || t.packet_roster !== tripRosterKey(people) ? 'build' : '';
}

// What is missing before this student travels. items: readiness items. consent: {travel_consent} or null.
// pct: attendance at required meetings; threshold: from the handbook, or null when not set.
function travelFlags(items, consent, pct, threshold) {
  var out = items.filter(function (i) { return !i.ok && ['emergency', 'insurance', 'consent', 'first_consent', 'registration'].indexOf(i.key) >= 0; }).map(function (i) { return 'No ' + i.label.charAt(0).toLowerCase() + i.label.slice(1); });
  if (!consent || !consent.travel_consent) out.push('No travel consent');
  if (threshold != null && pct != null && pct < threshold) out.push(pct + '% attendance (needs ' + threshold + '%)');
  return out.map(function (s) { return s.replace('No fIRST', 'No FIRST'); });
}

// The packet: a cover page, then one page per student. cards: emergencyCard() models.
function tripPacketHtml(trip, cards, chaperones) {
  var h = htmlEsc;
  var kv = function (rows) { return '<table>' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<tr><th>' + h(r[0]) + '</th><td>' + h(r[1]) + '</td></tr>'; }).join('') + '</table>'; };
  var page = function (body) { return '<div style="page-break-after:always">' + body + '</div>'; };
  var sorted = cards.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
  return '<html><head><style>body{font:12px sans-serif}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:12px 0 4px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px;text-align:left;vertical-align:top}th{width:150px}.w{border:2px solid #b91c1c;padding:6px;font-weight:bold}</style></head><body>' +
    page('<h1>' + h(trip.name) + ': emergency packet</h1><p>FRC 2714, ' + h(trip.start_date) + ' to ' + h(trip.end_date) + '</p><p class="w">Confidential medical information. For this trip\'s chaperones only. Do not copy, photograph or forward. Shred any printed copy after the trip.</p>' +
      '<h2>Chaperones</h2>' + kv(chaperones.map(function (c) { return [c.name, c.phone || 'No phone on file']; })) + '<h2>Students (' + cards.length + ')</h2><p>' + sorted.map(function (c) { return h(c.name); }).join('<br>') + '</p>') +
    sorted.map(function (c) {
      var m = c.medical, i = c.insurance;
      return page('<h1>' + h(c.name) + '</h1><p>' + h(c.legal_name !== c.name ? 'Legal name: ' + c.legal_name : '') + '</p>' + (c.warnings.length ? '<p class="w">' + c.warnings.map(h).join('<br>') + '</p>' : '') +
        '<h2>Call</h2>' + kv(c.contacts.map(function (x) { return [x.name + (x.relation ? ' (' + x.relation + ')' : ''), x.phone || 'No phone']; })) +
        '<h2>Medical</h2>' + kv([['Allergies', m.allergies], ['Medications', m.medications], ['Conditions', m.conditions], ['Physician', m.physician], ['Preferred hospital', m.preferred_hospital]]) +
        '<h2>Insurance</h2>' + (i ? kv([['Carrier', i.carrier], ['Policy holder', i.policy_holder], ['Member ID', i.member_id], ['Group', i.group_number]]) : '<p>None on file</p>') +
        '<h2>Consent</h2><p>' + (c.consent ? (c.consent.valid ? 'Medical treatment authorized' : 'Medical treatment NOT authorized') + (c.consent.guardian_name ? ' by ' + h(c.consent.guardian_name) : '') + (c.consent.expires_on ? ', valid through ' + h(c.consent.expires_on) : '') + '.' + (c.consent.travel_consent ? ' Travel consent given.' : ' No travel consent.') : 'None on file') + '</p>');
    }).join('') + '</body></html>';
}

if (typeof module !== 'undefined') module.exports = { TRIP_PACKET_DAYS, TRIP_EXPIRE_HOURS, validateTrip, tripWindow, tripRosterKey, tripPacketAction, travelFlags, tripPacketHtml };
