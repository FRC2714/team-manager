// Discord check-in posts, reaction RSVP, late nudge, cutoff and attendance report (CLAUDE.md section 8).
// Every Discord job does nothing until DISCORD_BOT_TOKEN is set and _config discord_posting is "on".

function att_discordOn_() {
  return !!cfg_secretOptional('DISCORD_BOT_TOKEN') && String(cfg_get('discord_posting', 'off')).toLowerCase() === 'on';
}

function att_checkinCfg_() {
  return {
    hourlyHoursBefore: Number(cfg_get('checkin_hourly_hours_before', 4)),
    allDayTime: cfg_get('checkin_all_day_time', '16:00'),
    multiDayDaysBefore: Number(cfg_get('checkin_multi_day_days_before', 2))
  };
}

function att_channel_() {
  var row = db_where('Calendars', function (c) { return c.role === 'team_meeting'; })[0];
  return (row && row.discord_channel_id) || cfg_get('discord_channel_announcements');
}

function att_cutoff_(ev) { return cutoffAt(eventTiming(ev, TEAM_TZ), cfg_get('cutoff_late_event_time', '10:00'), TEAM_TZ); }

function att_shownSnap_(ev) { return JSON.stringify({ title: ev.title, location: ev.location, description: ev.description, snapshot: ev.last_synced_snapshot }); }

function att_ctx_(ev) { return { cutoff: att_cutoff_(ev), appUrl: mem_appUrl_(), tz: TEAM_TZ }; }

// ---------- checkinPosts (every 15 min): new posts, and edits/cancellations of open posts ----------

function checkinPosts() {
  if (!att_discordOn_()) return;
  job_run('checkinPosts', function (ctx) {
    var events = db_all('Events');
    var posts = db_all('CheckinPosts');
    var posted = {};
    posts.forEach(function (p) { posted[p.event_id] = true; });
    var now = new Date();
    var channel = att_channel_();

    duePosts(events, posted, now, att_checkinCfg_(), TEAM_TZ).forEach(function (ev) {
      if (ctx.timeLeft() < 30000) return;
      att_postOne_(ev, channel, null);
      ctx.done();
    });

    var byId = {};
    events.forEach(function (e) { byId[e.event_id] = e; });
    posts.filter(function (p) { return p.status === 'open' && p.message_id; }).forEach(function (p) {
      if (ctx.timeLeft() < 30000) return;
      var ev = byId[p.event_id];
      if (!ev) return;
      var timing = eventTiming(ev, TEAM_TZ);
      if (ev.status === 'cancelled') {
        discord_edit(p.channel_id, p.message_id, cancelledMessage(ev, timing, TEAM_TZ));
        db_withLock(function () { db_updateWhere('CheckinPosts', { post_id: p.post_id }, { status: 'cancelled' }, 'system:checkinPosts'); });
        ctx.done();
        return;
      }
      var shown = att_shownSnap_(ev);
      if (shown === String(p.shown_snapshot || '')) return;
      var old = {};
      try { old = JSON.parse(p.shown_snapshot || '{}'); old = Object.assign(JSON.parse(old.snapshot || '{}'), { title: old.title, location: old.location, description: old.description }); } catch (e) { old = null; }
      var cur = Object.assign(JSON.parse(ev.last_synced_snapshot || '{}'), { title: ev.title, location: ev.location, description: ev.description });
      var changed = snapshotChanges(old, cur);
      var cutoff = att_cutoff_(ev);
      discord_edit(p.channel_id, p.message_id, editedMessage(ev, timing, { cutoff: cutoff, appUrl: mem_appUrl_(), tz: TEAM_TZ }, changed));
      discord_threadReply(p.channel_id, p.message_id, ev.title, '✏️ Changed: ' + changedLabel(changed) + '. Now: ' + formatWhen(timing, TEAM_TZ) + (ev.location ? ', ' + ev.location : '') + '.');
      db_withLock(function () { db_updateWhere('CheckinPosts', { post_id: p.post_id }, { shown_snapshot: shown, cutoff_at: cutoff }, 'system:checkinPosts'); });
      ctx.done();
    });
  }, { lock: false });
  helpPosts();
}

