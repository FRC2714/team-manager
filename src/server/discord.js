// Thin Discord REST client (CLAUDE.md section 12). The bot token is read from Script Properties at call time
// and never logged. 429: sleep retry_after and retry once. Respect X-RateLimit-Remaining.

// Discord blocks guild and channel requests from Google's servers (403 40333), so requests go through our
// relay (relay/worker.mjs, a Cloudflare Worker) when _config discord_relay_url is set. The relay holds no secrets.
function discord_base_() {
  var relay = String(cfg_get('discord_relay_url', '') || '').trim().replace(/\/+$/, '');
  return (relay || 'https://discord.com') + '/api/v10';
}

function discord_request(method, path, body) {
  var token = cfg_secret('DISCORD_BOT_TOKEN').replace(/^Bot\s+/i, '');
  var opts = {
    method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bot ' + token, 'User-Agent': 'DiscordBot (https://team2714.com, 1.0)' }
  };
  if (body !== undefined) opts.payload = JSON.stringify(body);
  for (var attempt = 0; attempt < 4; attempt++) {
    var res = UrlFetchApp.fetch(discord_base_() + path, opts);
    var code = res.getResponseCode();
    var headers = res.getHeaders();
    var text = res.getContentText();
    // 40333 "internal network error" and 5xx are transient edge errors: back off and retry.
    if ((code >= 500 || (code === 403 && /40333/.test(text))) && attempt < 3) {
      Utilities.sleep(1500 * (attempt + 1));
      continue;
    }
    if (code === 429 && attempt < 3) {
      var wait = 1;
      try { wait = JSON.parse(text).retry_after || 1; } catch (e) { /* keep default */ }
      Utilities.sleep(Math.min(Math.ceil(wait * 1000) + 100, 30000));
      continue;
    }
    if (String(headers['x-ratelimit-remaining'] || headers['X-RateLimit-Remaining']) === '0') {
      var after = Number(headers['x-ratelimit-reset-after'] || headers['X-RateLimit-Reset-After'] || 1);
      Utilities.sleep(Math.min(Math.ceil(after * 1000), 10000));
    }
    if (code >= 200 && code < 300) return text ? JSON.parse(text) : null;
    var msg = text;
    try { var j = JSON.parse(text); msg = (j.code ? j.code + ' ' : '') + (j.message || text); } catch (e2) { /* raw */ }
    var err = new Error('Discord ' + method + ' ' + path.replace(/\?.*/, '') + ' failed: ' + code + ' ' + String(msg).slice(0, 200));
    err.status = code;
    throw err;
  }
  throw new Error('Discord rate limit: gave up on ' + method + ' ' + path.replace(/\?.*/, ''));
}

function discord_emojiPath_(e) { return encodeURIComponent(e.id ? e.name + ':' + e.id : e.name); }

function discord_post(channelId, message) { return discord_request('POST', '/channels/' + channelId + '/messages', message); }
function discord_edit(channelId, messageId, message) { return discord_request('PATCH', '/channels/' + channelId + '/messages/' + messageId, message); }
function discord_delete(channelId, messageId) { return discord_request('DELETE', '/channels/' + channelId + '/messages/' + messageId); }
function discord_getMessage(channelId, messageId) { return discord_request('GET', '/channels/' + channelId + '/messages/' + messageId); }
function discord_react(channelId, messageId, emoji) {
  return discord_request('PUT', '/channels/' + channelId + '/messages/' + messageId + '/reactions/' + encodeURIComponent(emoji) + '/@me');
}

// Every reaction on a message: {discordUserId: [emoji, ...]}. Skips the bot's own reactions.
function discord_reactionsByUser(channelId, messageId) {
  var msg = discord_getMessage(channelId, messageId);
  var me = discord_botUserId_();
  var out = {};
  (msg.reactions || []).forEach(function (r) {
    var label = r.emoji.id ? ':' + r.emoji.name + ':' : r.emoji.name;
    var after = '';
    while (true) {
      var users = discord_request('GET', '/channels/' + channelId + '/messages/' + messageId + '/reactions/' + discord_emojiPath_(r.emoji) + '?limit=100' + (after ? '&after=' + after : ''));
      users.forEach(function (u) {
        if (u.id === me || u.bot) return;
        (out[u.id] = out[u.id] || []).push(label);
      });
      if (users.length < 100) break;
      after = users[users.length - 1].id;
    }
  });
  return out;
}

function discord_botUserId_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DISCORD_BOT_USER_ID');
  if (!id) { id = discord_request('GET', '/users/@me').id; props.setProperty('DISCORD_BOT_USER_ID', id); }
  return id;
}

// Thread replies under a message (the thread id equals the message id). Creates the thread if needed.
function discord_threadReply(channelId, messageId, name, content) {
  try {
    discord_request('POST', '/channels/' + channelId + '/messages/' + messageId + '/threads', { name: String(name).slice(0, 100), auto_archive_duration: 10080 });
  } catch (e) {
    if (e.status !== 400) throw e; // 400 160004: a thread already exists for this message
  }
  return discord_request('POST', '/channels/' + messageId + '/messages', { content: content, allowed_mentions: { parse: [] } });
}

// Non-bot replies in a message's thread, oldest first: [{author_id, content}]. Empty if there is no thread.
function discord_threadMessages(messageId) {
  try {
    return discord_request('GET', '/channels/' + messageId + '/messages?limit=100').filter(function (m) { return !m.author.bot; })
      .reverse().map(function (m) { return { author_id: m.author.id, content: m.content }; });
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

function discord_dm(userId, content) {
  var ch = discord_request('POST', '/users/@me/channels', { recipient_id: String(userId) });
  return discord_post(ch.id, { content: content, allowed_mentions: { parse: [] } });
}

// Setup step 10: post "Team Manager is connected" to #attendance-report, then delete it. Run from the editor.
function discordSmokeTest() {
  // Shape only, never the value: a bot token is about 70 characters in 3 dot-separated parts.
  var t = cfg_secret('DISCORD_BOT_TOKEN').replace(/^Bot\s+/i, '');
  console.log('Token shape: ' + t.length + ' characters, ' + t.split('.').length + ' parts');
  var ch = cfg_get('discord_channel_attendance_report');
  if (!ch) throw new Error('discord_channel_attendance_report is not set in _config');
  console.log('Sending through ' + (cfg_get('discord_relay_url', '') ? 'the relay' : 'Discord directly (no discord_relay_url)'));
  var me = discord_request('GET', '/users/@me');
  console.log('Signed in as bot ' + me.username + ' (id ' + me.id + ')');
  var roles = discord_request('GET', '/guilds/' + cfg_get('discord_guild_id') + '/roles');
  console.log('Roles: ' + roles.map(function (r) { return r.name + '=' + r.id; }).join(', '));
  var chan = discord_request('GET', '/channels/' + ch);
  console.log('Can read channel #' + chan.name);
  var m = discord_post(ch, { content: 'Team Manager is connected', allowed_mentions: { parse: [] } });
  Utilities.sleep(3000);
  discord_delete(ch, m.id);
  console.log('Discord OK: posted and deleted message ' + m.id);
}
