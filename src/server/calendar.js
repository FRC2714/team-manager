// Calendar sync (CLAUDE.md section 8, job calendarSync every 15 minutes).
// Incremental sync per calendar with the Calendar API sync token (Script Properties 'synctoken_<role>').
// A 410 (token expired) or a missing token means a full resync from 14 days ago. A full resync also runs
// once a week so far-future recurring instances that were skipped come in as they get closer.
// Big pages are chunked: the page token is kept in 'syncpage_<role>' and the next run resumes.

var CAL_HORIZON_DAYS_ = 400;   // instances further out than this are skipped until the weekly full resync
var CAL_LOOKBACK_DAYS_ = 14;

function calendarSync() {
  job_run('calendarSync', function (ctx) {
    var cals = db_all('Calendars').filter(function (c) { return c.calendar_id; });
    cals.forEach(function (c) {
      if (ctx.timeLeft() < 60000) return;
      ctx.done(cal_syncOne_(c, ctx));
    });
    if (ctx.timeLeft() > 30000) db_withLock(function () { cal_ensureMealSlots_(); });
  }, { lock: false });
}

function cal_syncOne_(cal, ctx) {
  var props = PropertiesService.getScriptProperties();
  var tokenKey = 'synctoken_' + cal.role, pageKey = 'syncpage_' + cal.role, fullKey = 'syncfull_' + cal.role;
  var weekKey = 'syncweek_' + cal.role;
  var week = Utilities.formatDate(new Date(), TEAM_TZ, 'YYYY-ww');
  if (props.getProperty(weekKey) !== week) { props.deleteProperty(tokenKey); props.deleteProperty(pageKey); props.setProperty(weekKey, week); }

  var token = props.getProperty(tokenKey);
  var pageToken = props.getProperty(pageKey) || null;
  var full = !token || props.getProperty(fullKey) === '1';
  var processed = 0;
  var horizon = Date.now() + CAL_HORIZON_DAYS_ * 86400000;
  var allDayHours = Number(cfg_get('all_day_hours', 8));

  while (true) {
    var params = { singleEvents: true, showDeleted: true, maxResults: 250 };
    if (pageToken) params.pageToken = pageToken;
    if (full) params.timeMin = new Date(Date.now() - CAL_LOOKBACK_DAYS_ * 86400000).toISOString();
    else params.syncToken = token;
    var res;
    try {
      res = Calendar.Events.list(cal.calendar_id, params);
    } catch (e) {
      if (/410|fullSyncRequired|Sync token/i.test(String(e.message))) {
        props.deleteProperty(tokenKey); props.deleteProperty(pageKey); props.setProperty(fullKey, '1');
        token = null; pageToken = null; full = true;
        continue;
      }
      throw e;
    }
    if (full) props.setProperty(fullKey, '1');
    var items = (res.items || []).filter(function (it) {
      if (it.status === 'cancelled') return true;
      var s = it.start && (it.start.dateTime || it.start.date);
      return !s || new Date(s).getTime() <= horizon;
    });
    db_withLock(function () { processed += cal_applyItems_(items, cal.role, allDayHours); });

    if (res.nextPageToken) {
      pageToken = res.nextPageToken;
      props.setProperty(pageKey, pageToken);
      if (ctx.timeLeft() < 60000) { ctx.setCursor('calendarSync paused in ' + cal.role); return processed; }
      continue;
    }
    props.deleteProperty(pageKey);
    props.deleteProperty(fullKey);
    if (res.nextSyncToken) props.setProperty(tokenKey, res.nextSyncToken);
    ctx.setCursor('');
    return processed;
  }
}

