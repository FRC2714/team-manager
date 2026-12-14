// Travel rosters and the emergency packet (CLAUDE.md sections 9 and 15, docs/trips.md).
// The packet is a PDF in the Trip packets folder, shared by name with that trip's chaperones only, and trashed 48 hours
// after the trip. Its contents are never emailed, logged or cached: chaperones get a link.

// The trip's people who still count: active students, and chaperones whose screening is current. When someone stops
// counting, the packet is built again without them.
function trip_current_(people, byId) {
  var now = new Date();
  return people.filter(function (p) {
    var x = byId[p.person_id];
    return p.role === 'chaperone' ? isAdult(x) && screeningCurrent(x, now) : !!x && x.type === 'student' && x.status === 'active';
  });
}
function trip_people_(tripId) { return db_where('TripPeople', function (p) { return p.trip_id === tripId; }); }

function api_trips(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['mentor', 'manager', 'admin']), today = ymdOf(new Date(), TEAM_TZ);
    var count = {};
    db_all('TripPeople').forEach(function (p) { var c = count[p.trip_id] = count[p.trip_id] || { student: 0, chaperone: 0 }; c[p.role]++; });
    return { manager: isManager(access), trips: db_where('Trips', function (t) { return t.status !== 'cancelled'; }).map(function (t) {
      var c = count[t.trip_id] || { student: 0, chaperone: 0 };
      return { trip_id: t.trip_id, name: t.name, start_date: toYmd(t.start_date), end_date: toYmd(t.end_date), students: c.student, chaperones: c.chaperone, past: toYmd(t.end_date) < today, packet: !!t.packet_file_id };
    }).sort(function (a, b) { return a.past === b.past ? a.start_date.localeCompare(b.start_date) : a.past ? 1 : -1; }) };
  });
}

// One trip with its roster and what each student still needs. Managers edit; mentors look.
function api_trip(sessionId, tripId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['mentor', 'manager', 'admin']), t = db_get('Trips', tripId), now = new Date();
    if (!t || t.status === 'cancelled') throw new Error('USER: That trip no longer exists.');
    var people = staff_peopleById_(), on = {}, season = mem_season_();
    trip_people_(tripId).forEach(function (p) { on[p.person_id] = p; });
    var students = db_where('People', function (p) { return p.type === 'student' && p.status === 'active'; });
    var ids = students.map(function (p) { return p.person_id; }), data = mem_readinessData_(ids), stats = rep_stats_(db_all('Attendance')), threshold = percentSetting(cfg_get('travel_attendance_threshold', ''));
    var consent = {};
    db_where('Consent', function (c) { return String(c.season) === season; }).forEach(function (c) { consent[c.person_id] = { travel_consent: /^(true|yes)$/i.test(String(c.travel_consent)) }; });
    var chaperones = Object.keys(on).filter(function (id) { return on[id].role === 'chaperone'; });
    return {
      manager: isManager(access), trip: { trip_id: t.trip_id, name: t.name, start_date: toYmd(t.start_date), end_date: toYmd(t.end_date), notes: t.notes,
        packet_built: t.packet_built_at ? formatAt(new Date(t.packet_built_at), TEAM_TZ) : '', packet_link: isManager(access) ? t.packet_link : '', packet_error: t.packet_error,
        packet_stale: !!t.packet_file_id && t.packet_roster !== tripRosterKey(trip_current_(Object.keys(on).map(function (id) { return on[id]; }), people)) },
      threshold: threshold,
      students: students.map(function (p) {
        var s = stats[p.person_id];
        return { person_id: p.person_id, name: staff_name_(p), subteam: p.subteam || '', going: !!on[p.person_id], pct: s ? s.pct : null, flags: travelFlags(mem_readinessFor_(p, data), consent[p.person_id] || null, s ? s.pct : null, threshold) };
      }).sort(function (a, b) { return a.name.localeCompare(b.name); }),
      chaperones: chaperones.map(function (id) { return { person_id: id, name: staff_name_(people[id]), phone: (people[id] || {}).phone || '', screened: screeningCurrent(people[id], now) }; }),
      adults: isManager(access) ? db_where('People', function (p) { return isAdult(p) && screeningCurrent(p, now) && !on[p.person_id]; }).map(function (p) { return { person_id: p.person_id, name: staff_name_(p) }; }).sort(function (a, b) { return a.name.localeCompare(b.name); }) : []
    };
  });
}

