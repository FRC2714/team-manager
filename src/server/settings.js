// Settings (admins): edit the non-secret _config values and pick which Google Calendars the team uses.
// Secrets stay in Script Properties and are never shown or edited here.

var SETTINGS_CAL_ROLES_ = [
  ['team_meeting', 'Team Meetings (attendance is taken)', 'discord_channel_announcements'],
  ['informational', 'Informational (closures, deadlines)', 'discord_channel_announcements'],
  ['mentor', 'Mentor-only', 'discord_channel_mentors']
];

function settings_requireAdmin_(sessionId) {
  var access = auth_require(sessionId, ['admin']);
  if (access.mentorViewOnly && !isManager(access)) throw new Error('FORBIDDEN');
  return access;
}

function api_settingsGet(sessionId) {
  return api_wrap_(function () {
    settings_requireAdmin_(sessionId);
    var cfg = cfg_all();
    var keys = CFG_DEFAULTS.map(function (kv) { return kv[0]; });
    Object.keys(cfg).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    var visible = (Calendar.CalendarList.list({ maxResults: 250 }).items || []).map(function (c) {
      return { id: c.id, name: c.summary, access: c.accessRole, primary: !!c.primary };
    });
    var assigned = {};
    db_all('Calendars').forEach(function (r) { assigned[r.role] = r.calendar_id; });
    return {
      config: keys.map(function (k) { return { key: k, value: cfg[k] === undefined ? '' : String(cfg[k]) }; }),
      calendars: visible,
      roles: SETTINGS_CAL_ROLES_.map(function (r) { return { role: r[0], label: r[1], calendar_id: assigned[r[0]] || '' }; })
    };
  });
}

function api_settingsSet(sessionId, key, value) {
  return api_wrap_(function () {
    var access = settings_requireAdmin_(sessionId);
    key = String(key || '').trim();
    if (!/^[a-z0-9_]+$/.test(key)) throw new Error('USER: Unknown setting.');
    return db_withLock(function () {
      // Keep values as plain text so Sheets never turns "16:00" or "2027-01-10" into dates.
      cfg_masterSheet().getSheetByName('_config').getRange('B:B').setNumberFormat('@');
      var hit = db_where('_config', function (r) { return String(r.key).trim() === key; })[0];
      if (hit) db_updateRow_('_config', hit, { value: String(value == null ? '' : value).trim() }, access.email);
      else db_insert('_config', { key: key, value: String(value == null ? '' : value).trim() }, access.email);
      return { key: key };
    });
  });
}

// Assign a visible calendar to a role (or clear it with an empty id). Sync starts fresh for a changed calendar.
function api_calendarAssign(sessionId, role, calendarId) {
  return api_wrap_(function () {
    var access = settings_requireAdmin_(sessionId);
    var def = SETTINGS_CAL_ROLES_.filter(function (r) { return r[0] === role; })[0];
    if (!def) throw new Error('USER: Unknown calendar role.');
    calendarId = String(calendarId || '').trim();
    if (calendarId) {
      var ok = (Calendar.CalendarList.list({ maxResults: 250 }).items || []).some(function (c) { return c.id === calendarId; });
      if (!ok) throw new Error('USER: manager@ cannot see that calendar. Share it with manager@team2714.com first.');
    }
    return db_withLock(function () {
      var hit = db_where('Calendars', function (r) { return r.role === role; })[0];
      var row = { calendar_key: role, calendar_id: calendarId, role: role, discord_channel_id: String(cfg_get(def[2], '')) };
      if (hit) db_updateRow_('Calendars', hit, row, access.email);
      else db_insert('Calendars', row, access.email);
      PropertiesService.getScriptProperties().deleteProperty('synctoken_' + role);
      return { role: role, calendar_id: calendarId };
    });
  });
}

// ---------- System check (admins) ----------
// What the editor-only setup steps would show: scheduled triggers, which secrets are set (names only,
// never values), blank settings and each job's last run. Repair runs setupSheets and setupTriggers,
// both safe to rerun, so admins never need the Apps Script editor for them.
var SETTINGS_SECRET_KEYS_ = ['DISCORD_BOT_TOKEN', 'DISCORD_CLIENT_SECRET', 'GITHUB_TOKEN', 'GIS_CLIENT_ID', 'MASTER_SHEET_ID', 'RESTRICTED_SHEET_ID', 'SHARED_DRIVE_ID'];

function settings_systemCheck_() {
  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); have[h] = (have[h] || 0) + 1; });
  var triggers = JOB_TRIGGERS_.map(function (j) { return { name: j[0], every: j[1] === 'daily' ? 'daily at ' + j[2] + ':00' : 'every ' + j[1] + ' min', installed: !!have[j[0]] }; });
  triggers.push({ name: 'sheetChanged', every: 'on hand edits (one per sheet)', installed: (have.sheetChanged || 0) >= 2 });
  var props = PropertiesService.getScriptProperties();
  var cfg = cfg_all();
  var blank = CFG_DEFAULTS.map(function (kv) { return kv[0]; }).filter(function (k) { return cfg[k] === undefined || String(cfg[k]).trim() === ''; });
  // Last run per job from the newest 3000 Jobs rows (read directly; the tab grows all day).
  var jobs = {};
  var sh = cfg_masterSheet().getSheetByName('Jobs');
  var last = sh.getLastRow();
  if (last > 1) {
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var col = function (n) { return head.indexOf(n); };
    var start = Math.max(2, last - 2999);
    sh.getRange(start, 1, last - start + 1, head.length).getValues().forEach(function (r) {
      var name = r[col('job')]; if (!name) return;
      var j = jobs[name] || (jobs[name] = { job: name, last: '', status: '', error: '', lastOk: '' });
      var at = r[col('started')] instanceof Date ? r[col('started')].toISOString() : String(r[col('started')]);
      if (at >= j.last) { j.last = at; j.status = r[col('status')]; j.error = String(r[col('error')] || '').slice(0, 200); }
      if (r[col('status')] !== 'failed' && at >= j.lastOk) j.lastOk = at;
    });
  }
  return {
    triggers: triggers,
    secrets: SETTINGS_SECRET_KEYS_.map(function (k) { return { key: k, set: !!props.getProperty(k) }; }),
    blank: blank,
    jobs: Object.keys(jobs).sort().map(function (k) { return jobs[k]; })
  };
}

function api_systemCheck(sessionId) {
  return api_wrap_(function () { settings_requireAdmin_(sessionId); return settings_systemCheck_(); });
}

function api_systemRepair(sessionId) {
  return api_wrap_(function () {
    var access = settings_requireAdmin_(sessionId);
    setupSheets();
    setupTriggers();
    db_audit_(access.email, '_config', [['system', 'repair', '', 'setupSheets + setupTriggers']]);
    return settings_systemCheck_();
  });
}
