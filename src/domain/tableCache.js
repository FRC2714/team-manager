// Packing sheet tabs for CacheService (server/cache.js). A cached copy is split into chunks, and every chunk
// carries the stamp (version) the tab had when it was read. A copy whose stamp is not the current one is ignored.

// Sheet values (strings, numbers, booleans, dates) <-> text. Dates come back as dates.
function cacheEncode(values) {
  return JSON.stringify(values.map(function (row) {
    return row.map(function (v) { return Object.prototype.toString.call(v) === '[object Date]' ? { d: v.getTime() } : v; });
  }));
}

function cacheDecode(text) {
  return JSON.parse(text).map(function (row) {
    return row.map(function (v) { return v !== null && typeof v === 'object' ? new Date(v.d) : v; });
  });
}

// Returns the chunks to store, or null when the text needs more than maxChunks.
function cacheSplit(stamp, text, size, maxChunks) {
  var n = Math.max(1, Math.ceil(text.length / size));
  if (n > maxChunks) return null;
  var out = [];
  for (var i = 0; i < n; i++) out.push(stamp + '|' + n + '|' + text.slice(i * size, (i + 1) * size));
  return out;
}

// {count, text} for a chunk written under this stamp, or null for a missing or outdated one.
function cacheChunk(stamp, chunk) {
  if (!stamp || !chunk || chunk.indexOf(stamp + '|') !== 0) return null;
  var rest = chunk.slice(stamp.length + 1), cut = rest.indexOf('|');
  return { count: Number(rest.slice(0, cut)), text: rest.slice(cut + 1) };
}

if (typeof module !== 'undefined') module.exports = { cacheEncode, cacheDecode, cacheSplit, cacheChunk };
