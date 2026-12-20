// Attendance follow-up (CLAUDE.md section 8): Monday no-response alert and the shop kiosk check-in.

// ---------- No-response alert: hourly trigger, acts once after no_response_alert_time (Monday 9:00) ----------

function noResponseAlert() {
  if (!att_discordOn_()) return;
  job_run('noResponseAlert', function (ctx) {
    var now = new Date();
    var sched = lastScheduled(cfg_get('no_response_alert_time', 'MON 09:00'), now, TEAM_TZ);
    if (now.getTime() - sched.getTime() > 24 * 3600000) return; // missed by more than a day: wait for next week
    var props = PropertiesService.getScriptProperties();
    var key = 'noresp_' + ymdOf(sched, TEAM_TZ);
    if (props.getProperty(key)) return;
    var n = Number(cfg_get('no_response_threshold', 3)) || 3;
    var closed = fu_closedTeamEvents_();
    if (closed.length >= n) {
      var list = noResponseList(closed, db_all('Attendance'), db_all('People'), n);
      discord_post(cfg_get('discord_channel_mentors'), { content: noResponseMessage(list, n), allowed_mentions: { parse: [] } });
      ctx.done(list.students.length + list.mentors.length);
    }
    props.setProperty(key, '1');
  }, { lock: false });
}

// Team meetings whose attendance was finalized, with their start time.
function fu_closedTeamEvents_() {
  var closed = {};
  db_all('CheckinPosts').forEach(function (p) { if (p.status === 'closed') closed[p.event_id] = true; });
  return db_all('Events').filter(function (e) { return closed[e.event_id] && e.calendar_role === 'team_meeting'; })
    .map(function (e) { return { event_id: e.event_id, start: eventTiming(e, TEAM_TZ).start }; });
}

// ---------- Kiosk: the shop tablet. A mentor or manager signs in on it; students tap their name. ----------

var KIOSK_ROLES_ = ['mentor', 'manager', 'admin'];

function fu_kioskEvents_(now) {
  return kioskEvents(db_all('Events'), now, function (e) { return eventTiming(e, TEAM_TZ); });
}

function api_kiosk(sessionId, eventId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, KIOSK_ROLES_);
    if (access.mentorViewOnly && !isManager(access)) throw new Error('USER: Your screening has expired, so you cannot run the kiosk.');
    var now = new Date();
    var events = fu_kioskEvents_(now);
    var ev = events.filter(function (e) { return e.event_id === eventId; })[0] || events[0];
    var out = { shopSet: !!parseLatLng(cfg_get('shop_location', '')), canSetShop: hasRole(access, 'admin'), events: events.map(function (e) { return { event_id: e.event_id, title: e.title, when: formatWhen(eventTiming(e, TEAM_TZ), TEAM_TZ) }; }), event_id: ev ? ev.event_id : '', people: [] };
    if (!ev) return out;
    var rows = {};
    db_where('Attendance', function (a) { return a.event_id === ev.event_id; }).forEach(function (a) { rows[a.person_id] = a; });
    out.people = db_where('People', function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor'); })
      .map(function (p) {
        var a = rows[p.person_id] || {};
        return { person_id: p.person_id, name: mem_name_(p).trim(), type: p.type,
          state: a.checked_in_at && !a.checked_out_at ? 'in' : a.checked_out_at ? 'out' : '',
          at: a.checked_out_at ? formatAt(new Date(a.checked_out_at), TEAM_TZ) : a.checked_in_at ? formatAt(new Date(a.checked_in_at), TEAM_TZ) : '' };
      })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    return out;
  });
}

