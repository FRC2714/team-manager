// Ride, chaperone, volunteer and shop supervision signups on calendar events. Meals are in calendar.js.
// Rules in domain/signupRules.js. A chaperone can open emergency cards only after a manager confirms them.

function sgn_viewer_(access, byId, targets, now) {
  var kids = {}, me = byId[access.person_id], manager = isManager(access);
  targets.forEach(function (p) { if (p.type === 'student') kids[p.person_id] = staff_name_(p); });
  return { person_id: access.person_id, person: me, kids: kids, now: now, manager: manager, staff: manager || (hasRole(access, 'mentor') && !access.mentorViewOnly),
    driverUntil: isAdult(me) ? toYmd(me.driver_verified_until) : '' };
}

function sgn_event_(eventId) {
  var e = db_get('Events', eventId);
  if (!e || e.status === 'cancelled') throw new Error('USER: That event is no longer on the calendar.');
  var t = eventTiming(e, TEAM_TZ);
  if (t.end.getTime() < Date.now()) throw new Error('USER: That event is over.');
  return { row: e, ymd: toYmd(t.start) };
}

// meal: true lets a meal slot through (only removing one does).
function sgn_slot_(slotId, type, meal) {
  var s = db_get('Signups', slotId);
  if (!s || !(SLOT_LABELS[s.slot_type] || (meal && s.slot_type === 'meal')) || (type && s.slot_type !== type)) throw new Error('USER: That signup no longer exists.');
  return s;
}

// Meal slots an event still needs (one per meal in _config meal_slots).
function sgn_mealPlan_(eventId, all) {
  var mine = (all || db_where('Signups', function (x) { return x.slot_type === 'meal' && x.event_id === eventId; })).filter(function (x) { return x.event_id === eventId; });
  return mealSlotPlan(mine, parseMealSlots(cfg_get('meal_slots', '')));
}
function sgn_applyMealPlan_(eventId, plan, actor) {
  plan.relabel.forEach(function (r) { db_updateWhere('Signups', { slot_id: r.slot_id }, { label: r.label, seats: r.seats }, actor); });
  if (plan.add.length) db_insertMany('Signups', plan.add.map(function (w) { return { event_id: eventId, slot_type: 'meal', label: w.label, seats: w.serves, person_id: '', household_id: '', notes: '' }; }), actor);
}

function api_slotAdd(sessionId, eventId, type, label, count) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['mentor', 'manager', 'admin']);
    if (['meal', 'chaperone', 'volunteer', 'shop_supervision'].indexOf(type) < 0) throw new Error('USER: Choose a kind of signup.');
    count = type === 'meal' ? 1 : Math.floor(Number(count));
    if (!(count >= 1 && count <= 20)) throw new Error('USER: Enter how many people you need, 1 to 20.');
    db_withLock(function () {
      sgn_event_(eventId);
      if (type === 'meal') {
        var plan = sgn_mealPlan_(eventId);
        if (!plan.add.length && !plan.relabel.length) throw new Error('USER: This event already asks for every meal.');
        return sgn_applyMealPlan_(eventId, plan, access.email);
      }
      var rows = [];
      for (var i = 0; i < count; i++) rows.push({ event_id: eventId, slot_type: type, label: String(label || '').trim().slice(0, 80) || SLOT_LABELS[type] });
      db_insertMany('Signups', rows, access.email);
    });
    return {};
  });
}

