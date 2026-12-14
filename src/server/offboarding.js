// People leaving, 90-day retention and the June rollover (docs/season.md). Rules in domain/offboardRules.js.
// Nothing here deletes or removes by itself: the nightly job stamps dates and queues rows, a manager clicks.

var OFB_RESTRICTED_ = ['Emergency', 'Insurance', 'Consent'];

function ofb_restrictedCounts_() {
  var n = {};
  OFB_RESTRICTED_.forEach(function (tab) { db_all(tab).forEach(function (r) { if (r.person_id) n[r.person_id] = (n[r.person_id] || 0) + 1; }); });
  return n;
}

function offboarding() {
  job_run('offboarding', function (ctx) {
    var today = ymdOf(new Date(), TEAM_TZ), actor = 'system:offboarding';
    db_withLock(function () {
      leftDateChanges(db_all('People'), today).forEach(function (c) { db_update('People', c.person_id, { left_date: c.left_date }, actor); ctx.done(); });
      var days = Number(cfg_get('offboard_suspend_days', '30'));
      var plan = planOffboarding(db_all('People'), db_all('Roles'), db_all('Provisioning'), today, days >= 0 ? days : 30);
      db_insertMany('Provisioning', plan.add, actor);
      plan.cancel.forEach(function (id) { db_update('Provisioning', id, { status: 'skipped', result: 'Back on the team' }, actor); });
      if (plan.add.length) ctx.done(plan.add.length);
    });
    rem_weekly_('retention_week', 'MON 05:00', function () {
      var due = retentionList(db_all('People'), ofb_restrictedCounts_(), today).filter(function (r) { return r.due; });
      if (due.length) staff_email_(staff_managerEmails_(), '[Team Manager] Private records to delete (' + due.length + ')', {
        audience: 'staff', title: 'Private records to delete',
        blocks: [{ callout: due.length + (due.length === 1 ? ' person' : ' people') + ' left more than ' + RETENTION_DAYS + ' days ago and still ' + (due.length === 1 ? 'has' : 'have') + ' medical or insurance records on file.', tone: 'warn' }],
        intro: 'Team policy is to delete these ' + RETENTION_DAYS + ' days after someone leaves. The Season page lists who they are.',
        button: { label: 'Open the Season page', path: '#season' }
      });
    });
  }, { lock: false });
}

// ---------- Season page ----------

function ofb_rollover_() {
  var season = mem_season_(), st = {};
  try { st = JSON.parse(PropertiesService.getScriptProperties().getProperty('rollover') || '{}'); } catch (e) { st = {}; }
  // The last step moves the season forward, which starts a clean slate for next June.
  return st.season === season ? st : { season: season, done: {} };
}

function api_season(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var today = ymdOf(new Date(), TEAM_TZ), people = db_all('People'), season = mem_season_(), st = ofb_rollover_();
    var tables = {}; ['Attendance', 'Purchases', 'FabJobs', 'StatusHistory', 'CheckinPosts', 'Events'].forEach(function (t) { tables[t] = db_all(t); });
    var arch = archivePlan(tables, Date.now());
    var byName = function (a, b) { return a.name.localeCompare(b.name); };
    return {
      season: season, next: String(Number(season) + 1), open: rolloverOpen(season, today), done: st.done, steps: ROLLOVER_STEPS, archiveLink: st.archiveLink || '',
      archive: Object.keys(arch).map(function (t) { return { tab: t, count: arch[t].length }; }),
      graduates: graduates(people, season).map(staff_name_).sort(),
      retention: retentionList(people, ofb_restrictedCounts_(), today).map(function (r) { return { person_id: r.person.person_id, name: staff_name_(r.person), left: r.left, deleteOn: r.deleteOn, due: r.due }; }),
      active: people.filter(function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor'); }).map(function (p) { return { person_id: p.person_id, name: staff_name_(p), type: p.type }; }).sort(byName),
      left: people.filter(function (p) { return hasLeft(p); }).map(function (p) { return { person_id: p.person_id, name: staff_name_(p), status: p.status, left: toYmd(p.left_date) }; }).sort(function (a, b) { return b.left.localeCompare(a.left) || byName(a, b); }),
      suspendDays: Number(cfg_get('offboard_suspend_days', '30'))
    };
  });
}

// Someone leaves the team (inactive or alumni) or comes back (active). Access follows through the Accounts queue.
function api_personStatus(sessionId, personId, status) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    if (['active', 'inactive', 'alumni'].indexOf(status) < 0) throw new Error('USER: Choose active, inactive or alumni.');
    if (personId === access.person_id) throw new Error('USER: Ask another manager to change your own record.');
    db_withLock(function () {
      var p = db_get('People', personId);
      if (!p) throw new Error('USER: That person is not on the roster.');
      db_update('People', personId, { status: status, left_date: status === 'active' ? '' : toYmd(p.left_date) || ymdOf(new Date(), TEAM_TZ) }, access.email);
    });
    return {};
  });
}

