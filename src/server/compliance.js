// Nightly youth protection sweep and the Compliance page (CLAUDE.md section 11, docs/compliance.md).
// Reports only: the single automatic effect is that lapsed screening makes mentors view-only, which
// resolveAccess does on its own. Findings go to #compliance-alerts and the managers, nowhere else.

function cmp_guild_() {
  var gid = cfg_get('discord_guild_id'), base = '/guilds/' + gid;
  var g = discord_request('GET', base), members = [], after = '0';
  for (var i = 0; i < 20; i++) {
    var page = discord_request('GET', base + '/members?limit=1000&after=' + after);
    page.forEach(function (m) { members.push({ id: m.user.id, username: m.nick || m.user.global_name || m.user.username, bot: !!m.user.bot, roles: m.roles || [] }); });
    if (page.length < 1000) break;
    after = page[page.length - 1].user.id;
  }
  return { id: gid, owner_id: g.owner_id, roles: discord_request('GET', base + '/roles'), channels: discord_request('GET', base + '/channels'), members: members };
}

// Returns {added, closed, open, error}. error: why Discord could not be checked ('' if it was).
function cmp_sweep_(actor) {
  var guild = null, error = '', season = mem_season_(), now = new Date(), consent = {};
  var roleIds = prov_roleIds_();
  try {
    if (!roleIds.byName.Student) throw new Error('discord_role_ids has no Student role');
    guild = cmp_guild_();
  } catch (e) { error = 'Discord: ' + e.message; }
  var managed = {};
  Object.keys(roleIds.byId).forEach(function (id) { if (PROV_DISCORD_MANAGED.indexOf(roleIds.byId[id]) >= 0) managed[id] = roleIds.byId[id]; });
  db_where('Consent', function (c) { return String(c.season) === season; }).forEach(function (c) { consent[c.person_id] = { ok: readinessConsent(c, now).ok }; });
  var people = db_all('People'), roles = db_all('Roles');
  var current = complianceFindings({ people: people, roles: roles, consent: consent, now: now, guild: guild, studentRoleId: roleIds.byName.Student || '', managedRoles: managed,
    desired: desiredAccess(people, db_all('Households'), roles, [], prov_ctx_()).discord });

  var fresh = [], closed = [];
  db_withLock(function () {
    var plan = planFindings(db_all('Findings'), current, !!guild), today = ymdOf(now, TEAM_TZ);
    fresh = db_insertMany('Findings', plan.add.map(function (f) { return Object.assign({}, f, { first_seen: today, last_seen: today, status: 'open' }); }), actor);
    plan.seen.forEach(function (s) { db_update('Findings', s.id, { last_seen: today, details: s.details }, actor); });
    plan.close.forEach(function (r) { closed.push(db_update('Findings', r.finding_id, { status: 'auto_closed', closed_by: actor, close_reason: 'The sweep no longer sees it.' }, actor)); });
  });
  var postError = cmp_post_(fresh, closed, actor);
  if (fresh.length) {
    var kinds = [], byKind = {};
    fresh.forEach(function (f) {
      if (!byKind[f.kind]) { byKind[f.kind] = []; kinds.push(f.kind); }
      byKind[f.kind].push(f.subject_label + (f.details ? ': ' + f.details : ''));
    });
    staff_email_(staff_managerEmails_(), '[Team Manager] Youth protection: ' + fresh.length + ' new finding' + (fresh.length === 1 ? '' : 's'), {
      audience: 'staff', title: fresh.length + ' new youth protection finding' + (fresh.length === 1 ? '' : 's'),
      intro: 'Last night\'s sweep found these. Each one closes on its own when the problem is fixed, or a manager can close it with a reason.',
      blocks: kinds.map(function (k) { return { heading: (FINDING_LABELS[k] || k) + ' (' + byKind[k].length + ')', list: byKind[k] }; }),
      button: { label: 'Review findings', path: '#compliance' }
    });
  }
  PropertiesService.getScriptProperties().setProperty('compliance_last', JSON.stringify({ at: now.toISOString(), error: [error, postError].filter(Boolean).join('; ') }));
  return { added: fresh.length, closed: closed.length, error: [error, postError].filter(Boolean).join('; ') };
}

