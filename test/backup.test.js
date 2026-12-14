const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const D = require('./loadDomain')();

const M = 'Team Manager Master', R = 'Team Manager Restricted';
const f = (id, name) => ({ id, name });

test('only exact backup names count as backups', () => {
  assert.equal(D.backupDate(M, M + ' 2026-12-19'), '2026-12-19');
  for (const n of [M, M + ' 2026-12-19 keep', 'Copy of ' + M + ' 2026-12-19', R + ' 2026-12-19']) assert.equal(D.backupDate(M, n), '');
});

test('a sheet is due until it has a copy from the latest Saturday or later', () => {
  const files = [f(1, M + ' 2026-12-19'), f(2, R + ' 2026-12-12')];
  assert.deepEqual(D.backupsDue([M, R], files, '2026-12-19'), [R]);
  assert.deepEqual(D.backupsDue([M, R], [], '2026-12-19'), [M, R]);
});

test('copies go after 12 weeks, but never the newest, a live sheet or other files', () => {
  const files = [f('new', M + ' 2026-12-19'), f('edge', M + ' 2026-09-26'), f('old', M + ' 2026-09-19'), f('live', M + ' 2026-09-12'),
    f('kept', M + ' 2026-01-03 before rollover'), f('onlyR', R + ' 2026-01-03')];
  assert.deepEqual(D.backupsToRemove([M, R], files, '2026-12-19', ['live']).map((x) => x.id), ['old']);
});

// The real backup.js against a fake Drive, at a fixed moment.
function run(nowIso, files, opts = {}) {
  const copies = [], trashed = [];
  let error = '', n = 0;
  const props = { MASTER_SHEET_ID: 'm', RESTRICTED_SHEET_ID: 'r', SHARED_DRIVE_ID: 'd', FOLDER_BACKUPS: 'fold' };
  class Now extends Date { constructor(...a) { super(...(a.length ? a : [nowIso])); } }
  const ctx = vm.createContext({ Date: Now, Intl, SPREADSHEET_MIME: 'sheet', cfg_secret: (k) => props[k],
    job_run: (name, fn) => { try { fn({ done() {} }); } catch (e) { error = e.message; } },
    Drive: { Files: {
      list: ({ pageToken }) => { const i = Number(pageToken || 0); return { files: files.slice(i, i + 2), nextPageToken: i + 2 < files.length ? String(i + 2) : undefined }; },
      copy: (file, id) => { if (opts.fail === id) throw new Error('quota'); copies.push({ ...file, from: id }); files.push(f('c' + (++n), file.name)); },
      update: (patch, id) => { assert.equal(patch.trashed, true); trashed.push(id); files.splice(files.findIndex((x) => x.id === id), 1); }
    } } });
  for (const p of ['domain/time', 'domain/summaryRules', 'domain/backupRules', 'server/backup']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', p + '.js'), 'utf8'), ctx);
  vm.runInContext(opts.fn || 'backup()', ctx);
  return { copies, trashed, error };
}

test('Saturday run copies both sheets, protects the restricted copy and trashes the old ones', () => {
  const files = [f('a', M + ' 2026-12-12'), f('b', R + ' 2026-12-12'), f('old', R + ' 2026-09-05')];
  const r = run('2026-12-19T09:10:00Z', files);
  assert.equal(r.error, '');
  assert.deepEqual(JSON.parse(JSON.stringify(r.copies)), [
    { name: M + ' 2026-12-19', parents: ['fold'], from: 'm' },
    { name: R + ' 2026-12-19', parents: ['fold'], copyRequiresWriterPermission: true, from: 'r' }]);
  assert.deepEqual(r.trashed, ['old']);
  assert.equal(run('2026-12-20T09:10:00Z', files).copies.length, 0); // Sunday: nothing to do
  assert.equal(run('2026-12-20T09:10:00Z', files, { fn: 'backupNow()' }).copies.length, 2);
});

test('a failed copy still backs up the other sheet, removes nothing, and is retried the next day', () => {
  const files = [f('old', M + ' 2026-09-05'), f('a', M + ' 2026-12-12')];
  const r = run('2026-12-19T09:10:00Z', files, { fail: 'm' });
  assert.match(r.error, /Team Manager Master: quota/);
  assert.deepEqual(r.copies.map((c) => c.from), ['r']);
  assert.deepEqual(r.trashed, []);
  const next = run('2026-12-20T09:10:00Z', files);
  assert.deepEqual(next.copies.map((c) => c.from), ['m']);
  assert.deepEqual(next.trashed, ['old']);
});

test('late Friday evening in Chicago is not Saturday yet', () => {
  const files = [f('a', M + ' 2026-12-12'), f('b', R + ' 2026-12-12')];
  assert.equal(run('2026-12-19T04:00:00Z', files).copies.length, 0);
});
