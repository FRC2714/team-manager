// ID format: prefix + zero-padded counter, e.g. P-0042. IDs are never reused.

function formatId(prefix, n) {
  if (!prefix || !(n >= 1) || Math.floor(n) !== n) throw new Error('Bad id parts: ' + prefix + ', ' + n);
  var s = String(n);
  while (s.length < 4) s = '0' + s;
  return prefix + '-' + s;
}

// Returns the counter for an id with this prefix, or null if it does not match.
function parseIdNumber(prefix, id) {
  var m = /^([A-Z]+)-(\d+)$/.exec(String(id || '').trim());
  if (!m || m[1] !== prefix) return null;
  return parseInt(m[2], 10);
}

// Highest counter already used in a list of ids (0 if none).
function maxIdNumber(prefix, ids) {
  var max = 0;
  (ids || []).forEach(function (id) {
    var n = parseIdNumber(prefix, id);
    if (n !== null && n > max) max = n;
  });
  return max;
}

if (typeof module !== 'undefined') module.exports = { formatId, parseIdNumber, maxIdNumber };
