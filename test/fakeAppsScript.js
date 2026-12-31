// A small stand-in for Apps Script so tests can run the real src/server files: sheets, properties, cache, Drive,
// mail and Discord all live in memory. Only what the server code uses is here.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');

class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.max = 1000; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  appendRow(row) { this.rows.push(row.map((v) => (v === undefined ? '' : v))); return this; }
  getLastColumn() { return this.rows.reduce((n, r) => Math.max(n, r.length), 0); }
  getMaxRows() { return this.max; }
  insertRowsAfter(at, n) { this.max += n; }
  deleteRows(at, n) {
    if (at < 2 || this.max - n < 2) throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
    this.rows.splice(at - 1, n); this.max -= n;
  }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.rows.length), Math.max(1, this.getLastColumn())); }
  getRange(r, c, h = 1, w = 1) {
    const sheet = this;
    const range = {
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => { const v = (sheet.rows[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })),
      setValues: (vals) => {
        if (vals.length !== h || vals.some((x) => x.length !== w)) throw new Error('The number of rows or columns in the data does not match the range.');
        vals.forEach((row, i) => {
          while (sheet.rows.length < r + i) sheet.rows.push([]);
          row.forEach((v, j) => { sheet.rows[r - 1 + i][c - 1 + j] = typeof v === 'string' && v.charAt(0) === "'" ? v.slice(1) : v === undefined ? '' : v; });
        });
        return range;
      },
      setNumberFormat: () => range, setFontWeight: () => range
    };
    return range;
  }
  setFrozenRows() {}
}
class Book {
  constructor() { this.sheets = {}; }
  getSheetByName(n) { return this.sheets[n] || null; }
  getSpreadsheetTimeZone() { return 'America/Chicago'; }
  insertSheet(n) { return (this.sheets[n] = new Sheet(n)); }
}