// Toggle one person in or out of the current event.
function api_kioskTap(sessionId, eventId, personId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, KIOSK_ROLES_);
    if (access.mentorViewOnly && !isManager(access)) throw new Error('USER: Your screening has expired, so you cannot run the kiosk.');
    var now = new Date();
    var ev = fu_kioskEvents_(now).filter(function (e) { return e.event_id === eventId; })[0];
    if (!ev) throw new Error('USER: Check-in for that event is closed.');
    var p = db_get('People', personId);
    if (!p || p.status !== 'active') throw new Error('USER: That person is not on the active roster.');
    var who = 'kiosk:' + access.email;
    var result;
    db_withLock(function () {
      var row = db_where('Attendance', function (a) { return a.event_id === ev.event_id && a.person_id === personId; })[0];
      var t = kioskTap(row, now);
      if (row) db_updateWhere('Attendance', { attendance_id: row.attendance_id }, t.patch, who);
      else db_insert('Attendance', Object.assign({ event_id: ev.event_id, person_id: personId, rsvp: 'no_response' }, t.patch), who);
      result = { action: t.action, name: mem_name_(p).trim(), at: formatAt(now, TEAM_TZ) };
    });
    return result;
  });
}

// ---------- Phone check-in: a QR code by the door opens #checkin; people tap "I'm here" on their own phone. ----------
// Check-in only: a check-in counts for the whole scheduled meeting (hours come from the event at cutoff).
// The phone's position is compared with shop_location here and thrown away; only shop, away or unknown is saved.

var CHECKIN_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];

function fu_checkinPerson_(access) {
  var p = access.person_id ? db_get('People', access.person_id) : null;
  if (!p || p.status !== 'active') throw new Error('USER: Your account is not linked to an active roster record. Ask a mentor to check you in on the shop tablet.');
  return p;
}

function api_checkinStatus(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, CHECKIN_ROLES_);
    var now = new Date();
    var shop = parseLatLng(cfg_get('shop_location', ''));
    var places = cfg_get('shop_place_names', 'shop');
    var p = access.person_id ? db_get('People', access.person_id) : null;
    var mine = {};
    if (p) db_where('Attendance', function (a) { return a.person_id === p.person_id; }).forEach(function (a) { mine[a.event_id] = a; });
    return {
      name: p ? mem_name_(p).trim() : '',
      linked: !!(p && p.status === 'active'),
      shopSet: !!shop,
      canSetShop: hasRole(access, 'admin'),
      events: fu_kioskEvents_(now).map(function (e) {
        var a = mine[e.event_id] || {};
        return { event_id: e.event_id, title: e.title, when: formatWhen(eventTiming(e, TEAM_TZ), TEAM_TZ),
          askLocation: !!shop && eventAtShop(e, places),
          checkedIn: a.checked_in_at ? formatAt(new Date(a.checked_in_at), TEAM_TZ) : '', place: a.checkin_place || '' };
      })
    };
  });
}

// pos: {lat, lng, accuracy} from the phone, or null when the phone gave none.
function api_checkin(sessionId, eventId, pos) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, CHECKIN_ROLES_);
    var p = fu_checkinPerson_(access);
    var now = new Date();
    var ev = fu_kioskEvents_(now).filter(function (e) { return e.event_id === eventId; })[0];
    if (!ev) throw new Error('USER: Check-in for that meeting is closed.');
    var shop = parseLatLng(cfg_get('shop_location', ''));
    var place = shop && eventAtShop(ev, cfg_get('shop_place_names', 'shop')) ? checkinPlace(shop, cfg_get('shop_radius_m', 150), pos) : '';
    var result;
    db_withLock(function () {
      var row = db_where('Attendance', function (a) { return a.event_id === ev.event_id && a.person_id === p.person_id; })[0];
      var t = phoneCheckin(row, now, place);
      if (t.already) { result = { already: true, at: formatAt(new Date(row.checked_in_at), TEAM_TZ), place: row.checkin_place || '' }; return; }
      if (row) db_updateWhere('Attendance', { attendance_id: row.attendance_id }, t.patch, access.email);
      else db_insert('Attendance', Object.assign({ event_id: ev.event_id, person_id: p.person_id, rsvp: 'no_response' }, t.patch), access.email);
      result = { already: false, at: formatAt(now, TEAM_TZ), place: place };
    });
    return result;
  });
}

// The poster: a QR code that opens the phone check-in page.
function api_checkinPoster(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, KIOSK_ROLES_);
    var url = mem_appUrl_().replace(/#.*$/, '') + '#checkin';
    return { url: url, svg: qrSvg(url, 360) };
  });
}
