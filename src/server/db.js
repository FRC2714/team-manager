// Table access by header name, ID generation and audit logging.
// Reads and writes are bulk (getValues/setValues). Headers are mapped once per execution.
// Callers that read-modify-write must hold db_withLock.

var DB_ = { tables: {}, dirty: {}, reads: 0 };

function db_sheet_(tab) {
  var t = SCHEMA_TABLES[tab];
  if (!t) throw new Error('Unknown table: ' + tab);
  var ss = t.restricted ? cfg_restrictedSheet() : cfg_masterSheet();
  var sh = ss.getSheetByName(tab);
  if (!sh) throw new Error('Tab missing: ' + tab + '. Run setupSheets.');
  return sh;
}

// Raw values of a tab: {values, sheet}. sheet is null when they came from the cache (cache.js), which is
// used only outside the lock.
function db_values_(tab) {
  var stamp = '';
  if (tcache_on_() && tcache_allowed_(tab)) {
    try {
      stamp = tcache_version_(tab);
      var hit = tcache_read_(tab, stamp);
      if (hit) return { values: cacheDecode(hit), sheet: null };
    } catch (e) { console.warn('cache read ' + tab + ': ' + e.message); }
  }
  var sh = db_sheet_(tab);
  var values = sh.getDataRange().getValues();
  DB_.reads++;
  if (stamp) {
    try { tcache_write_(tab, stamp, cacheEncode(values)); } catch (e2) { console.warn('cache write ' + tab + ': ' + e2.message); }
  }
  return { values: values, sheet: sh };
}

// Loads the tab once per execution: {sheet, headers, index, rows (objects with _row)}.
function db_load_(tab) {
  if (DB_.tables[tab]) return DB_.tables[tab];
  var got = db_values_(tab), values = got.values;
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var index = {};
  headers.forEach(function (h, i) { if (h) index[h] = i; });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    if (values[r].every(function (v) { return v === ''; })) continue;
    var o = { _row: r + 1 };
    headers.forEach(function (h, i) { if (h) o[h] = values[r][i]; });
    rows.push(o);
  }
  DB_.tables[tab] = { sheet: got.sheet, headers: headers, index: index, rows: rows };
  return DB_.tables[tab];
}

// The tab as it is in the sheet right now if what we hold is a cached copy. Every write goes through this.
function db_loadForWrite_(tab) {
  if (!db_load_(tab).sheet) {
    delete DB_.tables[tab];
    var was = TCACHE_.off;
    TCACHE_.off = true;
    try { db_load_(tab); } finally { TCACHE_.off = was; }
  }
  return DB_.tables[tab];
}

// Retires cached copies of a written tab: now, or when the lock is released.
function db_touched_(tab) {
  DB_.dirty[tab] = true;
  if (!DB_.lockDepth) db_retire_();
}
function db_retire_() {
  var tabs = Object.keys(DB_.dirty);
  DB_.dirty = {};
  if (!tabs.length) return;
  SpreadsheetApp.flush();
  try { tcache_bump_(tabs); } catch (e) { console.error('cache bump: ' + e.message); }
}

function db_idField_(tab) { return SCHEMA_TABLES[tab].cols[0]; }

function db_all(tab) { return db_load_(tab).rows.slice(); }

function db_where(tab, fn) { return db_load_(tab).rows.filter(fn); }

function db_get(tab, id) {
  var f = db_idField_(tab);
  var key = String(id);
  for (var i = 0, rows = db_load_(tab).rows; i < rows.length; i++) if (String(rows[i][f]) === key) return rows[i];
  return null;
}

function db_now_() { return new Date(); }

