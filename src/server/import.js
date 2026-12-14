// Roster import (managers): paste the team application responses (CSV, or cells copied from a sheet)
// into the Import roster page. Preview shows counts and row-numbered warnings only; Import writes
// People, Households, Accounts, Provisioning and Emergency (Restricted Sheet) rows. Sends no email.
// Safe to re-run: students already on file (matched by email) are skipped.

var IMPORT_ORDER_ = ['Households', 'People', 'Accounts', 'Provisioning', 'Emergency'];

function api_rosterImport(sessionId, text, commit) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    if (access.mentorViewOnly) throw new Error('FORBIDDEN');
    var records = rosterRecords(parseCsv(text));
    if (!records.length) throw new Error('USER: Nothing to import. Paste the header row and the student rows.');
    var run = function () {
      var plan = planRosterImport(records, { people: db_all('People'), households: db_all('Households') }, {
        season: mem_season_(),
        groups: { students: String(cfg_get('group_students', '')), parents: String(cfg_get('group_parents', '')) }
      });
      if (commit) imp_apply_(plan.ops, access.email);
      return { counts: plan.counts, warnings: plan.warnings, imported: !!commit };
    };
    return commit ? db_withLock(run) : run();
  });
}

// Inserts in bulk, one batch per table in dependency order, resolving refs ('$H0', '$S3') as IDs are assigned.
function imp_apply_(ops, actor) {
  var refs = {};
  IMPORT_ORDER_.forEach(function (tab) {
    var batch = ops.filter(function (o) { return o.tab === tab && o.op === 'insert'; });
    if (batch.length) {
      var rows = db_insertMany(tab, batch.map(function (o) { return regResolveRefs(o.row, refs); }), actor);
      batch.forEach(function (o, i) { if (o.ref) refs[o.ref] = rows[i][SCHEMA_TABLES[tab].cols[0]]; });
    }
    if (tab === 'People') {
      ops.filter(function (o) { return o.op === 'update'; }).forEach(function (o) {
        db_updateWhere(o.tab, regResolveRefs(o.match, refs), regResolveRefs(o.patch, refs), actor);
      });
    }
  });
}
