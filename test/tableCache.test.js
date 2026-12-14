const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const D = require('./loadDomain')();

test('cached values come back the same, dates included', () => {
  const v = [['id', 'when', 'ok', 'n'], ['P-1', new Date('2027-01-09T15:00:00Z'), true, 2.5], ['', '', false, 0]];
  assert.deepEqual(D.cacheDecode(D.cacheEncode(v)), v);
});

test('chunks join only under the stamp they were written with', () => {
  const c = D.cacheSplit('v1', 'abc|defgh', 4, 5);
  assert.equal(c.length, 3);
  assert.equal(c.map((x) => D.cacheChunk('v1', x).text).join(''), 'abc|defgh');
  assert.equal(D.cacheChunk('v1', c[0]).count, 3);
  assert.equal(D.cacheChunk('v2', c[0]), null);
  assert.equal(D.cacheChunk('v1', undefined), null);
  assert.equal(D.cacheSplit('v1', 'abcdefgh', 1, 5), null);
});

// The real db.js, cache.js and config.js against fake sheets and a fake CacheService shared between "executions".
function world() {
  const sheets = { M: {}, R: {} }, cache = {}, props = { MASTER_SHEET_ID: 'M', RESTRICTED_SHEET_ID: 'R', sheet_watch: 'on' };
  const w = { sheets, cache, props, reads: [] };
  const sheet = (tabs, name) => ({
    getDataRange: () => ({ getValues: () => { w.reads.push(name); return tabs[name].map((r) => r.slice()); } }),
    getLastRow: () => tabs[name].length,
    getRange: (r, c) => ({ setValues: (v) => v.forEach((row, i) => { tabs[name][r - 1 + i] = row.map((x) => (typeof x === 'string' && x[0] === "'" ? x.slice(1) : x)); }) })
  });
  // One run = one Apps Script execution with fresh globals.
  w.run = (code) => {
    let uid = 0;
    const ctx = vm.createContext({ Date, JSON, console,
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
      CacheService: { getScriptCache: () => ({ getAll: (ks) => Object.fromEntries(ks.filter((k) => k in cache).map((k) => [k, cache[k]])), put: (k, v) => { cache[k] = v; },
        putAll: (o) => { Object.values(o).forEach((v) => assert.ok(Buffer.byteLength(v) <= 100000)); Object.assign(cache, o); } }) },
      LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
      Utilities: { getUuid: () => 'u' + (++w.n || (w.n = 1)) + (uid++), newBlob: (b) => ({ raw: b, getBytes: () => b }), gzip: (b) => ({ getBytes: () => zlib.gzipSync(b.raw) }),
        ungzip: (b) => ({ getDataAsString: () => zlib.gunzipSync(b.raw).toString() }), base64Encode: (b) => b.toString('base64'), base64Decode: (s) => Buffer.from(s, 'base64') },
      SpreadsheetApp: { flush() {}, openById: (id) => ({ getSpreadsheetTimeZone: () => 'America/Chicago', getSheetByName: (n) => (sheets[id][n] ? sheet(sheets[id], n) : null) }) } });
    for (const f of ['domain/schema', 'domain/ids', 'domain/tableCache', 'server/config', 'server/db', 'server/cache']) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8'), ctx);
    }
    w.reads = [];
    return JSON.parse(JSON.stringify(vm.runInContext(code, ctx) ?? null));
  };
  for (const [tab, t] of Object.entries(D.SCHEMA_TABLES)) sheets[t.restricted ? 'R' : 'M'][tab] = [D.schemaHeaders(tab)];
  const add = (tab, o) => { const s = sheets[D.SCHEMA_TABLES[tab].restricted ? 'R' : 'M'][tab]; s.push(s[0].map((h) => o[h] ?? '')); };
  add('People', { person_id: 'P-0001', first: 'Ana' }); add('People', { person_id: 'P-0002', first: 'Ben' });
  add('Emergency', { person_id: 'P-0001', allergies: 'SECRET-ALLERGY' });
  return w;
}
const FIRSTS = "db_all('People').map(function (p) { return p.first; })";

test('second page load reads no sheet; a save shows up on the next load', () => {
  const w = world();
  assert.deepEqual(w.run(FIRSTS), ['Ana', 'Ben']);
  assert.deepEqual(w.reads, ['People']);
  assert.deepEqual(w.run(FIRSTS), ['Ana', 'Ben']);
  assert.deepEqual(w.reads, []);
  w.run("db_withLock(function () { db_update('People', 'P-0002', { first: 'Bo' }, 'a@x'); })");
  assert.deepEqual(w.reads, ['People']);
  assert.deepEqual(w.run(FIRSTS), ['Ana', 'Bo']);
  w.run("db_withLock(function () { db_insert('People', { first: 'Cy' }, 'a@x'); })");
  assert.deepEqual(w.run(FIRSTS), ['Ana', 'Bo', 'Cy']);
});

test('a hand edit is picked up after the sheet trigger fires', () => {
  const w = world();
  w.run(FIRSTS);
  w.sheets.M.People[1][2] = 'Anna';
  w.run('sheetChanged()');
  assert.deepEqual(w.run(FIRSTS), ['Anna', 'Ben']);
});

test('a write made from a cached copy finds the row again if rows moved in the sheet', () => {
  const w = world();
  w.run(FIRSTS);
  w.sheets.M.People.splice(1, 0, w.sheets.M.People[0].map((h) => (h === 'person_id' ? 'P-0009' : h === 'first' ? 'Zed' : '')));
  w.run("var p = db_get('People', 'P-0002'); db_updateRow_('People', p, { first: 'Bo' }, 'a@x')");
  assert.deepEqual(w.sheets.M.People.slice(1).map((r) => r[2]), ['Zed', 'Ana', 'Bo']);
});

test('a read that started before a save never leaves an old copy behind', () => {
  const w = world();
  w.run("var v = tcache_version_('People'); tcache_bump_(['People']); tcache_write_('People', v, cacheEncode([['person_id', 'first'], ['P-1', 'OLD']]))");
  assert.deepEqual(w.run(FIRSTS), ['Ana', 'Ben']);
});

test('jobs and locked code read the sheet; restricted tabs and logs are never cached', () => {
  const w = world();
  w.run(FIRSTS);
  w.run('db_withLock(function () { return ' + FIRSTS + '; })');
  assert.deepEqual(w.reads, ['People']);
  w.run('TCACHE_.off = true; ' + FIRSTS);
  assert.deepEqual(w.reads, ['People']);
  w.run("db_all('Emergency'); db_all('Audit'); db_all('Jobs')");
  w.run("db_all('Emergency')");
  assert.deepEqual(w.reads, ['Emergency']);
  assert.ok(!JSON.stringify(w.cache).includes('SECRET'));
  assert.ok(!Object.keys(w.cache).some((k) => /^t_(Emergency|Insurance|Consent|AccessLog|Audit|Jobs)/.test(k)));
});

test('a season of attendance is zipped, split and read back', () => {
  const w = world(), s = w.sheets.M.Attendance;
  for (let i = 1; i <= 9000; i++) s.push(s[0].map((h) => (h === 'attendance_id' ? 'AT-' + i : h === 'rsvp_at' ? new Date(1.8e12 + i * 7919e3) : h === 'note' ? 'é' + Math.sin(i) : 'x' + (i % 97))));
  w.run("db_all('Attendance').length");
  assert.ok('t_Attendance_1' in w.cache);
  const last = w.run("db_all('Attendance')[8999]");
  assert.deepEqual(w.reads, []);
  assert.equal(last.note, 'é' + Math.sin(9000));
});