function api_slotTake(sessionId, slotId, take) {
  return api_wrap_(function () {
    var access = auth_require(sessionId), late = null;
    db_withLock(function () {
      var s = sgn_slot_(slotId);
      if (s.slot_type === 'ride') throw new Error('USER: Use the ride buttons for that.');
      if (!take) {
        if (s.person_id !== access.person_id && !isManager(access)) throw new Error('FORBIDDEN');
        if (s.person_id && s.person_id === access.person_id) late = s;
        return sgn_release_(s, access.email);
      }
      if (s.person_id) throw new Error('USER: Someone already took that spot.');
      var why = slotBlocked(s.slot_type, db_get('People', access.person_id), sgn_event_(s.event_id).ymd, new Date());
      if (why) throw new Error('USER: ' + why);
      var twice = db_where('Signups', function (x) { return x.event_id === s.event_id && x.slot_type === s.slot_type && x.label === s.label && x.person_id === access.person_id; }).length;
      if (twice) throw new Error('USER: You are already signed up.');
      db_update('Signups', slotId, { person_id: access.person_id, status: s.slot_type === 'chaperone' ? 'pending' : 'confirmed' }, access.email);
    });
    if (late) help_lateWithdraw_(late.event_id, String(late.label || SLOT_LABELS[late.slot_type]).toLowerCase(), staff_name_(db_get('People', access.person_id)) || access.email);
    return {};
  });
}

// Empties a slot. A chaperone's emergency card window from it goes too.
function sgn_release_(s, actor) {
  var pid = s.person_id, wasChaperone = s.slot_type === 'chaperone' && s.status === 'confirmed';
  db_update('Signups', s.slot_id, { person_id: '', status: '' }, actor);
  if (wasChaperone) sgn_refreshWindows_([pid], actor);
}

function api_slotRemove(sessionId, slotId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    db_withLock(function () {
      var s = sgn_slot_(slotId, null, true);
      var own = s.slot_type === 'ride' && !!s.person_id && s.person_id === access.person_id;
      if (!own && !isManager(access) && !(hasRole(access, 'mentor') && !access.mentorViewOnly)) throw new Error('FORBIDDEN');
      if (s.person_id && s.slot_type !== 'meal') sgn_release_(s, access.email);
      db_deleteWhere('Signups', function (r) { return r.slot_id === slotId; }, access.email);
    });
    return {};
  });
}

function api_rideOffer(sessionId, eventId, seats, notes) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    seats = Math.floor(Number(seats));
    if (!(seats >= 1 && seats <= 14)) throw new Error('USER: Enter how many riders you can take, 1 to 14.');
    db_withLock(function () {
      var why = slotBlocked('ride', db_get('People', access.person_id), sgn_event_(eventId).ymd, new Date());
      if (why) throw new Error('USER: ' + why);
      if (db_where('Signups', function (x) { return x.event_id === eventId && x.slot_type === 'ride' && x.person_id === access.person_id; }).length) throw new Error('USER: You already offered a ride for this event.');
      db_insert('Signups', { event_id: eventId, slot_type: 'ride', label: 'Ride', person_id: access.person_id, seats: seats, riders: '', notes: String(notes || '').trim().slice(0, 200), status: 'confirmed' }, access.email);
    });
    return {};
  });
}

// Guardians choose for their students, students for themselves, managers for anyone.
function api_rideSeat(sessionId, slotId, personId, take) {
  return api_wrap_(function () {
    var access = auth_require(sessionId), people = db_all('People');
    var ok = rsvpTargets(access, people).concat(isManager(access) ? people : []).some(function (p) { return p.person_id === personId && p.type === 'student' && p.status === 'active'; });
    if (!ok) throw new Error('FORBIDDEN');
    db_withLock(function () {
      var s = sgn_slot_(slotId, 'ride');
      sgn_event_(s.event_id);
      var plan = planRider(s, db_where('Signups', function (x) { return x.event_id === s.event_id && x.slot_type === 'ride' && x.slot_id !== slotId; }), personId, take);
      if (plan.error) throw new Error('USER: ' + plan.error);
      db_update('Signups', slotId, { riders: plan.riders }, access.email);
    });
    return {};
  });
}

function api_chaperoneConfirm(sessionId, slotId) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    db_withLock(function () {
      var s = sgn_slot_(slotId, 'chaperone');
      if (!s.person_id) throw new Error('USER: No one is signed up there.');
      if (slotBlocked('chaperone', db_get('People', s.person_id), sgn_event_(s.event_id).ymd, new Date())) throw new Error('USER: They cannot chaperone: their screening is not current.');
      db_update('Signups', slotId, { status: 'confirmed' }, access.email);
      sgn_refreshWindows_([s.person_id], access.email);
    });
    return {};
  });
}

