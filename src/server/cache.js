// Short-lived copies of sheet tabs in CacheService, so opening a page does not re-read every tab it needs.
// The sheet stays the database:
// - Saves (db_withLock) and scheduled jobs always read the sheet itself, never a copy.
// - Every write through db.js gives the tab a new version, which retires its copy at once.
// - Hand edits in the sheets do the same through the sheetChanged trigger (installed by setupTriggers).
//   Until that trigger is installed copies live for 60 seconds only.
// - Restricted tabs and the big logs are never copied. Only readiness yes/no results are kept for those.

var CACHE_SKIP_ = { Audit: true, Jobs: true, SignIns: true, DiscordMedia: true };
var CACHE_CHUNK_ = 90000;      // CacheService allows 100 KB per value
var CACHE_MAX_CHUNKS_ = 12;
var CACHE_ZIP_OVER_ = 30000;   // characters; smaller text is stored as is (safe under 100 KB even with accents)
var CACHE_FRESH_MS_ = 10000;   // how long one execution trusts the versions it fetched
var TCACHE_ = { off: false, got: null, at: 0, ttl: 0 };

function tcache_on_() { return !TCACHE_.off && !DB_.lockDepth; }
function tcache_tabs_() { return schemaTabs(false).filter(function (t) { return !CACHE_SKIP_[t]; }); }
function tcache_allowed_(tab) { return !SCHEMA_TABLES[tab].restricted && !CACHE_SKIP_[tab]; }

// One call fetches every version and the first chunk of every copy.
function tcache_got_() {
  if (TCACHE_.got && Date.now() - TCACHE_.at < CACHE_FRESH_MS_) return TCACHE_.got;
  var keys = ['t_cfg', 't_ready'];
  schemaTabs(false).concat(schemaTabs(true)).forEach(function (t) { keys.push('v_' + t); });
  tcache_tabs_().forEach(function (t) { keys.push('t_' + t); });
  TCACHE_.at = Date.now();
  TCACHE_.got = CacheService.getScriptCache().getAll(keys) || {};
  return TCACHE_.got;
}
function tcache_forget_() { TCACHE_.got = null; }

// Current version of a tab. Made before the sheet is read, so a write during the read retires the copy.
function tcache_version_(tab) {
  var got = tcache_got_(), k = 'v_' + tab;
  if (!got[k]) {
    got[k] = Utilities.getUuid();
    CacheService.getScriptCache().put(k, got[k], 21600);
  }
  return got[k];
}

function tcache_bump_(tabs) {
  if (!tabs.length) return;
  var vals = {};
  tabs.forEach(function (t) { vals['v_' + t] = Utilities.getUuid(); });
  tcache_forget_();
  CacheService.getScriptCache().putAll(vals, 21600);
}
function tcache_bumpAll_() { tcache_bump_(Object.keys(SCHEMA_TABLES)); }

function tcache_ttl_() {
  if (!TCACHE_.ttl) TCACHE_.ttl = cfg_props_().getProperty('sheet_watch') === 'on' ? 21600 : 60;
  return TCACHE_.ttl;
}

function tcache_read_(name, stamp) {
  var got = tcache_got_(), head = cacheChunk(stamp, got['t_' + name]);
  if (!head) return null;
  var text = head.text;
  if (head.count > 1) {
    var keys = [];
    for (var i = 1; i < head.count; i++) keys.push('t_' + name + '_' + i);
    var more = CacheService.getScriptCache().getAll(keys) || {};
    for (var j = 0; j < keys.length; j++) {
      var c = cacheChunk(stamp, more[keys[j]]);
      if (!c) return null;
      text += c.text;
    }
  }
  if (text.charAt(0) === 'r') return text.slice(1);
  return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(text.slice(1)), 'application/x-gzip')).getDataAsString();
}

function tcache_write_(name, stamp, text) {
  var packed = text.length <= CACHE_ZIP_OVER_ ? 'r' + text : 'z' + Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(text)).getBytes());
  var chunks = cacheSplit(stamp, packed, CACHE_CHUNK_, CACHE_MAX_CHUNKS_);
  if (!chunks) return;
  var vals = {};
  chunks.forEach(function (c, i) { vals['t_' + name + (i ? '_' + i : '')] = c; });
  CacheService.getScriptCache().putAll(vals, tcache_ttl_());
}

// Returns a value worked out from some tabs, kept until one of those tabs changes.
// extra: anything else it depends on (season, today's date). A cache problem never fails the page.
function tcache_derived_(name, tabs, extra, compute) {
  if (!tcache_on_()) return compute();
  var stamp = '';
  try {
    stamp = tabs.map(tcache_version_).join(',') + ',' + extra;
    var hit = tcache_read_(name, stamp);
    if (hit) return JSON.parse(hit);
  } catch (e) { console.warn('cache read ' + name + ': ' + e.message); }
  var out = compute();
  try { if (stamp) tcache_write_(name, stamp, JSON.stringify(out)); } catch (e2) { console.warn('cache write ' + name + ': ' + e2.message); }
  return out;
}

// Trigger: someone changed a sheet by hand. (Writes by this script do not fire it.)
function sheetChanged() { tcache_bumpAll_(); }

// Called by setupTriggers: watch both sheets for hand edits, then allow long-lived copies.
function tcache_installWatch_() {
  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sheetChanged') have[t.getTriggerSourceId()] = true; });
  ['MASTER_SHEET_ID', 'RESTRICTED_SHEET_ID'].forEach(function (k) {
    var id = cfg_secret(k);
    if (!have[id]) ScriptApp.newTrigger('sheetChanged').forSpreadsheet(id).onChange().create();
  });
  cfg_props_().setProperty('sheet_watch', 'on');
  tcache_bumpAll_();
}
