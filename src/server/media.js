// Discord media archive: copies photos, videos and sound files from every channel the bot can see into the
// "Discord media" folder of the Shared Drive, and lists each one on the DiscordMedia tab.
// Managers start it from the Discord photos page. Rules: src/domain/mediaRules.js. Runbook: docs/discord-media.md.
//
// Each channel is read oldest message first from where it stopped, so the first full copy and the nightly
// top-up are the same code. Never logs message text or file links.

var MEDIA_BUDGET_MS_ = 4 * 60 * 1000;   // per run, every 30 minutes: leaves daily trigger time for the other jobs
var MEDIA_STATE_KEY_ = 'MEDIA_STATE';
// on; phase: scan (list channels next), read (copying), idle (caught up); day of the last scan; error; fails; skip; savedAtSkip; saved
function media_state_(patch) {
  var props = PropertiesService.getScriptProperties(), s = {};
  try { s = JSON.parse(props.getProperty(MEDIA_STATE_KEY_) || '{}'); } catch (e) { s = {}; }
  if (patch) { s = Object.assign(s, patch); props.setProperty(MEDIA_STATE_KEY_, JSON.stringify(s)); }
  return s;
}

// Trigger, every 30 minutes. Does nothing (and writes no Jobs row) unless it is on and has something to do.
function discordMedia() {
  var s = media_state_();
  if (!s.on || (s.phase === 'idle' && s.day === ymdOf(new Date(), TEAM_TZ))) return;
  job_run('discordMedia', media_run_, { lock: false });
}

function media_run_(ctx) {
  var stopAt = Date.now() + MEDIA_BUDGET_MS_;
  var run = { ctx: ctx, seen: null, folders: {}, people: null, left: function () { return stopAt - Date.now(); } };
  try {
    if (media_state_().phase !== 'read') {
      media_scan_();
      media_state_({ phase: 'read', day: ymdOf(new Date(), TEAM_TZ) });
    }
    var rows = db_where('MediaChannels', function (r) { return r.status === 'waiting'; }), finished = true;
    for (var i = 0; i < rows.length && finished; i++) finished = media_channel_(run, rows[i]);
    media_state_(finished ? { phase: 'idle', fails: 0, error: '', skip: '' } : { fails: 0, error: '' });
    ctx.setCursor(finished ? '' : 'more');
  } catch (e) {
    var next = media_state_(mediaAfterError(media_state_(), String(e.message || e).slice(0, 300), e.mediaId || ''));
    console.warn('discordMedia: ' + (e.message || e));
    // Only a pause fails the job, so the admins get one email and not one every 30 minutes.
    if (!next.on) throw new Error('The Discord photo archive paused itself. ' + next.error);
  }
}

// Lists the channels and threads the bot can see and marks the ones with new messages as waiting.
function media_scan_() {
  var guild = '/guilds/' + cfg_get('discord_guild_id');
  var channels = discord_request('GET', guild + '/channels');
  var threads = discord_request('GET', guild + '/threads/active').threads || [];
  channels.filter(function (c) { return MEDIA_PARENT_TYPES_.indexOf(c.type) >= 0; }).forEach(function (c) {
    var before = '', page;
    try {
      do {
        page = discord_request('GET', '/channels/' + c.id + '/threads/archived/public?limit=100' + (before ? '&before=' + encodeURIComponent(before) : ''));
        threads = threads.concat(page.threads || []);
        if (page.threads && page.threads.length) before = page.threads[page.threads.length - 1].thread_metadata.archive_timestamp;
      } while (page.has_more && page.threads.length);
    } catch (e) { if (e.status !== 403 && e.status !== 404) throw e; } // a channel the bot cannot open
  });
  // Channels it could not open before: look again, in case someone has since added the bot.
  var opened = db_where('MediaChannels', function (r) { return r.status === 'no_access'; }).filter(function (r) {
    try { discord_request('GET', '/channels/' + r.channel_id + '/messages?limit=1'); return true; } catch (e) { if (e.status !== 403 && e.status !== 404) throw e; return false; }
  }).map(function (r) { return r.channel_id; });
  db_withLock(function () {
    var plan = mediaChannelPlan(channels, threads, db_all('MediaChannels'));
    db_insertMany('MediaChannels', plan.add, 'system:discordMedia');
    plan.change.forEach(function (c) { db_update('MediaChannels', c.id, c.patch, 'system:discordMedia'); });
    opened.forEach(function (id) { db_update('MediaChannels', id, { status: 'waiting' }, 'system:discordMedia'); });
  });
}

