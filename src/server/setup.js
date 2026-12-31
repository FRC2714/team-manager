// One-time and repeatable setup (CLAUDE.md section 5, step 7).
// Run setupSheets() from the Apps Script editor as manager@. Safe to run again:
// it creates only what is missing, appends missing columns, and never reorders or overwrites data.

var SETUP_DRIVE_NAME = 'Team Manager';
var SETUP_FOLDERS = ['Uploads', 'Insurance cards', 'Receipts', 'Fab files', 'Backups', 'Trip packets', 'Runbooks', 'Discord media'];
var SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';
var FOLDER_MIME = 'application/vnd.google-apps.folder';

function setupSheets() {
  var props = PropertiesService.getScriptProperties();
  var driveId = setup_sharedDriveId_(props);

  SETUP_FOLDERS.forEach(function (name) { setup_folder_(driveId, name, props); });

  var masterId = setup_spreadsheet_(props, 'MASTER_SHEET_ID', 'Team Manager Master', driveId);
  var restrictedId = setup_spreadsheet_(props, 'RESTRICTED_SHEET_ID', 'Team Manager Restricted', driveId);

  // Both sheets use team time so dates typed in a cell mean Chicago dates (CLAUDE.md section 4).
  [masterId, restrictedId].forEach(function (id) { SpreadsheetApp.openById(id).setSpreadsheetTimeZone('America/Chicago'); });
  setup_tabs_(SpreadsheetApp.openById(masterId), schemaTabs(false));
  setup_tabs_(SpreadsheetApp.openById(restrictedId), schemaTabs(true));

  // Viewers and commenters cannot download, print or copy the Restricted Sheet.
  Drive.Files.update({ copyRequiresWriterPermission: true }, restrictedId, null, { supportsAllDrives: true });

  setup_seedConfig_(SpreadsheetApp.openById(masterId));
  setup_seedProjects_();
  tcache_bumpAll_(); // cached copies may lack new tabs or columns

  console.log('Setup done. Master and Restricted sheet IDs are saved in Script Properties.');
}

function setup_sharedDriveId_(props) {
  var id = props.getProperty('SHARED_DRIVE_ID');
  if (id) return id;
  var res = Drive.Drives.list({ q: "name = '" + SETUP_DRIVE_NAME + "'", pageSize: 10 });
  var drives = (res.drives || []);
  if (drives.length !== 1) {
    throw new Error('Expected exactly one Shared Drive named "' + SETUP_DRIVE_NAME + '" visible to this account, found ' + drives.length + '.');
  }
  props.setProperty('SHARED_DRIVE_ID', drives[0].id);
  return drives[0].id;
}

function setup_findInDrive_(driveId, name, mime) {
  var q = "name = '" + name.replace(/'/g, "\\'") + "' and mimeType = '" + mime + "' and '" + driveId + "' in parents and trashed = false";
  var res = Drive.Files.list({ q: q, corpora: 'drive', driveId: driveId, includeItemsFromAllDrives: true, supportsAllDrives: true, fields: 'files(id,name)' });
  return (res.files || [])[0] || null;
}

function setup_folder_(driveId, name, props) {
  var key = 'FOLDER_' + name.toUpperCase().replace(/\s+/g, '_');
  if (props.getProperty(key)) return props.getProperty(key);
  var f = setup_findInDrive_(driveId, name, FOLDER_MIME) ||
    Drive.Files.create({ name: name, mimeType: FOLDER_MIME, parents: [driveId] }, null, { supportsAllDrives: true });
  props.setProperty(key, f.id);
  return f.id;
}

function setup_spreadsheet_(props, key, name, driveId) {
  var id = props.getProperty(key);
  if (id) return id;
  var f = setup_findInDrive_(driveId, name, SPREADSHEET_MIME) ||
    Drive.Files.create({ name: name, mimeType: SPREADSHEET_MIME, parents: [driveId] }, null, { supportsAllDrives: true });
  props.setProperty(key, f.id);
  return f.id;
}

function setup_tabs_(ss, tabs) {
  tabs.forEach(function (tab) {
    var sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
    var lastCol = sh.getLastColumn();
    var existing = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].filter(function (h) { return h !== ''; }) : [];
    var missing = existing.length ? schemaMissingColumns(tab, existing) : schemaHeaders(tab);
    if (missing.length) {
      sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]);
    }
    var width = existing.length + missing.length;
    sh.getRange(1, 1, 1, width).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (SCHEMA_TABLES[tab].hidden) sh.hideSheet();
    if (!sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(function (p) { return p.getDescription() === 'header'; })) {
      sh.getRange(1, 1, 1, Math.max(width, 1)).protect().setDescription('header').setWarningOnly(true);
    }
  });
  // Drop the default empty first sheet once our tabs exist.
  var def = ss.getSheetByName('Sheet1');
  if (def && tabs.indexOf('Sheet1') < 0 && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
}

