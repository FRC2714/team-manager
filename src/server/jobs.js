// Scheduled job runner. Every job: script lock if it writes, a Jobs row, admin email on failure,
// stop before the time budget and save a cursor so the next trigger resumes.

var JOB_BUDGET_MS = 5 * 60 * 1000 - 20000; // stop before 5 minutes, with margin

// fn(ctx) does the work. ctx: {cursor, timeLeft(), done(n), setCursor(c)}.
// Return value is ignored; set ctx.setCursor('') when the job finished all its work.
function job_run(name, fn, opts) {
  opts = opts || {};
  TCACHE_.off = true; // jobs always work from the sheet itself
  var started = new Date();
  var props = PropertiesService.getScriptProperties();
  var cursorKey = 'cursor_' + name;
  var ctx = {
    cursor: props.getProperty(cursorKey) || '',
    processed: 0,
    timeLeft: function () { return JOB_BUDGET_MS - (Date.now() - started.getTime()); },
    done: function (n) { ctx.processed += (n || 1); },
    setCursor: function (c) {
      ctx.cursor = c || '';
      if (ctx.cursor) props.setProperty(cursorKey, ctx.cursor); else props.deleteProperty(cursorKey);
    }
  };
  var status = 'ok', error = '';
  try {
    if (opts.lock === false) fn(ctx);
    else db_withLock(function () { fn(ctx); });
  } catch (e) {
    status = 'failed';
    error = String(e && e.message || e).slice(0, 500);
    job_alertAdmins_(name, error);
  }
  try {
    db_withLock(function () {
      db_insert('Jobs', {
        job: name, started: started, finished: new Date(), rows_processed: ctx.processed,
        cursor: ctx.cursor, status: ctx.cursor && status === 'ok' ? 'partial' : status, error: error
      }, 'system:' + name);
    });
  } catch (e2) {
    console.error('Could not write Jobs row for ' + name + ': ' + e2.message);
  }
  if (status === 'failed' && opts.rethrow) throw new Error(error);
}

function job_alertAdmins_(name, error) {
  try {
    var to = cfg_adminEmails();
    if (!to.length) return;
    mail_send_(to, '[Team Manager] Job failed: ' + name, {
      audience: 'staff', title: 'A scheduled job failed',
      intro: 'The job "' + name + '" stopped with an error.',
      blocks: [{ heading: 'Error', callout: String(error), tone: 'bad' }],
      note: 'Each run is listed on the Jobs tab of the Master Sheet.'
    });
  } catch (e) {
    console.error('Could not email admins: ' + e.message);
  }
}

// Installs every scheduled trigger and the two that watch the sheets for hand edits (run once from the editor as manager@; safe to rerun).
var JOB_TRIGGERS_ = [
  ['calendarSync', 15], ['checkinPosts', 15], ['lateNudge', 10], ['attendanceCutoff', 60], ['weeklySummaries', 60], ['noResponseAlert', 60], ['fabNotifications', 15], ['discordMedia', 30],
  ['purchaseFollowUp', 'daily', 8], ['accountReconcile', 'daily', 2], ['backup', 'daily', 3],
  ['morningReminders', 'daily', 8], ['tripPacket', 60], ['complianceSweep', 'daily', 4], ['offboarding', 'daily', 5]
];
function setupTriggers() {
  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { have[t.getHandlerFunction()] = true; });
  JOB_TRIGGERS_.forEach(function (j) {
    if (have[j[0]]) return;
    var b = ScriptApp.newTrigger(j[0]).timeBased();
    if (j[1] === 'daily') b.everyDays(1).atHour(j[2]).inTimezone(TEAM_TZ);
    else if (j[1] >= 60) b.everyHours(j[1] / 60); else b.everyMinutes(j[1]);
    b.create();
  });
  tcache_installWatch_();
  console.log('Triggers: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
}