// Returns {g: the global scope with every server and domain function, books, mail, discord, drive, props}.
// now: the time the code believes it is.
module.exports = function fakeAppsScript(now) {
  const books = { master: new Book(), restricted: new Book() }, mail = [], drive = { trashed: [], shares: [], removed: [], files: 0 }, discord = { posts: [], edits: [], get: {} }, suspended = [];
  const props = { MASTER_SHEET_ID: 'master', RESTRICTED_SHEET_ID: 'restricted', SHARED_DRIVE_ID: 'drive', FOLDER_TRIP_PACKETS: 'packets', FOLDER_BACKUPS: 'backups', DISCORD_BOT_TOKEN: 'fake' };
  const cache = {};
  const propStore = { getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; }, getProperties: () => ({ ...props }) };
  const cacheStore = { get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, putAll: (o) => Object.assign(cache, o), getAll: (ks) => Object.fromEntries(ks.filter((k) => k in cache).map((k) => [k, cache[k]])), remove: (k) => { delete cache[k]; } };
  const blob = (data, type, name) => ({ data, type, name, getAs(t) { return blob(data, t, name); }, setName(n) { this.name = n; return this; }, getBytes: () => [], getDataAsString: () => data });
  let uuid = 0;
  const box = {
    console: { log() {}, info() {}, warn() {}, error(m) { box.errors.push(String(m)); } }, errors: [],
    SpreadsheetApp: { openById: (id) => books[id] || (books[id] = new Book()), flush() {} },
    PropertiesService: { getScriptProperties: () => propStore }, CacheService: { getScriptCache: () => cacheStore },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: { sendEmail: (m) => mail.push(m) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ text, setMimeType(t) { this.mime = t; return this; } }) },
    Utilities: { formatDate: (d, tz, f) => f === 'YYYY-ww' ? 'week' : new Date(d).toISOString(), getUuid: () => 'u' + (++uuid), newBlob: blob, sleep() {}, base64Encode: (b) => String(b), gzip: (b) => b, base64Decode: (s) => s, ungzip: (b) => b },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://app.example/exec' }), getProjectTriggers: () => [] },
    DriveApp: { getFolderById: () => ({ createFile: (b) => { const id = 'file' + (++drive.files); drive.last = b; return { getId: () => id, getUrl: () => 'https://drive.example/' + id }; } }) },
    Drive: {
      Files: { create: (f) => ({ id: 'made' + (++drive.files), name: f.name }), copy: () => ({ id: 'copy' }), list: () => ({ files: [] }), update: (f, id) => { if (f.trashed) drive.trashed.push(id); return {}; } },
      Permissions: { create: (p, id) => { drive.shares.push({ email: p.emailAddress, role: p.role, id }); return {}; }, list: () => ({ permissions: [{ id: 'perm1', type: 'user', permissionDetails: [{ inherited: false }] }, { id: 'perm2', type: 'user', permissionDetails: [{ inherited: true }] }] }), remove: (id, p) => drive.removed.push(p) }
    },
    AdminDirectory: { Users: { update: (u, email) => { if (u.suspended) suspended.push(email); } } },
    UrlFetchApp: { fetch: (url, o) => {
      const p = url.replace(/^.*?(?=\/(?:guilds|channels)\/)/, ''), method = String(o.method).toUpperCase();
      let body = null;
      if (method === 'POST') { body = { id: 'msg' + (discord.posts.length + 1) }; discord.posts.push(JSON.parse(o.payload)); } else if (method === 'PATCH') { body = {}; discord.edits.push(JSON.parse(o.payload)); } else {
        const k = Object.keys(discord.get).sort((a, b) => b.length - a.length).find((x) => p.startsWith(x));
        if (!k) return { getResponseCode: () => 500, getHeaders: () => ({}), getContentText: () => '{"message":"down"}' };
        body = discord.get[k];
        if (body && body.httpStatus) return { getResponseCode: () => body.httpStatus, getHeaders: () => ({}), getContentText: () => '{"message":"no"}' };
      }
      return { getResponseCode: () => 200, getHeaders: () => ({}), getContentText: () => JSON.stringify(body), getBlob: () => blob(body, 'image/jpeg', 'x') };
    } }
  };
  const g = vm.createContext(box);
  vm.runInContext('var __Date = Date; Date = class extends __Date { constructor(...a) { if (a.length) super(...a); else super(Date.__now); } static now() { return Date.__now; } }; Date.__now = ' + new Date(now).getTime() + ';', g);
  for (const dir of ['domain', 'server']) for (const f of fs.readdirSync(path.join(SRC, dir)).filter((x) => x.endsWith('.js')).sort()) vm.runInContext(fs.readFileSync(path.join(SRC, dir, f), 'utf8'), g, { filename: f });
  for (const tab of Object.keys(g.SCHEMA_TABLES)) {
    const sh = books[g.SCHEMA_TABLES[tab].restricted ? 'restricted' : 'master'].insertSheet(tab);
    sh.rows.push(Array.from(g.schemaHeaders(tab)));
  }
  const env = { g, books, mail, drive, discord, props, suspended, errors: box.errors };
  // Each call in Apps Script is a new execution: nothing in memory survives.
  env.fresh = () => vm.runInContext('DB_.tables = {}; DB_.dirty = {}; DB_.lockDepth = 0; CFG_.values = null; CFG_.sheets = {}; TCACHE_.off = false; TCACHE_.got = null;', g);
  env.time = (t) => { g.Date.__now = new Date(t).getTime(); };
  env.seed = (tab, rows) => { env.fresh(); g.db_withLock(() => g.db_insertMany(tab, vm.runInContext('(' + JSON.stringify(rows) + ')', g), 'test')); };
  env.rows = (tab) => { env.fresh(); return JSON.parse(JSON.stringify(g.db_all(tab))); };
  env.signIn = (email) => { cache['sess_' + email] = email; return email; };
  // Calls an endpoint as someone. Arguments and results cross as JSON, like google.script.run.
  env.call = (email, name, ...args) => {
    env.fresh();
    g.__args = JSON.stringify(args);
    const res = JSON.parse(JSON.stringify(vm.runInContext(name + '.apply(null, [' + JSON.stringify(email) + '].concat(JSON.parse(__args)))', g)));
    return res;
  };
  env.ok = (email, name, ...args) => { const r = env.call(email, name, ...args); if (!r.ok) throw new Error(name + ': ' + r.error + ' | ' + box.errors.slice(-1)); return r.data; };
  env.job = (name) => { env.fresh(); g[name](); env.fresh(); };
  return env;
};