// Copies one channel from where it stopped. Returns false when time ran out or someone paused it.
function media_channel_(run, row) {
  var at = String(row.last_message_id || '0'), saved = 0, notSaved = 0, status = 'waiting';
  try {
    while (true) {
      if (run.left() < 20000 || !media_state_().on) return false;
      var page;
      try { page = discord_request('GET', '/channels/' + row.channel_id + '/messages?limit=100&after=' + at); }
      catch (e) {
        if (e.status !== 403 && e.status !== 404) throw e;
        status = 'no_access';
        return true;
      }
      page.sort(function (a, b) { return mediaIdCompare(a.id, b.id); });
      for (var i = 0; i < page.length; i++) {
        var files = mediaAttachments(page[i]);
        for (var j = 0; j < files.length; j++) {
          if (media_seen_(run)[files[j].id]) continue;
          if (run.left() < 20000) return false;
          if (media_file_(run, row, page[i], files[j]) === 'saved') saved++; else notSaved++;
          run.ctx.done();
        }
        at = page[i].id;
      }
      if (page.length < 100) { status = 'done'; return true; }
    }
  } finally {
    db_withLock(function () {
      db_update('MediaChannels', row.channel_id, { last_message_id: at === '0' ? '' : at, saved: (Number(row.saved) || 0) + saved, not_saved: (Number(row.not_saved) || 0) + notSaved, status: status }, 'system:discordMedia');
    });
    if (saved) media_state_({ saved: (Number(media_state_().saved) || 0) + saved });
  }
}

// Files already on the index, so a run that was cut off never saves one twice.
function media_seen_(run) {
  if (!run.seen) {
    run.seen = {};
    var sh = db_sheet_('DiscordMedia'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { run.seen[String(r[0])] = true; });
  }
  return run.seen;
}

