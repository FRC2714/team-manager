// Backup rules (CLAUDE.md section 13): dated copies of both sheets every Saturday, kept 12 weeks.
// A backup is known by its exact name, '<sheet name> YYYY-MM-DD'. Anything else in the folder is left alone.

var BACKUP_KEEP_DAYS = 84;

function backupName(base, ymd) { return base + ' ' + ymd; }

// 'YYYY-MM-DD' when name is a backup of base, else ''.
function backupDate(base, name) {
  name = String(name);
  if (name.indexOf(base + ' ') !== 0) return '';
  var d = name.slice(base.length + 1);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

// Which sheets still need a copy for the latest scheduled backup day. files: [{id, name}] in the folder.
function backupsDue(bases, files, dueYmd) {
  return bases.filter(function (base) {
    return !files.some(function (f) { return backupDate(base, f.name) >= dueYmd; });
  });
}

// Backups older than 12 weeks. The newest copy of each sheet always stays, and so does any file in
// liveIds (a backup that was put into use as the real sheet).
function backupsToRemove(bases, files, todayYmd, liveIds) {
  var out = [];
  bases.forEach(function (base) {
    var mine = files.filter(function (f) { return backupDate(base, f.name); })
      .sort(function (a, b) { return backupDate(base, a.name) < backupDate(base, b.name) ? 1 : -1; });
    mine.slice(1).forEach(function (f) {
      if (liveIds.indexOf(f.id) < 0 && ymdDiffDays(backupDate(base, f.name), todayYmd) > BACKUP_KEEP_DAYS) out.push(f);
    });
  });
  return out;
}

if (typeof module !== 'undefined') module.exports = { BACKUP_KEEP_DAYS, backupName, backupDate, backupsDue, backupsToRemove };