// New findings are posted once, in groups. Closing one redraws the post it is in.
function cmp_post_(fresh, closed, actor) {
  if (!att_discordOn_()) return '';
  var channel = cfg_get('discord_channel_compliance_alerts', ''), error = '';
  if (!channel) return 'discord_channel_compliance_alerts is not set';
  try {
    groupFindings(fresh).forEach(function (group) {
      var id = discord_post(channel, findingMessage(group, mem_appUrl_())).id;
      db_withLock(function () { group.forEach(function (f) { db_update('Findings', f.finding_id, { discord_message_id: id }, actor); }); });
    });
    cmp_redraw_(closed);
  } catch (e) { error = 'Post to #compliance-alerts: ' + e.message; }
  return error;
}
function cmp_redraw_(rows) {
  var channel = cfg_get('discord_channel_compliance_alerts', '');
  rows.map(function (r) { return String(r.discord_message_id || ''); }).filter(function (id, i, a) { return id && a.indexOf(id) === i; }).forEach(function (id) {
    try { discord_edit(channel, id, findingMessage(db_where('Findings', function (f) { return String(f.discord_message_id) === id; }), mem_appUrl_())); }
    catch (e) { if (e.status !== 404) throw e; } // someone deleted the post
  });
}

function complianceSweep() {
  job_run('complianceSweep', function (ctx) {
    var r = cmp_sweep_('system:complianceSweep');
    ctx.done(r.added + r.closed);
    if (r.error) throw new Error('The roster checks ran, but: ' + r.error);
  }, { lock: false });
}

function api_compliance(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var view = function (f) {
      return { finding_id: f.finding_id, kind: f.kind, label: FINDING_LABELS[f.kind] || f.kind, subject: f.subject_label, person_id: /^P-/.test(f.subject_key) ? f.subject_key : '', details: f.details,
        first_seen: toYmd(f.first_seen), last_seen: toYmd(f.last_seen), status: f.status, closed_by: f.closed_by, close_reason: f.close_reason };
    };
    var all = db_all('Findings'), last = {};
    try { last = JSON.parse(PropertiesService.getScriptProperties().getProperty('compliance_last') || '{}'); } catch (e) { last = {}; }
    return { open: all.filter(function (f) { return f.status === 'open'; }).map(view), acknowledged: all.filter(function (f) { return f.status === 'acknowledged'; }).map(view),
      closed: all.filter(function (f) { return f.status === 'resolved' || f.status === 'auto_closed'; }).slice(-50).reverse().map(view), last: last };
  });
}

function api_complianceRun(sessionId) {
  return api_wrap_(function () { return cmp_sweep_(staff_require_(sessionId, ['manager', 'admin']).email); });
}

// how: 'resolved' (fixed; it comes back if it is still true) or 'acknowledged' (known, stay quiet). A reason is required.
function api_findingClose(sessionId, findingId, how, reason) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), row;
    reason = String(reason || '').trim().slice(0, 500);
    if (['resolved', 'acknowledged'].indexOf(how) < 0) throw new Error('USER: Choose resolved or acknowledged.');
    if (reason.length < 5) throw new Error('USER: Write a reason.');
    db_withLock(function () {
      var f = db_get('Findings', findingId);
      if (!f || (f.status !== 'open' && f.status !== 'acknowledged')) throw new Error('USER: That finding is already closed.');
      row = db_update('Findings', findingId, { status: how, closed_by: access.email, close_reason: reason }, access.email);
    });
    if (att_discordOn_()) try { cmp_redraw_([row]); } catch (e) { console.warn('compliance redraw: ' + e.message); }
    return {};
  });
}
