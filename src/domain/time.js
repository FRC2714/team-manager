// Timezone-aware wall-clock helpers. Pure (Intl only), so they work in node and Apps Script V8.
// "Wall" values are {y, m, d, h, mi} in a named zone (m is 1-12).

var TEAM_TZ = 'America/Chicago';

var tzFormatters_ = {};
function tzFormatter_(tz) {
  if (!tzFormatters_[tz]) {
    tzFormatters_[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
    });
  }
  return tzFormatters_[tz];
}

// Date -> wall parts in tz. dow: 0 = Sunday.
function tzParts(date, tz) {
  var out = {};
  tzFormatter_(tz || TEAM_TZ).formatToParts(date).forEach(function (p) { out[p.type] = p.value; });
  var dows = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y: +out.year, m: +out.month, d: +out.day, h: +out.hour, mi: +out.minute, s: +out.second, dow: dows[out.weekday] };
}

// Wall time in tz -> Date. In the fall-back hour the earlier instant wins.
function tzDate(y, m, d, h, mi, tz) {
  var target = Date.UTC(y, m - 1, d, h || 0, mi || 0);
  var guess = target;
  for (var i = 0; i < 3; i++) {
    var p = tzParts(new Date(guess), tz);
    var diff = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - target;
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess);
}

// 'YYYY-MM-DD' helpers (date-only values, as Google Calendar all-day events use).
function ymdParse(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new Error('Bad date: ' + s);
  return { y: +m[1], m: +m[2], d: +m[3] };
}
function ymdFormat(p) {
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  return p.y + '-' + pad(p.m) + '-' + pad(p.d);
}
function ymdAddDays(s, n) {
  var p = ymdParse(s);
  var dt = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return ymdFormat({ y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() });
}
function ymdDiffDays(a, b) { // b - a in days
  var pa = ymdParse(a), pb = ymdParse(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}
function ymdOf(date, tz) { return ymdFormat(tzParts(date, tz)); }

// Wall time on a given date string -> Date. hhmm like '16:00'.
function atTime(ymd, hhmm, tz) {
  var p = ymdParse(ymd);
  var t = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!t) throw new Error('Bad time: ' + hhmm);
  return tzDate(p.y, p.m, p.d, +t[1], +t[2], tz || TEAM_TZ);
}

// A cell that holds a date, typed as text or turned into a date by Sheets -> 'YYYY-MM-DD', or ''.
function toYmd(v) {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v).trim())) return String(v).trim();
  var d = Object.prototype.toString.call(v) === '[object Date]' ? v : new Date(v);
  return isNaN(d.getTime()) ? '' : ymdOf(d, TEAM_TZ);
}

if (typeof module !== 'undefined') module.exports = { TEAM_TZ, tzParts, tzDate, ymdParse, ymdFormat, ymdAddDays, ymdDiffDays, ymdOf, atTime, toYmd };