function api_tripSave(sessionId, tripId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), v = validateTrip(input || {}), id = tripId;
    if (Object.keys(v.errors).length) return { errors: v.errors };
    db_withLock(function () {
      if (tripId) db_update('Trips', tripId, v.clean, access.email);
      else id = db_insert('Trips', Object.assign({ status: 'planned' }, v.clean), access.email).trip_id;
      if (tripId) sgn_refreshWindows_(trip_people_(tripId).filter(function (p) { return p.role === 'chaperone'; }).map(function (p) { return p.person_id; }), access.email);
    });
    return { trip_id: id };
  });
}

// changes: [{person_id, role: 'student' | 'chaperone' | ''}]; '' takes them off.
function api_tripPeople(sessionId, tripId, changes) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), now = new Date();
    db_withLock(function () {
      if (!db_get('Trips', tripId)) throw new Error('USER: That trip no longer exists.');
      var on = {}, chaperones = [], add = [];
      trip_people_(tripId).forEach(function (p) { on[p.person_id] = p; });
      (changes || []).forEach(function (c) {
        var p = db_get('People', c.person_id), old = on[c.person_id];
        if (c.role === 'student' && !(p && p.type === 'student' && p.status === 'active')) throw new Error('USER: Only active students can be on the travel roster.');
        if (c.role === 'chaperone' && !(isAdult(p) && screeningCurrent(p, now))) throw new Error('USER: Chaperones need a current Youth Protection screening.');
        if (c.role === 'chaperone' || (old && old.role === 'chaperone')) chaperones.push(c.person_id);
        if (!c.role && old) db_deleteWhere('TripPeople', function (r) { return r.trip_person_id === old.trip_person_id; }, access.email);
        else if (c.role && !old) add.push({ trip_id: tripId, person_id: c.person_id, role: c.role });
      });
      db_insertMany('TripPeople', add, access.email);
      if (chaperones.length) sgn_refreshWindows_(chaperones, access.email);
    });
    // Someone taken off loses the packet now, not at the next build.
    var t = db_get('Trips', tripId);
    if (t.packet_file_id && (changes || []).some(function (c) { return !c.role; })) trip_unshare_(t, access.email);
    return {};
  });
}

function api_tripCancel(sessionId, tripId) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), t = db_get('Trips', tripId);
    if (!t) throw new Error('USER: That trip no longer exists.');
    if (t.packet_file_id) trip_unshare_(t, access.email);
    db_withLock(function () {
      db_update('Trips', tripId, { status: 'cancelled' }, access.email);
      sgn_refreshWindows_(trip_people_(tripId).filter(function (p) { return p.role === 'chaperone'; }).map(function (p) { return p.person_id; }), access.email);
    });
    return {};
  });
}

function api_tripBuild(sessionId, tripId) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), t = db_get('Trips', tripId), people = trip_people_(tripId);
    if (!t || t.status === 'cancelled') throw new Error('USER: That trip no longer exists.');
    if (tripWindow(t).to + TRIP_EXPIRE_HOURS * 3600000 <= Date.now()) throw new Error('USER: That trip is over.');
    if (!people.some(function (p) { return p.role === 'student'; })) throw new Error('USER: Put students on the trip first.');
    return { error: trip_build_(t, people, access.email) };
  });
}

// ---------- Packet ----------