// Applies a page of Calendar items. Must be called under the lock.
function cal_applyItems_(items, role, allDayHours) {
  if (!items.length) return 0;
  var events = db_all('Events');
  var finalized = {};
  db_where('CheckinPosts', function (p) { return p.status === 'closed'; }).forEach(function (p) { finalized[p.event_id] = true; });
  var n = 0;
  items.forEach(function (it) {
    var existing = events.filter(function (r) {
      var g = String(r.gcal_event_id);
      return r.calendar_role === role && (g === it.id || g.indexOf(it.id + '#') === 0);
    });
    // A deleted event we never stored needs nothing.
    if (it.status === 'cancelled' && !existing.length) return;
    var plan = planEventSync(it, existing, role, { allDayHours: allDayHours, tz: TEAM_TZ, finalizedEventIds: finalized });
    if (!plan.ops.length) return;
    mem_applyOps_(plan.ops, 'system:calendarSync');
    events = db_all('Events');
    n++;
  });
  return n;
}

// Meal slots for each team event day with [MEALS] (children for multi-day events, never the parent): one family
// per meal in _config meal_slots. Events that ended are left alone.
function cal_ensureMealSlots_() {
  var meals = db_where('Signups', function (s) { return s.slot_type === 'meal'; });
  var wanted = parseMealSlots(cfg_get('meal_slots', '')), nowIso = new Date().toISOString();
  var byEvent = {};
  meals.forEach(function (s) { (byEvent[s.event_id] = byEvent[s.event_id] || []).push(s); });
  var adds = [];
  db_where('Events', function (e) {
    return e.calendar_role === 'team_meeting' && cal_bool_(e.meals) && e.status !== 'cancelled' && e.meeting_type !== 'multi_day' && String(cal_iso_(e.end)) >= nowIso.slice(0, 10);
  }).forEach(function (e) {
    var plan = mealSlotPlan(byEvent[e.event_id] || [], wanted);
    plan.relabel.forEach(function (r) { db_updateWhere('Signups', { slot_id: r.slot_id }, { label: r.label, seats: r.seats }, 'system:calendarSync'); });
    plan.add.forEach(function (w) { adds.push({ event_id: e.event_id, slot_type: 'meal', label: w.label, seats: w.serves, person_id: '', household_id: '', notes: '' }); });
  });
  if (adds.length) db_insertMany('Signups', adds, 'system:calendarSync');
}
function cal_iso_(v) { return v instanceof Date ? v.toISOString() : String(v || ''); }

function cal_bool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

// Manual full resync of every calendar (admins, from the editor or the Settings page).
function calendarResync() {
  var props = PropertiesService.getScriptProperties();
  ['team_meeting', 'informational', 'mentor'].forEach(function (r) {
    props.deleteProperty('synctoken_' + r); props.deleteProperty('syncpage_' + r); props.setProperty('syncfull_' + r, '1');
  });
  calendarSync();
}

// ---------- New events from the web app (managers and admins) ----------

// Which audiences have a calendar picked on the Settings page.
function cal_audiences_() {
  var set = {};
  db_all('Calendars').forEach(function (c) { if (c.calendar_id) set[c.role] = c; });
  return EVENT_AUDIENCES.filter(function (a) { return set[a.role]; }).map(function (a) { return { key: a.key, label: a.label }; });
}

// Student leaders (captains and subteam leads): people with the student_lead role on the Roles tab.
function cal_leadIds_() {
  var out = {};
  db_all('Roles').forEach(function (r) { if (r.person_id && String(r.roles || '').split(',').map(function (x) { return x.trim(); }).indexOf('student_lead') >= 0) out[r.person_id] = true; });
  return out;
}

// Google's own reason from a Calendar API error, without the "API call to ... failed with error:" wrapper.
function cal_googleReason_(e) {
  var m = String(e && e.message || e || '').replace(/^.*?failed with error:\s*/i, '').replace(/\s+/g, ' ').trim();
  return (m || 'no reason given').slice(0, 200).replace(/\.$/, '');
}

function cal_subteams_() { return String(cfg_get('subteams', '') || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); }