// Saves one file and writes its index row. Returns saved, too_large, missing or failed.
function media_file_(run, row, msg, a) {
  var when = new Date(msg.timestamp), who = media_author_(run, msg.author || {}), status = 'saved', link = '', name = mediaFileName(when, who.name, a, TEAM_TZ);
  if (Number(a.size) > MEDIA_MAX_BYTES) status = 'too_large';
  else if (media_state_().skip === a.id) { status = 'failed'; media_state_({ skip: '' }); }
  else {
    var blob = media_download_(a);
    if (!blob) status = 'missing';
    else link = DriveApp.getFolderById(media_folderFor_(run, when, row.channel)).createFile(blob.setName(name)).getUrl();
  }
  var guild = cfg_get('discord_guild_id');
  var values = {
    attachment_id: a.id, posted_at: when, channel: row.channel, thread: row.thread, author: who.name, person_id: who.person_id,
    file_name: name, type: a.content_type || '', size_mb: Math.round(Number(a.size || 0) / 104857.6) / 10, status: status, file_link: link,
    message_link: 'https://discord.com/channels/' + guild + '/' + row.channel_id + '/' + msg.id, message_text: String(msg.content || '').slice(0, 500), archived_at: new Date()
  };
  // Written straight away, one row per file: this job is the only writer of this tab.
  var sh = db_sheet_('DiscordMedia'), at = sh.getLastRow() + 1;
  if (at > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  sh.getRange(at, 1, 1, headers.length).setValues([db_rowArray_({ headers: headers }, values)]);
  media_seen_(run)[a.id] = true;
  return status;
}

// The file from Discord, or null if it is gone. The links are signed by Discord, so no bot token is sent.
function media_download_(a) {
  var why = 'not a Discord file link';
  for (var i = 0; mediaUrlOk(a.url) && i < 3; i++) {
    if (i) Utilities.sleep(2000 * i);
    try {
      var res = UrlFetchApp.fetch(a.url, { method: 'get', muteHttpExceptions: true });
      var code = res.getResponseCode();
      if (code === 200) return res.getBlob();
      if (code === 404 || code === 410) return null;
      why = 'answer ' + code;
    } catch (e) { why = 'no answer'; } // the message can hold the signed link, so it is not kept
  }
  var err = new Error('A file would not download from Discord (' + why + ').');
  err.mediaId = a.id;
  throw err;
}

function media_author_(run, author) {
  if (!run.people) {
    run.people = {};
    db_all('People').forEach(function (p) { if (p.discord_user_id) run.people[p.discord_user_id] = p; });
  }
  var p = run.people[author.id];
  return p ? { name: ((p.preferred_name || p.first || '') + ' ' + (p.last || '')).trim(), person_id: p.person_id } : { name: author.global_name || author.username || 'Unknown', person_id: '' };
}

// Discord media / 2027 season / channel. Made when first needed.
function media_folderFor_(run, when, channel) {
  var season = seasonOf(ymdOf(when, TEAM_TZ)) + ' season', name = mediaSafeName(channel) || 'channel', key = season + '/' + name;
  if (!run.folders[season]) run.folders[season] = media_folder_(cfg_secret('FOLDER_DISCORD_MEDIA'), season);
  if (!run.folders[key]) run.folders[key] = media_folder_(run.folders[season], name);
  return run.folders[key];
}
function media_folder_(parent, name) {
  var res = Drive.Files.list({
    q: "name = '" + name.replace(/'/g, "\\'") + "' and mimeType = '" + FOLDER_MIME + "' and '" + parent + "' in parents and trashed = false",
    corpora: 'drive', driveId: cfg_secret('SHARED_DRIVE_ID'), includeItemsFromAllDrives: true, supportsAllDrives: true, fields: 'files(id,name)'
  });
  return ((res.files || [])[0] || Drive.Files.create({ name: name, mimeType: FOLDER_MIME, parents: [parent] }, null, { supportsAllDrives: true })).id;
}

// ---------- The managers' page ----------
function api_media(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var s = media_state_();
    if (!s.phase) return { started: false };
    var folder = cfg_secretOptional('FOLDER_DISCORD_MEDIA');
    return {
      started: true, on: !!s.on, phase: s.phase, day: s.day || '', error: s.error || '',
      channels: mediaChannelList(db_all('MediaChannels')),
      folderUrl: folder ? 'https://drive.google.com/drive/folders/' + folder : '',
      problems: act_tail_('DiscordMedia', 5000).filter(function (r) { return r.status !== 'saved'; }).reverse().slice(0, 100)
        .map(function (r) { return { at: new Date(r.posted_at).getTime() || 0, channel: r.channel, name: r.file_name, size: r.size_mb, status: r.status, link: r.message_link }; })
    };
  });
}

// Starts it, resumes it after a pause, or looks for new files now. Makes the folder, tabs and trigger if they are missing.
function api_mediaStart(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    if (!cfg_get('discord_guild_id', '')) throw new Error('USER: Set discord_guild_id on Settings first.');
    var props = PropertiesService.getScriptProperties();
    setup_folder_(setup_sharedDriveId_(props), 'Discord media', props);
    setup_tabs_(cfg_masterSheet(), ['MediaChannels', 'DiscordMedia']);
    setupTriggers();
    var s = media_state_();
    media_state_({ on: true, phase: s.phase === 'read' ? 'read' : 'scan', error: '', fails: 0 });
    db_audit_(access.email, 'MediaChannels', [['archive', 'running', '', 'started']]);
    return {};
  });
}

function api_mediaPause(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    media_state_({ on: false });
    db_audit_(access.email, 'MediaChannels', [['archive', 'running', '', 'paused']]);
    return {};
  });
}
