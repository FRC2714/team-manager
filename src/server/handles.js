// Account handles (CLAUDE.md section 9): "Connect Discord" (OAuth, identify scope), GitHub username,
// Onshape email. Discord's redirect URI is the web app /exec URL; doGet hands ?code&state here.

function hdl_discordReady_() { return !!cfg_get('discord_app_id') && !!cfg_secretOptional('DISCORD_CLIENT_SECRET'); }

// Starts a Discord link for a person the caller may edit. Returns the Discord authorize URL.
function api_discordConnectUrl(sessionId, personId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var p = db_get('People', personId);
    if (!canEditPerson(access, p) || (access.mentorViewOnly && !isManager(access))) throw new Error('FORBIDDEN');
    if (!hdl_discordReady_()) throw new Error('USER: Discord linking is not set up yet. A manager needs to add the Discord client secret.');
    var state = Utilities.getUuid().replace(/-/g, '');
    CacheService.getScriptCache().put('dstate_' + state, JSON.stringify({ person_id: p.person_id, by: access.email }), 900);
    return 'https://discord.com/oauth2/authorize?' + [
      ['client_id', cfg_get('discord_app_id')], ['response_type', 'code'], ['redirect_uri', WEBAPP_URL],
      ['scope', 'identify guilds.join'], ['state', state], ['prompt', 'none']
    ].map(function (kv) { return kv[0] + '=' + encodeURIComponent(kv[1]); }).join('&');
  });
}