// Adds the event to the audience's Google Calendar, syncs that calendar so the event shows right away,
// and, if asked, announces it in that calendar's Discord channel. Check-in posts and attendance follow as usual.
function api_eventCreate(sessionId, input) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    input = input || {};
    var plan = buildCalendarEvent(input, ymdOf(new Date(), TEAM_TZ), TEAM_TZ);
    var who = plan.role === 'mentor' ? { list: ['mentors'], error: '' } : eventForPick(input.who, cal_subteams_());
    if (plan.errors || who.error) return { errors: Object.assign({}, plan.errors || {}, who.error ? { who: who.error } : {}) };
    var calRow = db_where('Calendars', function (c) { return c.role === plan.role && c.calendar_id; })[0];
    if (!calRow) throw new Error('USER: No calendar is picked for that audience yet. Choose one on the Settings page.');
    plan.resource.extendedProperties = { private: { team_manager_created_by: access.email, team_manager_for: who.list.join(',') } };
    // No guests: the team calendars are shared with the groups (cal_shareWithGroups_), so every event shows on
    // people's own calendars without Google's cap on outside guests. The audience lives in extendedProperties.
    var created, guestWarning = '';
    var limited = function (e) { return /usage limit|quota|rate limit/i.test(String(e && e.message)); };
    try {
      created = Calendar.Events.insert(plan.resource, calRow.calendar_id, { sendUpdates: 'none' });
    } catch (e) {
      console.error('event insert: ' + e.message);
      if (limited(e)) throw new Error('USER: Google has paused new events from manager@ for now (Calendar usage limits). It usually clears within a few hours. Try again later.');
      throw new Error(/403|forbidden|writer|insufficient/i.test(String(e.message))
        ? 'USER: manager@ cannot add events to that calendar. Give it "Make changes to events" in the calendar\'s sharing settings.'
        : 'USER: Google Calendar did not take the event: ' + cal_googleReason_(e) + '. Fix that and try again, or tell an admin.');
    }
    db_audit_(access.email, 'Events', [[created.id, 'created', '', plan.resource.summary + ' (' + plan.audience.label + ')']]);

    // Pull it in now instead of waiting up to 15 minutes. If this fails, the next sync gets it.
    var started = Date.now();
    try {
      cal_syncOne_(calRow, { timeLeft: function () { return 240000 - (Date.now() - started); }, setCursor: function () {}, done: function () {} });
    } catch (e) { console.warn('sync after create: ' + e.message); }

    var out = { link: created.htmlLink || '', posted: false, warning: guestWarning };
    if (input.announce === true) {
      try {
        if (!cfg_secretOptional('DISCORD_BOT_TOKEN')) throw new Error('no bot token');
        var channel = calRow.discord_channel_id || cfg_get(plan.role === 'mentor' ? 'discord_channel_mentors' : 'discord_channel_announcements');
        if (!channel) throw new Error('no channel');
        var snap = eventSnapshot(created);
        discord_post(channel, eventAnnouncement({
          title: parseTitleTags(created.summary).title, when: formatWhen(eventTiming({ last_synced_snapshot: snap }, TEAM_TZ), TEAM_TZ),
          location: snap.location, description: String(input.description || '').trim(), link: created.htmlLink, appUrl: mem_appUrl_(),
          repeats: plan.resource.recurrence ? describeRepeat(plan.resource.recurrence[0], input.repeatUntil) : '',
          role: plan.role, required: isRequired(plan.role, created.summary), mention: input.mention === true
        }));
        out.posted = true;
      } catch (e) {
        console.warn('event announce: ' + e.message);
        out.warning = (out.warning ? out.warning + ' ' : '') + 'The event is on the calendar, but the Discord announcement did not go out.';
      }
    }
    return out;
  });
}

