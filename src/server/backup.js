// Saturday backups (CLAUDE.md section 13, docs/backups.md). Whole-file copies into the Backups folder of
// the Shared Drive. Contents are never read, logged or emailed here.

var BACKUP_SHEETS_ = [
  { key: 'MASTER_SHEET_ID', base: 'Team Manager Master' },
  { key: 'RESTRICTED_SHEET_ID', base: 'Team Manager Restricted', restricted: true }
];

// Daily trigger. Copies on Saturday; a missed or failed copy is tried again every day until it works.
function backup() { job_run('backup', function (ctx) { backup_run_(ctx, false); }); }

// Run from the editor for an extra copy right now, for example before a big cleanup.
function backupNow() { job_run('backup', function (ctx) { backup_run_(ctx, true); }, { rethrow: true }); }

function backup_run_(ctx, force) {
  var now = new Date(), today = ymdOf(now, TEAM_TZ);
  var folder = cfg_secret('FOLDER_BACKUPS');
  var bases = BACKUP_SHEETS_.map(function (s) { return s.base; });
  var due = force ? bases : backupsDue(bases, backup_list_(folder), ymdOf(lastScheduled('SAT 00:00', now, TEAM_TZ), TEAM_TZ));
  var failed = [];
  BACKUP_SHEETS_.forEach(function (s) {
    if (due.indexOf(s.base) < 0) return;
    try {
      var file = { name: backupName(s.base, today), parents: [folder] };
      if (s.restricted) file.copyRequiresWriterPermission = true; // viewers cannot download, as on the original
      Drive.Files.copy(file, cfg_secret(s.key), { supportsAllDrives: true });
      ctx.done();
    } catch (e) { failed.push(s.base + ': ' + e.message); }
  });
  // Old copies go only after the new ones worked, so a broken backup never eats the good ones.
  if (failed.length) throw new Error('Not backed up. ' + failed.join(' | '));
  var live = BACKUP_SHEETS_.map(function (s) { return cfg_secret(s.key); });
  backupsToRemove(bases, backup_list_(folder), today, live).forEach(function (f) {
    Drive.Files.update({ trashed: true }, f.id, null, { supportsAllDrives: true });
    ctx.done();
  });
}

function backup_list_(folder) {
  var out = [], token;
  do {
    var res = Drive.Files.list({
      q: "'" + folder + "' in parents and mimeType = '" + SPREADSHEET_MIME + "' and trashed = false",
      corpora: 'drive', driveId: cfg_secret('SHARED_DRIVE_ID'), includeItemsFromAllDrives: true, supportsAllDrives: true,
      pageSize: 200, pageToken: token, fields: 'nextPageToken,files(id,name)'
    });
    out = out.concat(res.files || []);
    token = res.nextPageToken;
  } while (token);
  return out;
}
