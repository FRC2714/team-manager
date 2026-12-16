// Help needed: the Discord ask before events with open meal, chaperone, volunteer or supervision spots,
// and the managers' email when someone pulls out late. Rules in domain/helpRules.js; page in client/view-help.html.

function help_channel_(ev) {
  if (ev.calendar_role === 'mentor') return cfg_get('discord_channel_mentors', '');
  return cfg_get('discord_channel_help', '') || att_channel_();
}

function help_parse_(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }

// Runs after checkinPosts (every 15 minutes) and only when Discord posting is on.
function helpPosts() {
  if (!att_discordOn_()) return;
  job_run('helpPosts', function (ctx) {
    if (!('help_post' in db_load_('Events').index)) throw new Error('The Events tab has no help_post column. Run Repair on the Settings page.');
    var now = new Date(), slots = {}, failed = [];
    db_all('Signups').forEach(function (s) { (slots[s.event_id] = slots[s.event_id] || []).push(s); });
    var items = db_where('Events', function (e) { return slots[e.event_id] || e.help_post; }).map(function (e) {
      return { event: e, start: eventTiming(e, TEAM_TZ).start.getTime(), slots: slots[e.event_id] || [], post: help_parse_(e.help_post) };
    });
    helpPostPlan(items, now.getTime(), tzParts(now, TEAM_TZ).h, { daysBefore: cfg_get('help_post_days_before', 2) }).forEach(function (a) {
      if (ctx.timeLeft() < 30000) return;
      var ev = a.event, msg = helpMessage(ev, eventTiming(ev, TEAM_TZ), a.needs, mem_appUrl_(), TEAM_TZ, a.cancelled), post;
      try {
        if (a.action === 'post') {
          var ch = help_channel_(ev);
          if (!ch) return;
          post = { channel_id: ch, message_id: discord_post(ch, msg).id, posted_at: now.toISOString(), shown: a.shown };
        } else {
          discord_edit(a.post.channel_id, a.post.message_id, msg);
          post = Object.assign({}, a.post, { shown: a.shown });
        }
      } catch (e) {
        failed.push(ev.title + ': ' + e.message);
        if (a.action !== 'post') return; // an edit is tried again next run
        post = { tries: ((a.post || {}).tries || 0) + 1, tried_at: now.toISOString(), error: String(e.message).slice(0, 200) };
      }
      db_withLock(function () { db_update('Events', ev.event_id, { help_post: post }, 'system:helpPosts'); });
      ctx.done();
    });
    if (failed.length) throw new Error('Help needed posts failed. ' + failed.join(' | '));
  }, { lock: false });
}

// Someone pulled out of a spot less than 3 days before the event: tell the managers so they can find someone.
// what: 'Chaperone', 'the team meal'... Never throws; the withdrawal already happened.
function help_lateWithdraw_(eventId, what, who) {
  try {
    var ev = db_get('Events', eventId);
    if (!ev || ev.status === 'cancelled') return;
    var t = eventTiming(ev, TEAM_TZ);
    if (!helpIsLate(t.start.getTime(), Date.now())) return;
    staff_email_(staff_managerEmails_(), '[Team Manager] ' + who + ' pulled out: ' + ev.title, {
      audience: 'staff', title: 'A spot opened up',
      intro: who + ' is no longer doing ' + what + ' for ' + ev.title + ', ' + formatWhen(t, TEAM_TZ) + '.',
      blocks: [{ text: 'The spot is open again on the Help needed page' + (att_discordOn_() ? ', and the Discord help post shows it' : '') + '.' }],
      button: { label: 'Open Help needed', path: '#help/' + encodeURIComponent(eventId) }
    });
  } catch (e) {
    console.error('Late withdrawal email failed: ' + e.message);
  }
}