// ---------- Emergency card windows ----------

// Writes each chaperone's current or next window to their Roles rows (what resolveAccess reads).
// force: people whose window is cleared when nothing is left (they withdrew, or were taken off a trip).
// Someone whose window a manager typed by hand, with no signups or trips, is never touched.
function sgn_refreshWindows_(force, actor) {
  var days = {}, trips = {}, now = Date.now();
  db_all('Events').forEach(function (e) {
    if (e.status === 'cancelled') return;
    var t = eventTiming(e, TEAM_TZ); days[e.event_id] = { from: t.start.getTime(), to: t.end.getTime() };
  });
  db_where('Trips', function (t) { return t.status !== 'cancelled'; }).forEach(function (t) { trips[t.trip_id] = tripWindow(t); });
  var slots = db_all('Signups'), windows = chaperoneWindows(slots, days, db_all('TripPeople'), trips), people = staff_peopleById_();
  force = force.concat(slots.filter(function (s) { return s.slot_type === 'chaperone' && s.status === 'confirmed' && !days[s.event_id]; }).map(function (s) { return s.person_id; }));
  Object.keys(windows).concat(force).filter(function (id, i, a) { return id && a.indexOf(id) === i; }).forEach(function (pid) {
    var w = nextWindow(windows[pid], now), p = people[pid];
    if (!p || (!w && force.indexOf(pid) < 0)) return;
    var patch = w ? { chaperone_from: new Date(w.from), chaperone_to: new Date(w.to) } : { chaperone_from: '', chaperone_to: '' };
    var rows = db_where('Roles', function (r) { return r.person_id === pid; });
    rows.forEach(function (r) { db_updateRow_('Roles', r, patch, actor); });
    if (!rows.length && w && staff_personEmail_(p)) db_insert('Roles', Object.assign({ email: String(staff_personEmail_(p)).toLowerCase(), person_id: pid, roles: '' }, patch), actor);
  });
}

// ---------- Reminders (from morningReminders) ----------

function signupReminders() {
  job_run('signupReminders', function (ctx) {
    var today = ymdOf(new Date(), TEAM_TZ), props = PropertiesService.getScriptProperties();
    db_withLock(function () { sgn_refreshWindows_([], 'system:signupReminders'); });
    if (props.getProperty('signup_reminders_day') === today) return;
    var days = {}, byId = staff_peopleById_(), houses = {}, failed = 0;
    db_all('Households').forEach(function (h) { houses[h.household_id] = h; });
    db_all('Events').forEach(function (e) {
      if (e.status === 'cancelled') return;
      var t = eventTiming(e, TEAM_TZ); days[e.event_id] = { title: e.title, when: formatWhen(t, TEAM_TZ), ymd: toYmd(t.start) };
    });
    var plan = signupReminderPlan(db_all('Signups'), days, byId, today);
    var send = function (to, lines) {
      try {
        staff_email_(to, 'BBQ Robotics: reminder for tomorrow', {
          title: 'You signed up for tomorrow',
          blocks: [{ list: lines }],
          intro: 'Thanks for helping out. Here is what you signed up for:',
          button: { label: 'See what you signed up for', path: '#help' },
          note: 'Plans changed? Withdraw on the Help needed page so someone else can step in.'
        });
        ctx.done();
      } catch (e) { failed++; }
    };
    props.setProperty('signup_reminders_day', today); // before sending: one lost email is better than everyone getting two
    Object.keys(plan.people).forEach(function (id) { send([staff_personEmail_(byId[id])], plan.people[id]); });
    Object.keys(plan.households).forEach(function (id) { send(parseList((houses[id] || {}).signin_emails), plan.households[id]); });
    if (plan.open.length) staff_email_(staff_managerEmails_(), '[Team Manager] Signups still open for events in 3 days', {
      audience: 'staff', title: 'Signups still open',
      intro: 'These events are 3 days away and still have open slots:',
      blocks: [{ list: plan.open }],
      button: { label: 'Open Help needed', path: '#help' }
    });
    if (failed) throw new Error(failed + ' reminder emails could not be sent.');
  }, { lock: false });
}
