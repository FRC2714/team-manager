// Home page: one call that gathers what the person needs today, so opening the app costs one execution, not six.
// It reuses the other modules' endpoints, so each part keeps its own role checks; only summaries are returned.

function home_part_(res) { return res && res.ok ? res.data : null; }

function home_person_(d) {
  var p = d.person;
  return { person_id: p.person_id, name: p.name, first: p.preferred_name || p.first, type: p.type, subteam: p.subteam || '',
    checklist: (d.checklist || []).map(function (i) { return { label: i.label, ok: i.ok }; }), due: d.registrationDue || '', attendance: d.attendance, requests: d.requests,
    needsDiscord: !!d.canLinkDiscord && !d.discordLinked };
}

function home_pendingChaperones_() {
  var on = {}, now = Date.now();
  db_all('Events').forEach(function (e) { if (e.status !== 'cancelled' && eventTiming(e, TEAM_TZ).end.getTime() > now) on[e.event_id] = true; });
  return db_where('Signups', function (s) { return s.slot_type === 'chaperone' && s.status === 'pending' && on[s.event_id]; }).length;
}

function api_home(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var has = function (roles) { return roles.some(function (r) { return hasRole(access, r); }); };
    var manager = has(['manager', 'admin']);
    var calendar = home_part_(api_calendar(sessionId));
    var me = home_part_(api_profile(sessionId, ''));
    var out = { needsRegistration: !!(me && me.needsRegistration), me: me && me.person ? home_person_(me) : null, students: [],
      events: calendar ? homeUpcoming(calendar.events, Date.now(), 5) : [], isFamily: !!(calendar && calendar.isFamily), readiness: null,
      canAddSlots: !!(calendar && calendar.canAddSlots), canConfirm: !!(calendar && calendar.canConfirm), driverUntil: calendar ? calendar.driverUntil : '' };
    if (me && me.person && me.person.type === 'parent') {
      out.students = (me.family || []).filter(function (m) { return m.type === 'student'; })
        .map(function (m) { return home_part_(api_profile(sessionId, m.person_id)); })
        .filter(function (d) { return d && d.person; }).map(home_person_);
    }
    out.todos = homeTodos({
      purchases: has(PUR_VIEW_ROLES_) ? home_part_(api_purchases(sessionId)) : null,
      fab: has(FAB_ROLES_) ? home_part_(api_fab(sessionId)) : null,
      provisioning: manager ? home_part_(api_provisioning(sessionId)) : null,
      findings: manager ? db_where('Findings', function (f) { return f.status === 'open'; }).length : 0,
      chaperones: manager ? home_pendingChaperones_() : 0,
      posts: manager ? home_part_(api_checkinPosts(sessionId)) : null,
      help: calendar && !access.mentorViewOnly ? helpOpenFor(calendar.events, Date.now(), 14, calendar.isFamily) : 0
    });
    if (canViewReadiness(access)) {
      var board = home_part_(api_readiness(sessionId, 'all'));
      if (board) out.readiness = homeReadiness(board.rows);
    }
    return out;
  });
}