// Builds, shares and records the PDF. Returns '' or what went wrong with sharing.
function trip_build_(t, people, actor) {
  var byId = staff_peopleById_(), now = new Date();
  people = trip_current_(people, byId);
  var students = people.filter(function (p) { return p.role === 'student'; }).map(function (p) { return p.person_id; });
  var chaps = people.filter(function (p) { return p.role === 'chaperone'; }).map(function (p) { return byId[p.person_id]; });
  var clean = { name: t.name, start_date: toYmd(t.start_date), end_date: toYmd(t.end_date) };
  var html = tripPacketHtml(clean, em_cards_(students), chaps.map(function (c) { return { name: staff_name_(c), phone: c.phone }; }));
  var file = DriveApp.getFolderById(cfg_secret('FOLDER_TRIP_PACKETS')).createFile(Utilities.newBlob(html, 'text/html', 'packet').getAs('application/pdf').setName('Emergency packet ' + t.trip_id + ' ' + clean.start_date + '.pdf'));
  var id = file.getId(), link = file.getUrl(), failed = [], mailed = [];
  // Record the file before sharing it, so a failure later can never leave a packet nobody tracks.
  db_withLock(function () {
    db_update('Trips', t.trip_id, { packet_file_id: id, packet_link: link, packet_built_at: now, packet_roster: tripRosterKey(people), packet_error: '' }, actor);
    em_log_(actor, students, 'trip packet ' + t.trip_id);
  });
  if (t.packet_file_id && t.packet_file_id !== id) trip_trash_(t.packet_file_id);
  Drive.Files.update({ copyRequiresWriterPermission: true }, id, null, { supportsAllDrives: true });
  chaps.forEach(function (c) {
    var email = String(staff_personEmail_(c) || '').toLowerCase();
    try {
      Drive.Permissions.create({ type: 'user', role: 'reader', emailAddress: email }, id, { supportsAllDrives: true, sendNotificationEmail: false });
      mailed.push(email);
    } catch (e) { failed.push(staff_name_(c)); console.warn('packet share ' + t.trip_id + ': ' + e.message); }
  });
  mailed.forEach(function (email) {
    staff_email_([email], 'BBQ Robotics: emergency packet for ' + t.name, {
      title: 'Emergency packet for ' + t.name,
      intro: 'The emergency packet for this trip is ready. Open it with this Google account.',
      blocks: [
        { rows: [['Trip', t.name], ['Dates', emailDate(clean.start_date) + ' to ' + emailDate(clean.end_date)], ['Access ends', TRIP_EXPIRE_HOURS + ' hours after the trip']] },
        { callout: 'It is confidential and for this trip\'s chaperones only. Please do not forward or download it.', tone: 'warn' }
      ],
      button: { label: 'Open the packet', url: link },
      note: 'During the trip you can also open each student\'s card in the team app: ' + mem_appUrl_() + '#emergency'
    });
  });
  var error = failed.length ? 'Could not share the packet with: ' + failed.join(', ') + '. They can use Emergency cards in the app during the trip.' : '';
  if (error) db_withLock(function () { db_update('Trips', t.trip_id, { packet_error: error }, actor); });
  return error;
}

function trip_trash_(fileId) {
  try {
    var list = Drive.Permissions.list(fileId, { supportsAllDrives: true, fields: 'permissions(id,type,permissionDetails)' }).permissions || [];
    // Shared Drive members keep their inherited access; only the people added to this file are removed.
    list.filter(function (p) { return p.type === 'user' && !(p.permissionDetails || []).every(function (d) { return d.inherited; }); })
      .forEach(function (p) { Drive.Permissions.remove(fileId, p.id, { supportsAllDrives: true }); });
    Drive.Files.update({ trashed: true }, fileId, null, { supportsAllDrives: true });
  } catch (e) { if (!/not found/i.test(e.message)) throw e; }
}

function trip_unshare_(t, actor) {
  trip_trash_(t.packet_file_id);
  db_withLock(function () { db_update('Trips', t.trip_id, { packet_file_id: '', packet_link: '', packet_roster: '', packet_error: '' }, actor); });
}

// Hourly: builds packets 3 days out (and again when the roster changes) and takes them away 48 hours after.
function tripPacket() {
  job_run('tripPacket', function (ctx) {
    var now = new Date(), errors = [], byId = staff_peopleById_();
    db_all('Trips').forEach(function (t) {
      var people = trip_current_(trip_people_(t.trip_id), byId), what = tripPacketAction(t, people, now);
      if (!what || ctx.timeLeft() < 60000) return;
      try {
        if (what === 'expire') trip_unshare_(t, 'system:tripPacket');
        else { var e = trip_build_(t, people, 'system:tripPacket'); if (e) errors.push(t.name + ': ' + e); }
        ctx.done();
      } catch (err) { errors.push(t.name + ': ' + err.message); }
    });
    if (errors.length) throw new Error(errors.join(' | '));
  }, { lock: false });
}