// Posts one check-in. postId: an earlier failed row to reuse (manual retry), else a new row.
function att_postOne_(ev, channel, postId) {
  var row = { event_id: ev.event_id, channel_id: channel, cutoff_at: att_cutoff_(ev), status: 'open', last_error: '', shown_snapshot: att_shownSnap_(ev) };
  try {
    var m = discord_post(channel, checkinMessage(ev, eventTiming(ev, TEAM_TZ), att_ctx_(ev)));
    row.message_id = m.id; row.posted_at = new Date();
    CHECKIN_EMOJI.forEach(function (e) { discord_react(channel, m.id, e); });
  } catch (e) {
    if (!row.message_id) { row.status = 'failed'; row.last_error = String(e.message).slice(0, 300); }
  }
  db_withLock(function () {
    if (postId) db_updateWhere('CheckinPosts', { post_id: postId }, row, 'system:checkinPosts');
    else db_insert('CheckinPosts', row, 'system:checkinPosts');
  });
  return row;
}

// ---------- Reactions -> Attendance ----------

// Active students and mentors the event is for (all of them when the event has no "Who's it for").
function att_roster_(ev) {
  var leads = cal_leadIds_();
  return db_where('People', function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor') && eventForOnRoster(ev && ev.audience, Object.assign({}, p, { isLead: !!leads[p.person_id] })); });
}

// Reads reactions for one post and writes them into Attendance. final: at cutoff. Returns the merge result.
function att_syncReactions_(post, ev, final, actor) {
  var reactions = discord_reactionsByUser(post.channel_id, post.message_id);
  var r;
  db_withLock(function () {
    var existing = db_where('Attendance', function (a) { return a.event_id === post.event_id; });
    var hours = ev.hours === '' || ev.hours == null ? 0 : Number(ev.hours);
    r = mergeReactions(existing, att_roster_(ev), db_all('People'), reactions, new Date(), final, hours);
    if (final && r.unmatched.length && !post.force) return; // do not write a final result that is missing people
    if (r.inserts.length) db_insertMany('Attendance', r.inserts.map(function (i) { return Object.assign({ event_id: post.event_id }, i); }), actor);
    r.updates.forEach(function (u) { db_updateWhere('Attendance', { attendance_id: u.attendance_id }, u.patch, actor); });
  });
  return r;
}

// ---------- lateNudge (every 10 min) ----------

function lateNudge() {
  if (!att_discordOn_()) return;
  job_run('lateNudge', function (ctx) {
    var byId = {};
    db_all('Events').forEach(function (e) { byId[e.event_id] = e; });
    db_where('CheckinPosts', function (p) { return p.status === 'open' && p.message_id; }).forEach(function (p) {
      if (ctx.timeLeft() < 30000 || !byId[p.event_id]) return;
      att_syncReactions_(p, byId[p.event_id], false, 'system:lateNudge');
      var people = {};
      db_all('People').forEach(function (x) { people[x.person_id] = x; });
      var link = 'https://discord.com/channels/' + cfg_get('discord_guild_id') + '/' + p.channel_id + '/' + p.message_id;
      db_where('Attendance', function (a) { return a.event_id === p.event_id; }).forEach(function (a) {
        var reacts = String(a.reactions || '').split(' ').filter(Boolean);
        var person = people[a.person_id];
        if (!person || !person.discord_user_id || !shouldNudge(reacts, a.nudged_at)) return;
        var note = '';
        try { discord_dm(person.discord_user_id, 'Coming late? Add 👍 too so you are counted. ' + link); }
        catch (e) { note = 'nudge DM failed: ' + String(e.message).slice(0, 80); }
        db_withLock(function () {
          var patch = { nudged_at: new Date() };
          if (note) patch.note = (a.note ? a.note + '; ' : '') + note;
          db_updateWhere('Attendance', { attendance_id: a.attendance_id }, patch, 'system:lateNudge');
        });
        ctx.done();
      });
    });
  }, { lock: false });
}

// ---------- attendanceCutoff (hourly) ----------

function attendanceCutoff() {
  if (!att_discordOn_()) return;
  job_run('attendanceCutoff', function (ctx) {
    var now = Date.now();
    db_where('CheckinPosts', function (p) { return p.status === 'open' && p.message_id && new Date(p.cutoff_at).getTime() <= now; }).forEach(function (p) {
      if (ctx.timeLeft() < 60000) return;
      att_finalize_(p, false);
      ctx.done();
    });
  }, { lock: false });
}

// Finalizes one post. force: a manager chose to close it even with unknown reactors (they are listed in the report).
function att_finalize_(post, force) {
  var ev = db_get('Events', post.event_id);
  var actor = 'system:attendanceCutoff';
  try {
    post.force = force;
    var r = att_syncReactions_(post, ev, true, actor);
    if (r.unmatched.length && !force) throw new Error(r.unmatched.length + ' reacting Discord user(s) are not linked to anyone on the roster');
    // Thread replies become notes.
    var notes = {};
    discord_threadMessages(post.message_id).forEach(function (m) { (notes[m.author_id] = notes[m.author_id] || []).push(m.content); });
    var people = {}, byDiscord = {};
    db_all('People').forEach(function (x) { people[x.person_id] = x; if (x.discord_user_id) byDiscord[x.discord_user_id] = x; });
    var rows = db_where('Attendance', function (a) { return a.event_id === post.event_id; });
    db_withLock(function () {
      rows.forEach(function (a) {
        var p = people[a.person_id];
        var n = p && p.discord_user_id && notes[p.discord_user_id];
        if (n) db_updateWhere('Attendance', { attendance_id: a.attendance_id }, { note: n.join(' / ').slice(0, 500) }, actor);
      });
    });
    discord_edit(post.channel_id, post.message_id, closedMessage(ev, eventTiming(ev, TEAM_TZ), TEAM_TZ));
    var reportRows = db_where('Attendance', function (a) { return a.event_id === post.event_id; }).map(function (a) {
      var p = people[a.person_id] || {};
      return { name: mem_name_(p).trim() || a.person_id, rsvp: a.rsvp || 'no_response', reactions: a.reactions, note: a.note, linked: !!p.discord_user_id, checkedIn: !!a.checked_in_at, place: a.checkin_place || '' };
    });
    r.unmatched.forEach(function (uid) { reportRows.push({ name: 'Unknown Discord user ' + uid, rsvp: 'attending', reactions: '', note: 'not on roster', linked: false }); });
    var rep = attendanceReport(ev.title + ' (' + formatWhen(eventTiming(ev, TEAM_TZ), TEAM_TZ) + ')', ev.hours, reportRows);
    var ch = cfg_get('discord_channel_attendance_report');
    var top = discord_post(ch, { content: rep.top, allowed_mentions: { parse: [] } });
    rep.tables.forEach(function (t) { discord_threadReply(ch, top.id, ev.title, t); });
    db_withLock(function () { db_updateWhere('CheckinPosts', { post_id: post.post_id }, { status: 'closed', last_error: '' }, actor); });
  } catch (e) {
    var err = String(e.message).slice(0, 300);
    db_withLock(function () { db_updateWhere('CheckinPosts', { post_id: post.post_id }, { status: 'failed', last_error: err }, actor); });
    att_alertManagers_('Attendance for "' + ev.title + '" was not closed: ' + err + '. Open Attendance in the team app to rerun it.');
  }
}

function att_alertManagers_(text) {
  var managers = db_where('Roles', function (r) { return parseList(r.roles).indexOf('manager') >= 0; }).map(function (r) { return r.person_id; });
  var sent = 0;
  db_where('People', function (p) { return managers.indexOf(p.person_id) >= 0 && p.discord_user_id; }).forEach(function (p) {
    try { discord_dm(p.discord_user_id, text); sent++; } catch (e) { /* fall back to email below */ }
  });
  if (!sent) job_alertAdmins_('attendanceCutoff', text);
}

// ---------- Manager page: check-in posts and reruns ----------

function api_checkinPosts(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var events = {};
    db_all('Events').forEach(function (e) { events[e.event_id] = e; });
    var posts = db_all('CheckinPosts').sort(function (a, b) { return String(b.posted_at).localeCompare(String(a.posted_at)); }).slice(0, 60);
    return {
      discordOn: att_discordOn_(), tokenSet: !!cfg_secretOptional('DISCORD_BOT_TOKEN'),
      posts: posts.map(function (p) {
        var e = events[p.event_id] || {};
        return { post_id: p.post_id, title: e.title || p.event_id, when: e.last_synced_snapshot ? formatWhen(eventTiming(e, TEAM_TZ), TEAM_TZ) : '',
          status: p.status, cutoff: p.cutoff_at ? formatAt(new Date(p.cutoff_at), TEAM_TZ) : '', last_error: p.last_error,
          link: p.message_id ? 'https://discord.com/channels/' + cfg_get('discord_guild_id') + '/' + p.channel_id + '/' + p.message_id : '' };
      })
    };
  });
}

// Rerun a failed cutoff. force: close it even if some reactors are not on the roster.
function api_rerunCutoff(sessionId, postId, force) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var p = db_get('CheckinPosts', postId);
    if (!p || p.status !== 'failed') throw new Error('USER: Only failed posts can be rerun.');
    if (!p.message_id) { // never posted: try posting again
      var row = att_postOne_(db_get('Events', p.event_id), p.channel_id || att_channel_(), postId);
      return { ok: row.status === 'open', status: row.status, last_error: row.last_error };
    }
    att_finalize_(p, !!force);
    var after = db_get('CheckinPosts', postId);
    return { ok: after.status === 'closed', status: after.status, last_error: after.last_error };
  });
}
