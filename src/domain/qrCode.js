// QR code for a short link (the Shop check-in poster). Pure: text in, SVG out. Byte mode, error
// correction level M, versions 1 to 7 (up to 122 bytes), which is plenty for a URL. Follows ISO/IEC 18004.

// Per version at level M: [error correction codewords per block, number of blocks, data codewords per block].
var QR_M_ = { 1: [10, 1, 16], 2: [16, 1, 28], 3: [26, 1, 44], 4: [18, 2, 32], 5: [24, 2, 43], 6: [16, 4, 27], 7: [18, 4, 31] };
var QR_ALIGN_ = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38] };

function qrGfMul_(x, y) {
  var z = 0;
  for (var i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

// Reed-Solomon error correction codewords for one block.
function qrEcc_(data, degree) {
  var div = [], i, j;
  for (i = 0; i < degree - 1; i++) div.push(0);
  div.push(1);
  var root = 1;
  for (i = 0; i < degree; i++) {
    for (j = 0; j < div.length; j++) {
      div[j] = qrGfMul_(div[j], root);
      if (j + 1 < div.length) div[j] ^= div[j + 1];
    }
    root = qrGfMul_(root, 2);
  }
  var res = div.map(function () { return 0; });
  data.forEach(function (b) {
    var f = b ^ res.shift();
    res.push(0);
    for (var k = 0; k < res.length; k++) res[k] ^= qrGfMul_(div[k], f);
  });
  return res;
}

function qrUtf8_(text) {
  var s = unescape(encodeURIComponent(String(text))), out = [];
  for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  return out;
}

// The finished codeword sequence (data and error correction, interleaved) for a version.
function qrCodewords_(bytes, ver) {
  var t = QR_M_[ver], ecLen = t[0], blocks = t[1], perBlock = t[2], cap = blocks * perBlock;
  var bits = [];
  var put = function (v, n) { for (var i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, 8);
  bytes.forEach(function (b) { put(b, 8); });
  put(0, Math.min(4, cap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  var data = [];
  for (var i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (var pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);
  var dataBlocks = [], eccBlocks = [];
  for (var b = 0; b < blocks; b++) {
    var d = data.slice(b * perBlock, (b + 1) * perBlock);
    dataBlocks.push(d); eccBlocks.push(qrEcc_(d, ecLen));
  }
  var out = [];
  for (i = 0; i < perBlock; i++) dataBlocks.forEach(function (d) { out.push(d[i]); });
  for (i = 0; i < ecLen; i++) eccBlocks.forEach(function (e) { out.push(e[i]); });
  return out;
}

function qrMaskOn_(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return (x * y) % 2 + (x * y) % 3 === 0;
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
    default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
  }
}

// Builds the module grid for one mask. Returns rows of booleans (true = dark), grid[y][x].
function qrGrid_(ver, codewords, mask) {
  var size = ver * 4 + 17, grid = [], fn = [], x, y, i;
  for (y = 0; y < size; y++) { grid.push([]); fn.push([]); for (x = 0; x < size; x++) { grid[y].push(false); fn[y].push(false); } }
  var set = function (x, y, dark) { grid[y][x] = dark; fn[y][x] = true; };
  for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
    for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
      var xx = c[0] + dx, yy = c[1] + dy, dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, dist !== 2 && dist !== 4);
    }
  });
  var al = QR_ALIGN_[ver], n = al.length;
  for (i = 0; i < n; i++) for (var j = 0; j < n; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
    for (var dy2 = -2; dy2 <= 2; dy2++) for (var dx2 = -2; dx2 <= 2; dx2++) set(al[i] + dx2, al[j] + dy2, Math.max(Math.abs(dx2), Math.abs(dy2)) !== 1);
  }
  // Format bits: level M (00) and the mask, BCH protected, then XOR 0x5412.
  var data = mask, rem = data;
  for (i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  var fmt = ((data << 10) | rem) ^ 0x5412;
  var bit = function (k) { return ((fmt >>> k) & 1) === 1; };
  for (i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
  // Version 7 and up carry the version number twice, BCH protected.
  if (ver >= 7) {
    var vr = ver;
    for (i = 0; i < 12; i++) vr = (vr << 1) ^ ((vr >>> 11) * 0x1f25);
    var vbits = (ver << 12) | vr;
    for (i = 0; i < 18; i++) {
      var on = ((vbits >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, on); set(b, a, on);
    }
  }
  // Data, in the two-column zigzag from the bottom right, skipping the timing column.
  var k = 0, total = codewords.length * 8;
  for (var right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (var v = 0; v < size; v++) for (var c = 0; c < 2; c++) {
      x = right - c;
      y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (fn[y][x]) continue;
      var dark = k < total ? ((codewords[k >>> 3] >>> (7 - (k & 7))) & 1) === 1 : false;
      k++;
      grid[y][x] = dark !== qrMaskOn_(mask, x, y);
    }
  }
  return grid;
}

// Penalty score used to pick the mask that scans best (the four rules of the standard).
function qrPenalty_(g) {
  var size = g.length, score = 0, x, y;
  var runs = function (get) {
    for (var a = 0; a < size; a++) {
      var run = 1;
      for (var b = 1; b <= size; b++) {
        if (b < size && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) score += run - 2; run = 1; }
      }
    }
  };
  runs(function (a, b) { return g[a][b]; });
  runs(function (a, b) { return g[b][a]; });
  for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
    var c = g[y][x];
    if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) score += 3;
  }
  var pat = [true, false, true, true, true, false, true];
  var finderLike = function (get, a, b) {
    for (var i = 0; i < 7; i++) if (get(a, b + i) !== pat[i]) return false;
    var light = function (from) { for (var j = from; j < from + 4; j++) if (j >= 0 && j < size && get(a, j)) return false; return true; };
    return light(b - 4) || light(b + 7);
  };
  for (var a = 0; a < size; a++) for (var b = 0; b + 7 <= size; b++) {
    if (finderLike(function (p, q) { return g[p][q]; }, a, b)) score += 40;
    if (finderLike(function (p, q) { return g[q][p]; }, a, b)) score += 40;
  }
  var darkCount = 0;
  g.forEach(function (row) { row.forEach(function (d) { if (d) darkCount++; }); });
  score += Math.floor(Math.abs(darkCount * 20 - size * size * 10) / (size * size)) * 10;
  return score;
}

// The module grid for some text: rows of booleans, true = dark. Throws if the text is too long.
function qrMatrix(text) {
  var bytes = qrUtf8_(text), ver = 0;
  for (var v = 1; v <= 7; v++) if (QR_M_[v][1] * QR_M_[v][2] * 8 >= 12 + bytes.length * 8) { ver = v; break; }
  if (!ver) throw new Error('That link is too long for the QR code.');
  var cw = qrCodewords_(bytes, ver), best = null, bestScore = Infinity;
  for (var m = 0; m < 8; m++) {
    var g = qrGrid_(ver, cw, m), s = qrPenalty_(g);
    if (s < bestScore) { best = g; bestScore = s; }
  }
  return best;
}

// SVG of the QR code with the standard 4-module quiet zone. `px` is the rendered width in pixels.
function qrSvg(text, px) {
  var g = qrMatrix(text), size = g.length, full = size + 8, d = '';
  g.forEach(function (row, y) { row.forEach(function (dark, x) { if (dark) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; }); });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + ' ' + full + '" width="' + (px || 320) + '" height="' + (px || 320) +
    '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="' + full + '" height="' + full + '" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
}

if (typeof module !== 'undefined') module.exports = { qrMatrix, qrSvg };