// Called by doGet when Discord redirects back. Returns an HtmlOutput page.
function hdl_discordCallback_(params) {
  var page = function (title, text) {
    return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<div style="font:16px system-ui;max-width:520px;margin:40px auto;padding:0 16px"><h1>' + title + '</h1><p>' + text + '</p>' +
      '<p><a href="' + mem_appUrl_() + '#profile" target="_top">Back to the team app</a></p></div>').setTitle(title);
  };
  var cache = CacheService.getScriptCache();
  var raw = cache.get('dstate_' + params.state);
  if (!raw) return page('Link expired', 'That Discord link expired or was already used. Start again from your profile.');
  cache.remove('dstate_' + params.state);
  if (params.error) return page('Not linked', 'Discord did not link the account (' + String(params.error).replace(/[<>&"]/g, '') + ').');
  var st = JSON.parse(raw);
  try {
    var tok = UrlFetchApp.fetch(discord_base_() + '/oauth2/token', {
      method: 'post', muteHttpExceptions: true,
      payload: { client_id: cfg_get('discord_app_id'), client_secret: cfg_secret('DISCORD_CLIENT_SECRET'), grant_type: 'authorization_code', code: params.code, redirect_uri: WEBAPP_URL }
    });
    if (tok.getResponseCode() !== 200) throw new Error('token exchange failed (' + tok.getResponseCode() + ')');
    var access = JSON.parse(tok.getContentText()).access_token;
    var me = JSON.parse(UrlFetchApp.fetch(discord_base_() + '/users/@me', { headers: { Authorization: 'Bearer ' + access } }).getContentText());
    var name = '', person = null;
    db_withLock(function () {
      var other = db_where('People', function (x) { return String(x.discord_user_id) === me.id && x.person_id !== st.person_id; })[0];
      if (other) throw new Error('USER: That Discord account is already linked to someone else on the roster. Ask a manager.');
      var p = db_get('People', st.person_id);
      person = p;
      name = mem_name_(p).trim();
      hdl_linkDiscord_(p, me.id, me.username, st.by);
    });
    var joined = hdl_joinServer_(person, me.id, access);
    var esc = function (s) { return String(s).replace(/[<>&"]/g, ''); };
    return page('Discord connected', 'Discord account <b>' + esc(me.username) + '</b> is now linked to ' + esc(name) + '. ' +
      (joined === 'added' ? 'We added you to the BBQ Robotics server. Open Discord to find it.'
        : joined === 'member' ? 'You are already on the team server.'
        : 'We could not add you to the team server automatically. Ask a manager for an invite.') +
      (person && person.type !== 'parent' ? ' Reactions on check-in posts will count.' : ''));
  } catch (e) {
    var msg = String(e.message);
    if (msg.indexOf('USER: ') !== 0) console.error('Discord link failed: ' + msg);
    return page('Not linked', msg.indexOf('USER: ') === 0 ? msg.slice(6) : 'Something went wrong linking Discord. Try again, or tell a manager.');
  }
}

// Adds a linked person to the team server with the user's OAuth token (guilds.join), with their role.
// The bot needs the Create Invite permission for this. Returns 'added', 'member' or 'failed'. Never throws.
function hdl_joinServer_(person, userId, userToken) {
  try {
    if (!cfg_secretOptional('DISCORD_BOT_TOKEN') || !cfg_get('discord_guild_id')) return 'failed';
    var hasActive = person && person.household_id && db_where('People', function (x) {
      return x.household_id === person.household_id && x.type === 'student' && x.status === 'active';
    }).length > 0;
    var ids = prov_roleIds_().byName;
    var roles = provJoinRoles(person, hasActive).map(function (n) { return ids[n]; }).filter(Boolean);
    var res = discord_request('PUT', '/guilds/' + cfg_get('discord_guild_id') + '/members/' + userId, { access_token: userToken, roles: roles });
    if (!res) return 'member'; // 204: already in the server
    var ch = cfg_get('discord_channel_welcome', ''), ann = cfg_get('discord_channel_announcements', '');
    if (ch) {
      try {
        discord_request('POST', '/channels/' + ch + '/messages', {
          content: 'Welcome to FRC Team 2714 BBQ Robotics, <@' + userId + '>! 👋 Say hi' + (ann ? ' and watch <#' + ann + '> for meetings.' : '.'),
          allowed_mentions: { users: [String(userId)] }
        });
      } catch (e2) { console.error('Discord welcome post failed: ' + e2.message); }
    }
    return 'added';
  } catch (e) {
    console.error('Discord join failed: ' + e.message);
    return 'failed';
  }
}

// Under the lock.
function hdl_linkDiscord_(person, discordId, username, actor) {
  db_updateRow_('People', person, { discord_user_id: String(discordId) }, actor);
  hdl_upsertAccount_(person.person_id, 'discord', { handle: username, external_id: String(discordId), status: 'active', last_checked: new Date(), last_error: '' }, actor);
}

function hdl_upsertAccount_(personId, service, patch, actor) {
  var a = db_where('Accounts', function (r) { return r.person_id === personId && r.service === service && r.status !== 'removed'; })[0];
  if (a) db_updateRow_('Accounts', a, patch, actor);
  else db_insert('Accounts', Object.assign({ person_id: personId, service: service }, patch), actor);
}

// GitHub username and Onshape email from the profile.
function api_updateHandles(sessionId, personId, h) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var p = db_get('People', personId);
    if (!canEditPerson(access, p) || (access.mentorViewOnly && !isManager(access))) throw new Error('FORBIDDEN');
    var gh = String(h.github || '').trim().replace(/^@/, '');
    var os = String(h.onshape_email || '').trim().toLowerCase();
    if (gh && !REG_GITHUB_RE.test(gh)) throw new Error('USER: That does not look like a GitHub username.');
    if (os && !REG_EMAIL_RE.test(os)) throw new Error('USER: Enter a valid Onshape email.');
    db_withLock(function () {
      var cur = function (svc) { return db_where('Accounts', function (r) { return r.person_id === personId && r.service === svc && r.status !== 'removed'; })[0]; };
      var g = cur('github'), o = cur('onshape');
      if (gh && (!g || g.handle !== gh)) hdl_upsertAccount_(personId, 'github', { handle: gh, external_id: '', status: 'requested' }, access.email);
      if (os && (!o || o.handle !== os)) hdl_upsertAccount_(personId, 'onshape', { handle: os, status: 'mentor_task' }, access.email);
    });
    return { ok: true };
  });
}

// Managers: link Discord members whose username matches the handle a family entered.
function api_discordMatch(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    if (!cfg_secretOptional('DISCORD_BOT_TOKEN')) throw new Error('USER: DISCORD_BOT_TOKEN is not in Script Properties yet.');
    var members = [], after = '0';
    while (true) {
      var page = discord_request('GET', '/guilds/' + cfg_get('discord_guild_id') + '/members?limit=1000&after=' + after);
      members = members.concat(page);
      if (page.length < 1000) break;
      after = page[page.length - 1].user.id;
    }
    var byName = {};
    members.forEach(function (m) { if (!m.user.bot) byName[String(m.user.username).toLowerCase()] = m.user; });
    var linked = [], taken = {};
    db_where('People', function (p) { return p.discord_user_id; }).forEach(function (p) { taken[String(p.discord_user_id)] = true; });
    db_withLock(function () {
      db_where('Accounts', function (a) { return a.service === 'discord' && a.status !== 'removed' && a.handle && !a.external_id; }).forEach(function (a) {
        var u = byName[String(a.handle).toLowerCase().replace(/^@/, '')];
        var p = db_get('People', a.person_id);
        if (!u || !p || p.discord_user_id || taken[u.id]) return;
        hdl_linkDiscord_(p, u.id, u.username, access.email);
        taken[u.id] = true;
        linked.push(mem_name_(p).trim());
      });
    });
    var unlinked = db_where('People', function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor') && !p.discord_user_id; }).length;
    return { members: members.length, linked: linked, unlinked: unlinked };
  });
}
