// Rules for the Discord media archive (src/server/media.js, docs/discord-media.md). Pure functions only.

var MEDIA_MAX_BYTES = 45 * 1024 * 1024; // Apps Script cannot download more than 50 MB at once
var MEDIA_READ_TYPES_ = [0, 2, 5, 13];  // text, voice chat, announcements, stage: channels that hold messages
var MEDIA_PARENT_TYPES_ = [0, 5, 15, 16]; // text, announcements, forum, media: channels that hold threads
var MEDIA_EXT_ = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?|avif|mp4|mov|m4v|webm|avi|mkv|3gp|mp3|m4a|wav|ogg|oga|flac|aac)$/i;

// Discord ids are too long for a Number. Negative, 0 or positive, like a sort function.
function mediaIdCompare(a, b) {
  a = String(a || '0'); b = String(b || '0');
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

// The photos, videos and sound files in a message, including ones in a forwarded message. Bot posts are left out.
function mediaAttachments(msg) {
  if (!msg || (msg.author && msg.author.bot)) return [];
  var list = (msg.attachments || []).slice();
  (msg.message_snapshots || []).forEach(function (s) { list = list.concat((s.message && s.message.attachments) || []); });
  return list.filter(function (a) { return /^(image|video|audio)\//i.test(a.content_type || '') || MEDIA_EXT_.test(a.filename || ''); });
}

// Only Discord's own file servers are ever downloaded from.
function mediaUrlOk(url) { return /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//.test(String(url || '')); }

// Text that is safe as a Drive file or folder name.
function mediaSafeName(s) {
  return String(s || '').replace(/[\\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

// "2026-12-19 1802 Kai Lee 4821 robot.jpg": date and Chicago time, who posted it, 4 digits that keep names apart.
function mediaFileName(at, who, attachment, tz) {
  var p = tzParts(at, tz), two = function (n) { return (n < 10 ? '0' : '') + n; };
  var name = String(attachment.filename || 'file'), dot = name.lastIndexOf('.');
  var ext = dot > 0 ? name.slice(dot).slice(0, 10) : '';
  return ymdOf(at, tz) + ' ' + two(p.h) + two(p.mi) + ' ' + (mediaSafeName(who) || 'Unknown') + ' ' +
    String(attachment.id).slice(-4) + ' ' + mediaSafeName(dot > 0 ? name.slice(0, dot) : name) + mediaSafeName(ext);
}

// Which channel rows to add or change. channels and threads: from Discord. rows: MediaChannels.
// Returns {add: [rows], change: [{id, patch}]}. A finished channel is read again only when it has a newer message.
function mediaChannelPlan(channels, threads, rows) {
  var byId = {}, have = {}, out = { add: [], change: [] }, seen = {};
  channels.forEach(function (c) { byId[c.id] = c; });
  rows.forEach(function (r) { have[r.channel_id] = r; });
  channels.filter(function (c) { return MEDIA_READ_TYPES_.indexOf(c.type) >= 0; }).concat(threads).forEach(function (c) {
    if (!c.last_message_id || seen[c.id]) return;
    seen[c.id] = true;
    var parent = byId[c.parent_id], thread = threads.indexOf(c) >= 0;
    var names = { channel: thread ? (parent ? parent.name : 'threads') : c.name, thread: thread ? c.name : '' };
    var r = have[c.id];
    if (!r) {
      out.add.push(Object.assign({ channel_id: c.id, last_message_id: '', latest_message_id: c.last_message_id, saved: 0, not_saved: 0, status: 'waiting' }, names));
      return;
    }
    var patch = {};
    if (r.channel !== names.channel) patch.channel = names.channel;
    if (String(r.thread) !== names.thread) patch.thread = names.thread;
    if (String(r.latest_message_id) !== String(c.last_message_id)) {
      patch.latest_message_id = c.last_message_id;
      if (r.status === 'done') patch.status = 'waiting';
    }
    if (Object.keys(patch).length) out.change.push({ id: c.id, patch: patch });
  });
  return out;
}

// What to do when a run stops with an error. s: archive state; fileId: the attachment that would not download, or ''.
// Returns a state patch. Two more tries first. Then one bad file is passed over, but a second one with nothing
// saved in between (or none ever saved) means downloads are blocked, so the archive pauses.
function mediaAfterError(s, message, fileId) {
  var fails = (Number(s.fails) || 0) + 1, saved = Number(s.saved) || 0;
  if (fails < 3) return { fails: fails, error: message };
  if (fileId && saved > 0 && s.savedAtSkip !== saved) return { fails: 0, error: '', skip: fileId, savedAtSkip: saved };
  return { fails: 0, error: message, on: false };
}

// Channels for the page: threads are added into their channel.
function mediaChannelList(rows) {
  var by = {};
  rows.forEach(function (r) {
    var c = by[r.channel] || (by[r.channel] = { name: r.channel, threads: 0, saved: 0, notSaved: 0, waiting: 0, noAccess: 0 });
    if (r.thread) c.threads++;
    c.saved += Number(r.saved) || 0;
    c.notSaved += Number(r.not_saved) || 0;
    if (r.status === 'waiting') c.waiting++;
    if (r.status === 'no_access') c.noAccess++;
  });
  return Object.keys(by).sort().map(function (k) { return by[k]; });
}

if (typeof module !== 'undefined') module.exports = { MEDIA_MAX_BYTES, mediaIdCompare, mediaAttachments, mediaUrlOk, mediaSafeName, mediaFileName, mediaChannelPlan, mediaAfterError, mediaChannelList };