// Shares each team calendar with its groups (students@, parents@, mentors@; mentors@ only for Mentor-only) as
// "see all event details". Google emails each new member an "add this calendar" link, once. Safe to re-run:
// groups that already have access are skipped. Returns [{calendar, added: [group], error}].
function cal_shareWithGroups_() {
  var groups = prov_ctx_().groups;
  return db_where('Calendars', function (c) { return c.calendar_id; }).map(function (c) {
    var out = { calendar: c.calendar_key || c.role, role: c.role, added: [], error: '' };
    try {
      var acl = Calendar.Acl.list(c.calendar_id).items || [];
      calendarSharesMissing(acl, calendarShareGroups(c.role, groups)).forEach(function (g) {
        Calendar.Acl.insert({ role: 'reader', scope: { type: 'group', value: g } }, c.calendar_id, { sendNotifications: true });
        out.added.push(g);
      });
    } catch (e) { out.error = cal_googleReason_(e); }
    return out;
  });
}

function api_calendarShare(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    var res = cal_shareWithGroups_();
    db_audit_(access.email, 'Calendars', res.filter(function (r) { return r.added.length; }).map(function (r) { return [r.calendar, 'shared', '', r.added.join(', ')]; }));
    return res;
  });
}

// Cancels an event from the web app (managers and admins): removes it from Google Calendar, syncs so the
// app shows it cancelled right away, strikes through any open check-in post (and its days' posts), and,
// if asked, posts a cancellation notice in the calendar's Discord channel.
// input: {reason, announce, mention, following}. following: also end a repeating series from this occurrence on.
function api_eventCancel(sessionId, eventId, input) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    input = input || {};
    var ev = db_get('Events', eventId);
    var posts = db_all('CheckinPosts');
    var ids = {}; ids[eventId] = true;
    db_where('Events', function (e) { return e.parent_event_id === eventId; }).forEach(function (c) { ids[c.event_id] = true; });
    var mine = ev ? posts.filter(function (p) { return ids[p.event_id]; }) : [];
    var block = cancelBlock(ev, ev ? eventTiming(ev, TEAM_TZ).end : new Date(), new Date(), mine.some(function (p) { return p.status === 'closed'; }));
    if (block) throw new Error('USER: ' + block);
    var calRow = db_where('Calendars', function (c) { return c.role === ev.calendar_role && c.calendar_id; })[0];
    if (!calRow) throw new Error('USER: That calendar is no longer connected. Check the Settings page.');
    var gid = String(ev.gcal_event_id).split('#')[0];
    var timing = eventTiming(ev, TEAM_TZ);
    var series = input.following === true ? seriesIdOf(gid) : '';
    if (input.following === true && !series) throw new Error('USER: This event does not repeat.');
    var later = []; // other rows of the series this cancel takes out
    try {
      if (series) {
        var head = Calendar.Events.get(calRow.calendar_id, series);
        var headStart = head.start && head.start.dateTime ? new Date(head.start.dateTime).getTime() : new Date(String(head.start && head.start.date) + 'T00:00:00Z').getTime();
        var fromFirst = timing.start.getTime() <= headStart + 86400000 && !db_where('Events', function (e) {
          return seriesIdOf(e.gcal_event_id) === series && e.calendar_role === ev.calendar_role && eventTiming(e, TEAM_TZ).start.getTime() < timing.start.getTime();
        }).length;
        if (fromFirst) Calendar.Events.remove(calRow.calendar_id, series, { sendUpdates: 'none' });
        else Calendar.Events.patch({ recurrence: endSeriesBefore(head.recurrence, { allDay: !!timing.date, startIso: timing.start.toISOString(), startYmd: ymdOf(timing.start, TEAM_TZ) }) }, calRow.calendar_id, series, { sendUpdates: 'none' });
        later = db_where('Events', function (e) {
          return e.event_id !== eventId && e.calendar_role === ev.calendar_role && e.status !== 'cancelled' && seriesIdOf(e.gcal_event_id) === series &&
            eventTiming(e, TEAM_TZ).start.getTime() > timing.start.getTime();
        });
      }
      Calendar.Events.remove(calRow.calendar_id, gid, { sendUpdates: 'none' });
    } catch (e) {
      if (!/404|410|not found|deleted/i.test(String(e.message))) {
        console.error('event remove: ' + e.message);
        throw new Error(/403|forbidden|writer|insufficient/i.test(String(e.message))
          ? 'USER: manager@ cannot change that calendar. Give it "Make changes to events" in the calendar\'s sharing settings.'
          : 'USER: Google Calendar did not cancel the event: ' + cal_googleReason_(e) + '. Try again, or tell an admin.');
      }
    }
    var reason = String(input.reason || '').trim().slice(0, 1500);
    db_audit_(access.email, 'Events', [[eventId, 'cancelled', ev.title, (series ? '(and ' + later.length + ' later in the series) ' : '') + (reason || '(no reason given)')]]);
    // Google reports the dropped occurrences on the next sync; mark them now so the page is right at once.
    db_withLock(function () { [ev].concat(later).forEach(function (e) { db_update('Events', e.event_id, { status: 'cancelled' }, access.email); }); });
    later.forEach(function (e) {
      ids[e.event_id] = true;
      db_where('Events', function (c) { return c.parent_event_id === e.event_id; }).forEach(function (c) { ids[c.event_id] = true; });
    });
    mine = db_all('CheckinPosts').filter(function (p) { return ids[p.event_id]; });

    var started = Date.now();
    try {
      cal_syncOne_(calRow, { timeLeft: function () { return 240000 - (Date.now() - started); }, setCursor: function () {}, done: function () {} });
    } catch (e) { console.warn('sync after cancel: ' + e.message); }

    var out = { posted: false, warning: '' };
    // Open check-in posts: strike them through now instead of on the next 15-minute run.
    var open = mine.filter(function (p) { return p.status === 'open' && p.message_id; });
    open.forEach(function (p) {
      var pev = db_get('Events', p.event_id);
      try {
        discord_edit(p.channel_id, p.message_id, cancelledMessage(pev, eventTiming(pev, TEAM_TZ), TEAM_TZ));
        db_withLock(function () { db_updateWhere('CheckinPosts', { post_id: p.post_id }, { status: 'cancelled' }, access.email); });
      } catch (e) { console.warn('check-in cancel: ' + e.message); }
    });
    if (input.announce === true) {
      try {
        if (!cfg_secretOptional('DISCORD_BOT_TOKEN')) throw new Error('no bot token');
        var channel = calRow.discord_channel_id || cfg_get(ev.calendar_role === 'mentor' ? 'discord_channel_mentors' : 'discord_channel_announcements');
        if (!channel) throw new Error('no channel');
        discord_post(channel, eventCancellation({
          title: ev.title, when: formatWhen(eventTiming(ev, TEAM_TZ), TEAM_TZ), location: ev.location, reason: reason,
          role: ev.calendar_role, mention: input.mention === true, hadCheckin: open.length > 0, series: series ? later.length + 1 : 0
        }));
        out.posted = true;
      } catch (e) {
        console.warn('cancel announce: ' + e.message);
        out.warning = 'The event is cancelled, but the Discord notice did not go out.';
      }
    }
    return out;
  });
}

