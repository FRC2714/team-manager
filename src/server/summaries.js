// Weekly summaries (CLAUDE.md section 8). Hourly job; acts when a summary is due and catches up on a missed run.
// Runs only when Discord is connected and _config discord_posting is "on".

function weeklySummaries() {
  if (!att_discordOn_()) return;
  job_run('weeklySummaries', function (ctx) {
    var now = new Date();
    var events = db_all('Events');
    var byId = {};
    events.forEach(function (e) { byId[e.event_id] = e; });
    ctx.done(sum_team_(now, events, byId));
    ctx.done(sum_mentor_(now, events));
  }, { lock: false });
}

function sum_text_(lines, empty) { return lines.length ? lines.join('\n') : empty; }
function sum_plain_(s) { return String(s).replace(/~~(.*?)~~/g, '[changed] $1').replace(/\*\*/g, ''); }

function sum_team_(now, events, byId) {
  var sched = lastScheduled(cfg_get('weekly_summary_time', 'SUN 12:00'), now, TEAM_TZ);
  var win = summaryWindow('team', sched, TEAM_TZ);
  var channel = cfg_get('discord_channel_announcements');
  var row = db_where('WeeklySummaries', function (r) { return r.kind === 'team' && String(r.window_start) === win.startYmd; })[0];
  var team = summaryEvents(events, 'team', win, ['team_meeting'], TEAM_TZ);
  var info = summaryEvents(events, 'team', win, ['informational'], TEAM_TZ).filter(function (e) { return e.status !== 'cancelled'; });
  var header = summaryHeader('team', win);
  var infoText = info.length ? '**Also this week (informational)**\n' + info.map(function (e) { return summaryLine(e, TEAM_TZ); }).join('\n') : '';

  if (!row) {
    if (now.getTime() >= win.end.getTime() - 86400000) return 0; // too late to be useful; wait for next week
    var shown = team.map(function (e) { return summaryItem(e, TEAM_TZ); });
    var body = sum_text_(shown.map(function (s) { return s.line; }), 'No team events this week.');
    var msg = discord_post(channel, { content: header, embeds: [{ description: body, color: 0x1565c0 }], allowed_mentions: { parse: [] } });
    var thread = infoText ? discord_threadReply(channel, msg.id, 'Informational', infoText) : null;
    db_withLock(function () {
      db_insert('WeeklySummaries', { kind: 'team', channel_id: channel, message_id: msg.id, window_start: win.startYmd, window_end: win.endYmd,
        shown_snapshot: JSON.stringify(shown), thread_message_id: thread ? thread.id : '' }, 'system:weeklySummaries');
    });
    sum_email_(header, shown, info);
    return 1;
  }
  // Edit in place until the window ends.
  if (now.getTime() >= win.end.getTime()) return 0;
  var lines = renderTeamSummary(JSON.parse(row.shown_snapshot || '[]'), team, byId, TEAM_TZ);
  var newBody = sum_text_(lines, 'No team events this week.');
  var props = PropertiesService.getScriptProperties();
  var key = 'summary_body_' + row.summary_id;
  if (props.getProperty(key) !== newBody) {
    discord_edit(row.channel_id, row.message_id, { content: header, embeds: [{ description: newBody, color: 0x1565c0 }], allowed_mentions: { parse: [] } });
    props.setProperty(key, newBody);
  }
  var tkey = 'summary_info_' + row.summary_id;
  if (infoText && props.getProperty(tkey) !== infoText) {
    if (row.thread_message_id) discord_edit(row.message_id, row.thread_message_id, { content: infoText, allowed_mentions: { parse: [] } });
    else {
      var t = discord_threadReply(row.channel_id, row.message_id, 'Informational', infoText);
      db_withLock(function () { db_updateWhere('WeeklySummaries', { summary_id: row.summary_id }, { thread_message_id: t.id }, 'system:weeklySummaries'); });
    }
    props.setProperty(tkey, infoText);
  }
  return 0;
}

// shown: summaryItem rows for team events; info: informational events.
function sum_email_(header, shown, info) {
  if (String(cfg_get('summary_email_parents', 'off')).toLowerCase() !== 'on') return; // Discord only until a manager turns this on
  var to = cfg_get('group_parents', '');
  if (!to) return;
  var title = sum_plain_(header);
  var ev = function (s) { return { when: s.when, title: String(s.title || '').replace(/\s*\[(MEALS|OPTIONAL)\]/gi, ''), place: s.location }; };
  mail_send_(to, 'BBQ Robotics: ' + title, {
    title: title.replace(/\s*\(.*\)$/, ''),
    intro: (/\((.*)\)$/.exec(title) || [])[1] || '',
    blocks: [
      shown.length ? { heading: 'Team events', events: shown.map(ev) } : { callout: 'No team events this week.', tone: 'info' },
      info.length ? { heading: 'Also this week', events: info.map(function (e) { return ev(summaryItem(e, TEAM_TZ)); }) } : null
    ],
    button: { label: 'RSVP and sign up for meals', path: '#calendar' }
  });
}

function sum_mentor_(now, events) {
  var sched = lastScheduled(cfg_get('mentor_summary_time', 'SUN 12:00'), now, TEAM_TZ);
  var win = summaryWindow('mentor', sched, TEAM_TZ);
  var done = db_where('WeeklySummaries', function (r) { return r.kind === 'mentor' && String(r.window_start) === win.startYmd; }).length;
  if (done || now.getTime() - sched.getTime() > 6 * 86400000) return 0;
  var list = summaryEvents(events, 'mentor', win, ['team_meeting', 'informational', 'mentor'], TEAM_TZ);
  var label = { team_meeting: '', informational: '[Info] ', mentor: '[Mentors] ' };
  var body = sum_text_(list.map(function (e) { return label[e.calendar_role] + summaryLine(e, TEAM_TZ); }), 'Nothing on the calendars.');
  var channel = cfg_get('discord_channel_mentors');
  var msg = discord_post(channel, { content: summaryHeader('mentor', win), embeds: [{ description: body.slice(0, 4000), color: 0x6a1b9a }], allowed_mentions: { parse: [] } });
  db_withLock(function () {
    db_insert('WeeklySummaries', { kind: 'mentor', channel_id: channel, message_id: msg.id, window_start: win.startYmd, window_end: win.endYmd,
      shown_snapshot: '', thread_message_id: '' }, 'system:weeklySummaries');
  });
  return 1;
}