// Runs fn while holding the script lock. Re-reads tables afterwards so later reads are fresh.
// Reentrant: nested calls in the same execution reuse the held lock.
function db_withLock(fn) {
  if (DB_.lockDepth) {
    DB_.lockDepth++;
    try { return fn(); } finally { DB_.lockDepth--; }
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  DB_.lockDepth = 1;
  try {
    DB_.tables = {};
    return fn();
  } finally {
    DB_.lockDepth = 0;
    SpreadsheetApp.flush();
    db_retire_();
    lock.releaseLock();
  }
}

// Next ID for a table with a prefix. The counter lives in Script Properties so deleted rows are never reused.
// Must be called under db_withLock.
function db_nextId(tab) { return db_nextIds_(tab, 1)[0]; }

// Reserves count IDs with one Script Properties write (a write per row is slow for big inserts).
function db_nextIds_(tab, count) {
  var prefix = SCHEMA_TABLES[tab].idPrefix;
  if (!prefix) throw new Error(tab + ' has no generated IDs');
  var props = PropertiesService.getScriptProperties();
  var key = 'seq_' + prefix;
  var n = parseInt(props.getProperty(key) || '0', 10);
  var f = db_idField_(tab);
  var inSheet = maxIdNumber(prefix, db_load_(tab).rows.map(function (r) { return r[f]; }));
  n = Math.max(n, inSheet);
  props.setProperty(key, String(n + count));
  var out = [];
  for (var i = 1; i <= count; i++) out.push(formatId(prefix, n + i));
  return out;
}

function db_rowArray_(t, obj) {
  return t.headers.map(function (h) {
    if (!h) return '';
    var v = obj[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
    return db_cell_(v);
  });
}

// Sheets turns some text into numbers or dates on write: long Discord ids lose digits, '2027-01-18'
// becomes a date, '=x' becomes a formula. A leading apostrophe keeps such strings as text; reads return
// the text without it.
function db_cell_(v) {
  if (typeof v !== 'string' || v === '') return v;
  if (/^[=+@-]/.test(v) || /^[\d\s.,:\/]+$/.test(v) || /^\d{4}-\d{2}-\d{2}/.test(v)) return "'" + v;
  return v;
}

// Inserts rows. Assigns IDs where the table has a prefix and the row has none. Returns the inserted objects.
// actor: email of the user or 'system:<job>'. Must be called under db_withLock.
function db_insertMany(tab, objs, actor) {
  if (!objs.length) return [];
  var t = db_loadForWrite_(tab);
  var schema = SCHEMA_TABLES[tab];
  var idf = db_idField_(tab);
  var now = db_now_();
  var need = schema.idPrefix ? objs.filter(function (o) { return !o[idf]; }).length : 0;
  var ids = need ? db_nextIds_(tab, need) : [];
  var out = objs.map(function (o) {
    var row = Object.assign({}, o);
    if (schema.idPrefix && !row[idf]) row[idf] = ids.shift();
    if (!schema.log) { row.created_at = now; row.updated_at = now; row.updated_by = actor; }
    return row;
  });
  var start = t.sheet.getLastRow() + 1;
  t.sheet.getRange(start, 1, out.length, t.headers.length).setValues(out.map(function (o) { return db_rowArray_(t, o); }));
  out.forEach(function (o, i) { o._row = start + i; t.rows.push(o); });
  db_touched_(tab);
  if (!schema.log) db_audit_(actor, tab, out.map(function (o) { return [o[idf], '(row)', '', 'created']; }));
  return out;
}

function db_insert(tab, obj, actor) { return db_insertMany(tab, [obj], actor)[0]; }

// Applies a patch to one row. Writes only if something changed. Audits each changed field.
// Must be called under db_withLock.
function db_update(tab, id, patch, actor) {
  var row = db_get(tab, id);
  if (!row) throw new Error(tab + ' row not found: ' + id);
  return db_updateRow_(tab, row, patch, actor);
}

// Update the single row whose fields equal every value in match (for composite keys like person + season).
function db_updateWhere(tab, match, patch, actor) {
  var keys = Object.keys(match);
  var hits = db_where(tab, function (r) { return keys.every(function (k) { return String(r[k]) === String(match[k]); }); });
  if (hits.length !== 1) throw new Error(tab + ': expected one row for ' + keys.join('+') + ', found ' + hits.length);
  return db_updateRow_(tab, hits[0], patch, actor);
}

function db_updateRow_(tab, row, patch, actor) {
  var id = row[db_idField_(tab)];
  var t = db_load_(tab);
  if (!t.sheet) {
    // The row came from a cached copy, so its position in the sheet may have moved.
    t = db_loadForWrite_(tab);
    row = db_get(tab, id);
    if (!row) throw new Error(tab + ' row not found: ' + id);
  }
  var changes = [];
  Object.keys(patch).forEach(function (k) {
    if (k.charAt(0) === '_' || !(k in t.index)) return;
    var nv = patch[k];
    if (nv !== null && typeof nv === 'object' && !(nv instanceof Date)) nv = JSON.stringify(nv);
    if (nv === undefined || nv === null) nv = '';
    if (db_same_(row[k], nv)) return;
    changes.push([id, k, row[k], nv]);
    row[k] = nv;
  });
  if (!changes.length) return row;
  if (!SCHEMA_TABLES[tab].log) { row.updated_at = db_now_(); row.updated_by = actor; }
  t.sheet.getRange(row._row, 1, 1, t.headers.length).setValues([db_rowArray_(t, row)]);
  db_touched_(tab);
  db_audit_(actor, tab, changes);
  return row;
}

// Deletes rows for good (archiving, retention, removed signups). The Audit tab keeps the ids. Returns how many.
// Must be called under db_withLock.
function db_deleteWhere(tab, fn, actor) {
  var t = db_loadForWrite_(tab), idf = db_idField_(tab);
  var hits = t.rows.filter(fn);
  if (!hits.length) return 0;
  // Sheets refuses to delete every row below the header.
  if (t.sheet.getMaxRows() - hits.length < 2) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), hits.length);
  var rows = hits.map(function (r) { return r._row; }).sort(function (a, b) { return b - a; });
  for (var i = 0; i < rows.length;) {
    var n = 1;
    while (i + n < rows.length && rows[i + n] === rows[i] - n) n++;
    t.sheet.deleteRows(rows[i + n - 1], n);
    i += n;
  }
  delete DB_.tables[tab];
  db_touched_(tab);
  if (!SCHEMA_TABLES[tab].log) db_audit_(actor, tab, hits.map(function (r) { return [r[idf], '(row)', '', 'deleted']; }));
  return hits.length;
}

function db_same_(a, b) {
  if (a instanceof Date || b instanceof Date) {
    var ta = a instanceof Date ? a.getTime() : new Date(a).getTime();
    var tb = b instanceof Date ? b.getTime() : new Date(b).getTime();
    return ta === tb;
  }
  return String(a) === String(b);
}

// Audit rows: [rowId, field, old, new]. Restricted tabs never record values.
function db_audit_(actor, tab, entries) {
  if (tab === 'Audit' || !entries.length) return;
  var restricted = !!SCHEMA_TABLES[tab].restricted;
  var now = db_now_();
  var rows = entries.map(function (e) {
    var oldV = restricted && e[1] !== '(row)' ? '[restricted]' : db_auditValue_(e[2]);
    var newV = restricted && e[1] !== '(row)' ? '[restricted]' : db_auditValue_(e[3]);
    return [now, actor, tab, db_cell_(String(e[0])), e[1], db_cell_(oldV), db_cell_(newV)];
  });
  var sh = cfg_masterSheet().getSheetByName('Audit');
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 7).setValues(rows);
}

function db_auditValue_(v) {
  if (v instanceof Date) return v.toISOString();
  var s = String(v === undefined || v === null ? '' : v);
  return s.length > 500 ? s.slice(0, 500) + '...' : s;
}