// ---------- Web calendar, RSVP, meal signups ----------

// Events from 7 days ago to `days` ahead (60 by default, up to 400, how far calendarSync looks) that the caller can see, with RSVP state for the people
// they answer for, and the meal slot for [MEALS] events.
function api_calendar(sessionId, days) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var roles = visibleCalendarRoles(access);
    days = Math.min(CAL_HORIZON_DAYS_, Math.max(60, Math.round(Number(days) || 60)));
    var now = new Date(), from = now.getTime() - 7 * 86400000, to = now.getTime() + days * 86400000;
    var late = cfg_get('cutoff_late_event_time', '10:00');
    var rows = db_where('Events', function (e) {
      if (roles.indexOf(e.calendar_role) < 0 || e.meeting_type === 'multi_day_child') return false;
      var t = eventTiming(e, TEAM_TZ);
      return t.end.getTime() >= from && t.start.getTime() <= to;
    });
    var children = {};
    db_where('Events', function (e) { return e.meeting_type === 'multi_day_child'; }).forEach(function (c) {
      (children[c.parent_event_id] = children[c.parent_event_id] || []).push(c);
    });
    var people = db_all('People');
    var targets = rsvpTargets(access, people);
    var targetIds = {};
    targets.forEach(function (p) { targetIds[p.person_id] = true; });
    var closed = {};
    db_where('CheckinPosts', function (p) { return p.status === 'closed'; }).forEach(function (p) { closed[p.event_id] = true; });
    var att = {};
    db_all('Attendance').forEach(function (a) { (att[a.event_id] = att[a.event_id] || []).push(a); });
    var meals = {};
    var slots = {};
    db_all('Signups').forEach(function (s) {
      if (s.slot_type === 'meal') (meals[s.event_id] = meals[s.event_id] || []).push(s); else (slots[s.event_id] = slots[s.event_id] || []).push(s);
    });
    var byId = {};
    people.forEach(function (p) { byId[p.person_id] = p; });
    var viewer = sgn_viewer_(access, byId, targets, now);
    // "Who's it for": students see their events, guardians parent events and their students' events.
    var leads = cal_leadIds_();
    var withLead = function (p) { return p ? Object.assign({}, p, { isLead: !!leads[p.person_id] }) : p; };
    var forViewer = { staff: viewer.staff || isManager(access) || hasRole(access, 'mentor'), person: withLead(byId[access.person_id]),
      guardian: (access.householdIds || []).length > 0, kids: targets.filter(function (p) { return p.type === 'student'; }).map(withLead) };
    rows = rows.filter(function (e) { return eventForVisible(e.audience, forViewer); });
    var hhNames = {};
    db_all('Households').forEach(function (h) {
      var g = people.filter(function (p) { return p.person_id === h.primary_guardian_id; })[0];
      hhNames[h.household_id] = g ? (g.last + ' family') : 'A family';
    });
    var dietary = null; // loaded once, only if a meal slot is shown
    function mealInfo(e) {
      var list = meals[e.event_id];
      if (!list || !list.length) return null;
      if (!dietary) {
        dietary = {};
        db_where('Emergency', function (r) { return String(r.allergies || '').trim(); }).forEach(function (r) { dietary[r.person_id] = true; });
      }
      var attending = (att[e.event_id] || []).filter(function (a) { return a.rsvp === 'attending'; }).map(function (a) { return a.person_id; });
      var m = mealSummary(attending, dietary);
      return { headcount: m.headcount, note: m.note, spots: list.map(function (s) {
        return { slot_id: s.slot_id, label: mealLabel(s), serves: Number(s.seats) || 0, text: mealText(s),
          provider: s.household_id ? hhNames[s.household_id] || 'A family' : '', mine: !!s.household_id && (access.householdIds || []).indexOf(s.household_id) >= 0 };
      }) };
    }
    function shape(e) {
      var t = eventTiming(e, TEAM_TZ);
      var open = rsvpOpen(e, now, late, !!closed[e.event_id], TEAM_TZ);
      var mine = (att[e.event_id] || []).filter(function (a) { return targetIds[a.person_id]; });
      return {
        event_id: e.event_id, calendar_role: e.calendar_role, title: e.title, location: e.location, description: e.description,
        link: e.gcal_link, type: e.meeting_type, status: e.status, series: !!seriesIdOf(e.gcal_event_id), start: t.start.toISOString(), end: t.end.toISOString(), date: t.date,
        hours: e.hours, required: e.required === true || String(e.required).toUpperCase() === 'TRUE',
        takes_attendance: takesAttendance(e), rsvp_open: open,
        audience: eventForLabel(e.audience),
        rsvps: takesAttendance(e) ? targets.filter(function (p) { return eventForOnRoster(e.audience, withLead(p)); }).map(function (p) {
          var a = mine.filter(function (x) { return x.person_id === p.person_id; })[0];
          return { person_id: p.person_id, name: mem_name_(p).trim(), rsvp: a ? a.rsvp : 'no_response' };
        }) : [],
        meal: mealInfo(e),
        slots: e.status === 'cancelled' ? [] : (slots[e.event_id] || []).map(function (s) { return slotView(s, viewer, byId, toYmd(t.start)); })
      };
    }
    var out = rows.map(function (e) {
      var o = shape(e);
      if (e.meeting_type === 'multi_day') o.days = (children[e.event_id] || []).filter(function (c) { return c.status !== 'cancelled'; })
        .sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); }).map(shape);
      return o;
    }).sort(function (a, b) { return a.start.localeCompare(b.start); });
    return { days: days, events: out, canRsvp: targets.length > 0, isFamily: (access.householdIds || []).length > 0, canAddSlots: viewer.staff, driverUntil: viewer.driverUntil, canConfirm: viewer.manager,
      audiences: isManager(access) ? cal_audiences_() : [], subteams: isManager(access) ? cal_subteams_() : [] };
  });
}