// Deletes medical, insurance and consent rows for the people ticked, only if they really are past the limit.
function api_retentionDelete(sessionId, personIds) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), files = [], n = 0, left = 0;
    db_withLock(function () {
      var ok = {}, hit = function (r) { return !!ok[r.person_id]; };
      retentionList(db_all('People'), ofb_restrictedCounts_(), ymdOf(new Date(), TEAM_TZ)).forEach(function (r) { if (r.due && (personIds || []).indexOf(r.person.person_id) >= 0) ok[r.person.person_id] = true; });
      n = Object.keys(ok).length;
      if (!n) throw new Error('USER: None of those records are past the limit.');
      files = orphanCardFiles(db_where('Insurance', hit), db_where('Insurance', function (r) { return !hit(r); }));
      // Card photos go first: if one fails, its row is still here and the click can be repeated.
      files.forEach(function (id) { try { Drive.Files.update({ trashed: true }, id, null, { supportsAllDrives: true }); } catch (e) { if (!/not found/i.test(e.message)) left++; } });
      if (left) throw new Error('USER: ' + left + ' insurance card photos could not be removed, so nothing was deleted. Try again.');
      OFB_RESTRICTED_.forEach(function (tab) { db_deleteWhere(tab, hit, access.email); });
      em_log_(access.email, Object.keys(ok), 'retention delete');
    });
    return { people: n, files: files.length };
  });
}

// Runs one rollover step. Safe to repeat. Returns {done, left}; the page calls again while done is false.
function api_rolloverStep(sessionId, step) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), st = ofb_rollover_(), today = ymdOf(new Date(), TEAM_TZ);
    if (!rolloverOpen(st.season, today)) throw new Error('USER: The rollover opens on June 1.');
    var i = ROLLOVER_STEPS.indexOf(step);
    if (i < 0 || ROLLOVER_STEPS.slice(0, i).some(function (s) { return !st.done[s]; })) throw new Error('USER: Finish the steps before this one first.');
    var save = function () { PropertiesService.getScriptProperties().setProperty('rollover', JSON.stringify(st)); };
    var left = 0;
    if (step === 'backup') backupNow();
    if (step === 'archive') left = ofb_archive_(st, access.email, save);
    if (step === 'graduates') db_withLock(function () {
      graduates(db_all('People'), st.season).forEach(function (p) { db_update('People', p.person_id, { status: 'alumni', left_date: today }, access.email); });
    });
    if (!left) { st.done[step] = today; save(); }
    if (step === 'season') db_withLock(function () {
      var row = db_where('_config', function (r) { return String(r.key).trim() === 'season'; })[0];
      if (!row) throw new Error('USER: There is no season in Settings.');
      db_updateRow_('_config', row, { value: String(Number(st.season) + 1) }, access.email);
    });
    return { done: !left, left: left };
  });
}

// Copies up to 500 finished rows of one tab into the season file, checks they arrived, then deletes them here.
// Returns how many rows are still to move.
function ofb_archive_(st, actor, save) {
  var left = 0;
  db_withLock(function () {
    if (!st.archiveId) {
      var name = 'Team Manager archive, season ' + st.season, drive = cfg_secret('SHARED_DRIVE_ID');
      var f = setup_findInDrive_(drive, name, SPREADSHEET_MIME) || Drive.Files.create({ name: name, mimeType: SPREADSHEET_MIME, parents: [drive] }, null, { supportsAllDrives: true });
      st.archiveId = f.id; st.archiveLink = 'https://docs.google.com/spreadsheets/d/' + f.id; save();
    }
    var tables = {}; ['Attendance', 'Purchases', 'FabJobs', 'StatusHistory', 'CheckinPosts', 'Events'].forEach(function (t) { tables[t] = db_loadForWrite_(t).rows; });
    var plan = archivePlan(tables, Date.now()), tab = Object.keys(plan).filter(function (t) { return plan[t].length; })[0];
    if (!tab) return;
    var ids = plan[tab].slice(0, 500), want = {}, t = db_loadForWrite_(tab), idf = db_idField_(tab);
    ids.forEach(function (id) { want[id] = true; });
    var ss = SpreadsheetApp.openById(st.archiveId), sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
    if (!sh.getLastRow()) { sh.getRange(1, 1, 1, t.headers.length).setValues([t.headers]).setFontWeight('bold'); sh.setFrozenRows(1); }
    var idCol = t.headers.indexOf(idf) + 1;
    var have = function () { var o = {}; if (sh.getLastRow() > 1) sh.getRange(2, idCol, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { o[r[0]] = true; }); return o; };
    var already = have();
    var rows = t.rows.filter(function (r) { return want[r[idf]] && !already[r[idf]]; }).map(function (r) { return db_rowArray_(t, r); });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, t.headers.length).setValues(rows);
    SpreadsheetApp.flush();
    var now = have();
    if (ids.some(function (id) { return !now[id]; })) throw new Error('USER: Some ' + tab + ' rows did not reach the archive file, so nothing was removed. Try again.');
    db_deleteWhere(tab, function (r) { return !!want[r[idf]]; }, actor);
    left = Object.keys(plan).reduce(function (n, k) { return n + plan[k].length; }, 0) - ids.length;
  });
  return left;
}