function setup_seedConfig_(ss) {
  var sh = ss.getSheetByName('_config');
  sh.getRange('B:B').setNumberFormat('@');
  var values = sh.getDataRange().getValues();
  var have = {};
  for (var i = 1; i < values.length; i++) have[String(values[i][0]).trim()] = true;
  var headers = values[0];
  var now = new Date();
  var rows = CFG_DEFAULTS.filter(function (kv) { return !have[kv[0]]; }).map(function (kv) {
    var o = { key: kv[0], value: kv[1], created_at: now, updated_at: now, updated_by: 'system:setup' };
    return headers.map(function (h) { return o[h] === undefined ? '' : o[h]; });
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
}

function setup_seedProjects_() {
  db_withLock(function () {
    var hasMisc = db_all('Projects').some(function (p) { return p.name === 'Miscellaneous'; });
    if (!hasMisc) db_insert('Projects', { name: 'Miscellaneous', archived: false }, 'system:setup');
  });
}

// Run once from the editor as manager@: gives the account running it the manager and admin roles,
// so the first admin can sign in to the web app and grant everyone else access from there.
function setupBootstrapAdmin() {
  var email = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Could not tell which account is running this.');
  db_withLock(function () {
    var row = db_all('Roles').filter(function (r) { return String(r.email).toLowerCase() === email; })[0];
    if (!row) db_insert('Roles', { email: email, person_id: '', roles: 'manager, admin' }, 'system:setup');
    else if (parseList(row.roles).indexOf('admin') < 0) db_updateWhere('Roles', { email: row.email }, { roles: parseList(row.roles).concat(['manager', 'admin']).filter(function (r, i, a) { return a.indexOf(r) === i; }).join(', ') }, 'system:setup');
  });
  console.log('Roles: ' + email + ' is a manager and admin.');
}

// Read-only status for setup: which Script Properties keys are set (names only, never values),
// which _config keys are blank, and the calendars manager@ can see. Run from the editor.
function setupStatus() {
  var keys = ['DISCORD_BOT_TOKEN', 'DISCORD_CLIENT_SECRET', 'GITHUB_TOKEN', 'GIS_CLIENT_ID', 'MASTER_SHEET_ID', 'RESTRICTED_SHEET_ID', 'SHARED_DRIVE_ID'];
  var props = PropertiesService.getScriptProperties();
  console.log('Script Properties set: ' + keys.filter(function (k) { return !!props.getProperty(k); }).join(', '));
  console.log('Script Properties missing: ' + keys.filter(function (k) { return !props.getProperty(k); }).join(', '));
  var cfg = cfg_all();
  console.log('_config blank: ' + Object.keys(cfg).filter(function (k) { return String(cfg[k]).trim() === ''; }).join(', '));
  var cals = Calendar.CalendarList.list({ maxResults: 250 }).items || [];
  cals.forEach(function (c) { console.log('Calendar: "' + c.summary + '" role=' + c.accessRole + (c.primary ? ' (primary)' : '')); });
}

// Creates the three team calendars owned by manager@ (CLAUDE.md section 8) and hooks them up.
// Safe to rerun: a role that already has a calendar is left alone. Sharing:
// - every manager on the Roles tab (team2714.com or personal email) can edit all three;
// - Team Meetings and Informational are readable by everyone in team2714.com;
// - Mentor-only stays with managers (mentors are added from Calendar sharing by hand for now).
var SETUP_CALENDARS_ = [
  ['team_meeting', 'BBQ Robotics: Team Meetings', 'Build meetings, open shop, competitions and outreach. Attendance is taken. Add [MEALS] or [OPTIONAL] to a title.', true],
  ['informational', 'BBQ Robotics: Informational', 'School closures, deadlines, kickoff stream. No attendance.', true],
  ['mentor', 'BBQ Robotics: Mentor-only', 'Adult availability and leadership meetings.', false]
];

function setupCalendars() {
  var managers = db_where('Roles', function (r) { return parseList(r.roles).indexOf('manager') >= 0; })
    .map(function (r) { return String(r.email).trim().toLowerCase(); })
    .filter(function (e) { return e && e !== Session.getEffectiveUser().getEmail().toLowerCase(); });
  db_withLock(function () {
    SETUP_CALENDARS_.forEach(function (c) {
      var role = c[0];
      var hit = db_where('Calendars', function (r) { return r.role === role; })[0];
      if (hit && hit.calendar_id) { console.log(role + ': already set (' + hit.calendar_id + ')'); return; }
      var cal = Calendar.Calendars.insert({ summary: c[1], description: c[2], timeZone: 'America/Chicago' });
      managers.forEach(function (email) {
        Calendar.Acl.insert({ role: 'writer', scope: { type: 'user', value: email } }, cal.id, { sendNotifications: false });
      });
      if (c[3]) Calendar.Acl.insert({ role: 'reader', scope: { type: 'domain', value: 'team2714.com' } }, cal.id, { sendNotifications: false });
      var def = SETTINGS_CAL_ROLES_.filter(function (r) { return r[0] === role; })[0];
      var row = { calendar_key: role, calendar_id: cal.id, role: role, discord_channel_id: String(cfg_get(def[2], '')) };
      if (hit) db_updateRow_('Calendars', hit, row, 'system:setupCalendars');
      else db_insert('Calendars', row, 'system:setupCalendars');
      PropertiesService.getScriptProperties().deleteProperty('synctoken_' + role);
      console.log(role + ': created "' + c[1] + '", shared with ' + managers.length + ' manager(s)' + (c[3] ? ' and team2714.com (read)' : ''));
    });
  });
}

// One-time copy of the upcoming events from the old team calendar (2026-12-13). Safe to rerun: skips titles already there.
function setupCopyDecemberEvents() {
  var loc = 'REV Robotics, 2941 Commodore Dr #110, Carrollton, TX 75007, USA';
  var cal = {};
  db_all('Calendars').forEach(function (r) { cal[r.role] = r.calendar_id; });
  [
    ['team_meeting', '2714 BBQ Team Meeting', '2026-12-15T18:00:00-06:00', '2026-12-15T21:00:00-06:00'],
    ['informational', '2714 BBQ Induction Ceremony Setup', '2026-12-16T18:00:00-06:00', '2026-12-16T18:30:00-06:00'],
    ['team_meeting', '2714 BBQ Induction Ceremony', '2026-12-16T18:30:00-06:00', '2026-12-16T20:30:00-06:00'],
    ['team_meeting', '2714 BBQ Team Meeting', '2026-12-17T18:00:00-06:00', '2026-12-17T21:00:00-06:00']
  ].forEach(function (e) {
    var existing = Calendar.Events.list(cal[e[0]], { timeMin: e[2], timeMax: e[3], singleEvents: true }).items || [];
    if (existing.some(function (x) { return x.summary === e[1]; })) { console.log('Already there: ' + e[1] + ' ' + e[2]); return; }
    Calendar.Events.insert({ summary: e[1], location: loc, start: { dateTime: e[2], timeZone: 'America/Chicago' }, end: { dateTime: e[3], timeZone: 'America/Chicago' } }, cal[e[0]], { sendUpdates: 'none' });
    console.log('Added to ' + e[0] + ': ' + e[1] + ' ' + e[2]);
  });
  calendarSync();
}