function api_rsvp(sessionId, eventId, personId, rsvp) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    if (['attending', 'not_attending'].indexOf(rsvp) < 0) throw new Error('USER: Choose coming or not coming.');
    var ev = db_get('Events', eventId);
    if (!ev) throw new Error('USER: That event no longer exists.');
    var allowed = rsvpTargets(access, db_all('People')).some(function (p) { return p.person_id === personId; });
    if (!allowed) throw new Error('FORBIDDEN');
    var closed = db_where('CheckinPosts', function (p) { return p.event_id === eventId && p.status === 'closed'; }).length > 0;
    if (!rsvpOpen(ev, new Date(), cfg_get('cutoff_late_event_time', '10:00'), closed, TEAM_TZ)) throw new Error('USER: RSVP for this event is closed.');
    db_withLock(function () {
      var now = new Date();
      var patch = { rsvp: rsvp, rsvp_source: 'web', rsvp_at: now };
      var hit = db_where('Attendance', function (a) { return a.event_id === eventId && a.person_id === personId; })[0];
      if (hit) db_updateWhere('Attendance', { attendance_id: hit.attendance_id }, patch, access.email);
      else db_insert('Attendance', Object.assign({ event_id: eventId, person_id: personId }, patch), access.email);
    });
    return { ok: true };
  });
}

// A family offers (or withdraws) to provide a team meal. Managers can clear any slot.
function api_mealSignup(sessionId, slotId, take) {
  return api_wrap_(function () {
    var access = auth_require(sessionId), late = null;
    if (access.mentorViewOnly && !isManager(access)) throw new Error('FORBIDDEN');
    var hh = (access.householdIds || [])[0];
    db_withLock(function () {
      var s = db_get('Signups', slotId);
      if (!s || s.slot_type !== 'meal') throw new Error('USER: That meal slot no longer exists.');
      if (take) {
        if (!hh) throw new Error('USER: Only families can sign up to provide a meal.');
        if (s.household_id && s.household_id !== hh) throw new Error('USER: Another family already signed up for this meal.');
        db_updateWhere('Signups', { slot_id: slotId }, { household_id: hh, person_id: access.person_id }, access.email);
      } else {
        if (s.household_id && (access.householdIds || []).indexOf(s.household_id) < 0 && !isManager(access)) throw new Error('FORBIDDEN');
        if (s.household_id && (access.householdIds || []).indexOf(s.household_id) >= 0) late = s;
        db_updateWhere('Signups', { slot_id: slotId }, { household_id: '', person_id: '' }, access.email);
      }
    });
    if (late) help_lateWithdraw_(late.event_id, 'the ' + mealText(late).charAt(0).toLowerCase() + mealText(late).slice(1), mem_name_(db_get('People', access.person_id) || {}).trim() || access.email);
    return { ok: true };
  });
}
