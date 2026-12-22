// Account provisioning (CLAUDE.md section 9): nightly reconcile writes Provisioning rows; a manager approves
// them and clicks "Run approved". Nothing changes access without that click. Rules in domain/provisioningRules.js.

var PROV_RUN_BUDGET_MS_ = 4.5 * 60 * 1000;

function prov_ctx_() {
  var subteams = {};
  try { subteams = JSON.parse(cfg_get('group_subteams', '') || '{}'); } catch (e) { subteams = {}; }
  var teams = {};
  try { teams = JSON.parse(cfg_get('github_teams', '') || '{}'); } catch (e) { teams = {}; }
  return {
    groups: { students: cfg_get('group_students', ''), parents: cfg_get('group_parents', ''), mentors: cfg_get('group_mentors', ''),
      alumni: cfg_get('group_alumni', ''), alumniparents: cfg_get('group_alumniparents', '') },
    subteamGroups: subteams, githubTeams: teams, now: new Date()
  };
}

function prov_roleIds_() {
  var raw = {}; try { raw = JSON.parse(cfg_get('discord_role_ids', '') || '{}'); } catch (e) { raw = {}; }
  var byName = {}, byId = {};
  Object.keys(raw).forEach(function (k) {
    var name = PROV_DISCORD_MANAGED.filter(function (n) { return n.toLowerCase() === k.toLowerCase(); })[0] || k;
    byName[name] = String(raw[k]); byId[String(raw[k])] = name;
  });
  return { byName: byName, byId: byId };
}

// ---------- GitHub (fine-grained token in Script Properties; never logged) ----------
function prov_github_(method, path, body) {
  var token = cfg_secretOptional('GITHUB_TOKEN');
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  var resp = UrlFetchApp.fetch('https://api.github.com' + path, {
    method: method, muteHttpExceptions: true, contentType: 'application/json', payload: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  });
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code >= 300) throw new Error('GitHub ' + method + ' ' + path.split('?')[0] + ' returned ' + code + ': ' + text.slice(0, 200));
  return text ? JSON.parse(text) : {};
}
function prov_githubAll_(path) {
  var out = [];
  for (var page = 1; page < 50; page++) {
    var batch = prov_github_('GET', path + (path.indexOf('?') >= 0 ? '&' : '?') + 'per_page=100&page=' + page);
    out = out.concat(batch);
    if (batch.length < 100) break;
  }
  return out;
}

// ---------- Actual access. Each source is read separately; one that fails is left out (and reported). ----------
function prov_actual_(desired) {
  var actual = { groups: {}, discord: null, github: null }, errors = [];
  Object.keys(desired.groups).forEach(function (g) {
    try {
      var emails = [], token;
      do {
        var r = AdminDirectory.Members.list(g, { maxResults: 200, pageToken: token });
        (r.members || []).forEach(function (m) { if (m.type !== 'GROUP') emails.push(String(m.email).toLowerCase()); });
        token = r.nextPageToken;
      } while (token);
      actual.groups[g] = emails;
    } catch (e) { errors.push('Group ' + g + ': ' + e.message); }
  });
  try {
    var roles = prov_roleIds_();
    if (!Object.keys(roles.byName).length) throw new Error('discord_role_ids is not set');
    var members = {}, after = '0';
    for (var i = 0; i < 20; i++) {
      var page = discord_request('GET', '/guilds/' + cfg_get('discord_guild_id') + '/members?limit=1000&after=' + after);
      page.forEach(function (m) { members[m.user.id] = (m.roles || []).map(function (id) { return roles.byId[id]; }).filter(Boolean); });
      if (page.length < 1000) break;
      after = page[page.length - 1].user.id;
    }
    actual.discord = members;
  } catch (e) { errors.push('Discord: ' + e.message); }
  if (cfg_secretOptional('GITHUB_TOKEN')) {
    try {
      var org = cfg_get('github_org');
      var personOf = {};
      db_all('Accounts').forEach(function (a) { if (a.service === 'github' && a.handle) personOf[String(a.handle).trim().toLowerCase()] = a.person_id; });
      actual.github = {
        members: prov_githubAll_('/orgs/' + org + '/members').map(function (m) { return m.login; }),
        invited: prov_githubAll_('/orgs/' + org + '/invitations').map(function (m) { return m.login || ''; }).filter(Boolean),
        personOf: personOf,
        teams: {}
      };
      var ctx = prov_ctx_();
      Object.keys(ctx.githubTeams).forEach(function (k) {
        var t = String(ctx.githubTeams[k] || '').trim().toLowerCase();
        if (!t || actual.github.teams[t]) return;
        try { actual.github.teams[t] = prov_githubAll_('/orgs/' + org + '/teams/' + encodeURIComponent(t) + '/members').map(function (m) { return m.login; }); }
        catch (e) { errors.push('GitHub team ' + t + ': ' + e.message); }
      });
    } catch (e) { errors.push('GitHub: ' + e.message); }
  } else errors.push('GitHub: skipped, GITHUB_TOKEN is not set');
  return { actual: actual, errors: errors };
}

function prov_reconcile_() {
  var people = db_all('People');
  var desired = desiredAccess(people, db_all('Households'), db_all('Roles'), db_all('Accounts'), prov_ctx_());
  var got = prov_actual_(desired);
  var emailToPerson = {};
  people.forEach(function (p) { [p.team_email, p.personal_email].forEach(function (e) { if (e) emailToPerson[String(e).toLowerCase()] = p.person_id; }); });
  var open = db_where('Provisioning', function (r) { return r.status === 'pending' || r.status === 'approved'; });
  var plan = planReconcile(desired, got.actual, open, emailToPerson);
  db_withLock(function () {
    if (plan.add.length) db_insertMany('Provisioning', plan.add, 'reconcile');
    plan.stale.forEach(function (id) { db_update('Provisioning', id, { status: 'skipped', result: 'No longer needed' }, 'reconcile'); });
  });
  PropertiesService.getScriptProperties().setProperty('prov_last_run', JSON.stringify({ at: new Date().toISOString(), added: plan.add.length, stale: plan.stale.length, errors: got.errors }));
  return { added: plan.add.length, stale: plan.stale.length, errors: got.errors };
}

// Nightly trigger.
function accountReconcile() {
  job_run('accountReconcile', function (ctx) { ctx.done(prov_reconcile_().added); }, { lock: false });
}

// ---------- Executing approved rows ----------
function prov_memberEmail_(row, person) {
  var t = String(row.target || '');
  if (t.indexOf('|') >= 0) return t.split('|')[1];
  if (!person) return '';
  return person.type === 'parent' ? (person.personal_email || person.team_email) : (person.team_email || person.personal_email);
}

function prov_execute_(row) {
  var person = row.person_id ? db_get('People', row.person_id) : null;
  var group = String(row.target || '').split('|')[0];
  if (row.service === 'workspace' && row.action === 'add_group') {
    var email = prov_memberEmail_(row, person);
    if (!email) throw new Error('No email to add');
    try { AdminDirectory.Members.insert({ email: email, role: 'MEMBER' }, group); }
    catch (e) { if (!/already exists|duplicate/i.test(e.message)) throw e; }
    return 'Added ' + email + ' to ' + group;
  }
  if (row.service === 'workspace' && row.action === 'remove_group') {
    var em = prov_memberEmail_(row, person);
    try { AdminDirectory.Members.remove(group, em); }
    catch (e) { if (!/not found|does not exist/i.test(e.message)) throw e; }
    return 'Removed ' + em + ' from ' + group;
  }
  if (row.service === 'workspace' && row.action === 'create_user') return prov_createUser_(person);
  if (row.service === 'discord' && (row.action === 'add_role' || row.action === 'remove_role')) {
    var roleId = prov_roleIds_().byName[row.target];
    if (!roleId) throw new Error('No role id for ' + row.target + ' in discord_role_ids');
    if (!person || !person.discord_user_id) throw new Error('Person has no linked Discord account');
    discord_request(row.action === 'add_role' ? 'PUT' : 'DELETE', '/guilds/' + cfg_get('discord_guild_id') + '/members/' + person.discord_user_id + '/roles/' + roleId);
    return (row.action === 'add_role' ? 'Gave ' : 'Removed ') + row.target;
  }
  if (row.service === 'github' && row.action === 'invite') {
    var user = prov_github_('GET', '/users/' + encodeURIComponent(row.target));
    prov_github_('POST', '/orgs/' + cfg_get('github_org') + '/invitations', { invitee_id: user.id, role: 'direct_member' });
    prov_setAccount_(row.person_id, 'github', row.target, 'invited');
    return 'Invited ' + row.target;
  }
  if (row.service === 'github' && row.action === 'remove') {
    prov_github_('DELETE', '/orgs/' + cfg_get('github_org') + '/memberships/' + encodeURIComponent(row.target));
    prov_setAccount_(row.person_id, 'github', row.target, 'removed');
    return 'Removed ' + row.target + ' from the org';
  }
  if (row.service === 'github' && (row.action === 'add_team' || row.action === 'remove_team')) {
    var parts = String(row.target || '').split('|');
    var path = '/orgs/' + cfg_get('github_org') + '/teams/' + encodeURIComponent(parts[0]) + '/memberships/' + encodeURIComponent(parts[1]);
    if (row.action === 'add_team') { prov_github_('PUT', path, { role: 'member' }); return 'Added ' + parts[1] + ' to team ' + parts[0]; }
    try { prov_github_('DELETE', path); } catch (e) { if (!/ 404:/.test(e.message)) throw e; }
    return 'Removed ' + parts[1] + ' from team ' + parts[0];
  }
  // Offboarding rows (offboarding.js). Moving files needs an admin in Google Admin, so running it only records that it was done.
  if (row.service === 'workspace' && row.action === 'transfer_drive') return 'Confirmed by ' + row.approved_by + ': Drive files were moved';
  if (row.service === 'workspace' && row.action === 'suspend_user') {
    if (!person || !hasLeft(person)) throw new Error('This person is active again, so the account was not suspended');
    if (db_where('Roles', function (r) { return r.person_id === person.person_id && parseList(r.roles).some(function (x) { return x === 'mentor' || x === 'manager' || x === 'admin'; }); }).length) throw new Error('This person has a staff role. Remove it on Team access first');
    if (!/@team2714\.com$/i.test(String(person.team_email))) throw new Error('No team2714.com account on file');
    AdminDirectory.Users.update({ suspended: true }, person.team_email);
    prov_setAccount_(person.person_id, 'workspace', person.team_email, 'removed');
    return 'Suspended ' + person.team_email;
  }
  throw new Error('Not supported yet: ' + row.service + ' ' + row.action);
}

// New student account. The password is random, never stored, logged or shown; the recovery email is the
// student's or a guardian's personal address, so the family sets the real password with Google's "Forgot password".
function prov_createUser_(person) {
  if (!person) throw new Error('Unknown person');
  if (person.team_email) return 'Already has ' + person.team_email;
  var domain = cfg_get('workspace_domain', 'team2714.com');
  var house = person.household_id ? db_get('Households', person.household_id) : null;
  var guardian = house && house.primary_guardian_id ? db_get('People', house.primary_guardian_id) : null;
  var recovery = person.personal_email || (guardian && guardian.personal_email) || '';
  if (!recovery) throw new Error('No personal or guardian email to use for account recovery');
  var email = '';
  for (var i = 0; i < 10 && !email; i++) {
    var candidate = teamEmailFor(person, domain, []);
    if (i) candidate = candidate.replace('@', String(i + 1) + '@');
    try { AdminDirectory.Users.get(candidate); } catch (e) { if (/not found|Resource Not Found/i.test(e.message)) email = candidate; else throw e; }
  }
  if (!email) throw new Error('Could not find a free address');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now());
  AdminDirectory.Users.insert({
    primaryEmail: email, name: { givenName: person.preferred_name || person.first, familyName: person.last },
    password: Utilities.base64EncodeWebSafe(bytes), changePasswordAtNextLogin: true,
    recoveryEmail: recovery, orgUnitPath: cfg_get('workspace_student_ou', '/') || '/'
  });
  db_withLock(function () {
    db_update('People', person.person_id, { team_email: email }, 'provisioning');
    prov_setAccount_(person.person_id, 'workspace', email, 'active');
  });
  return 'Created ' + email + '; recovery email set to the family address' + prov_welcomeEmail_(person, email, house);
}

// Tells the student (guardians copied) how to set a password. The account already exists, so a failure here
// is reported on the row but never undoes or fails the creation. Off when account_welcome_emails is not on.
function prov_welcomeEmail_(person, email, house) {
  if (String(cfg_get('account_welcome_emails', 'on')).toLowerCase() !== 'on') return '';
  try {
    var ids = house ? [house.primary_guardian_id, house.secondary_guardian_id].filter(Boolean) : [];
    db_where('People', function (p) { return p.type === 'parent' && p.household_id === person.household_id && person.household_id; })
      .forEach(function (p) { if (ids.indexOf(p.person_id) < 0) ids.push(p.person_id); });
    var guardians = ids.map(function (id) { return db_get('People', id); }).filter(Boolean);
    var m = newAccountEmail(person, email, guardians);
    if (!m) return '; no one to email (add a personal or guardian email)';
    mail_send_(m.to, m.subject, Object.assign({ cc: m.cc }, m.spec));
    return '; emailed ' + m.to.concat(m.cc).join(', ');
  } catch (e) {
    console.error('welcome email: ' + e.message);
    return '; the how-to-sign-in email failed, tell the family by hand';
  }
}

function prov_setAccount_(personId, service, handle, status) {
  if (!personId) return;
  var row = db_where('Accounts', function (a) { return a.person_id === personId && a.service === service; })[0];
  if (row) db_update('Accounts', row.account_id, { handle: handle || row.handle, status: status, last_checked: new Date(), last_error: '' }, 'provisioning');
  else db_insert('Accounts', { person_id: personId, service: service, handle: handle, status: status, last_checked: new Date() }, 'provisioning');
}

// ---------- Web app endpoints (managers) ----------
function api_provisioning(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var names = pur_names_();
    var view = function (r) {
      var t = String(r.target || '').split('|');
      return { prov_id: r.prov_id, person: names[r.person_id] || (t[1] || ''), service: r.service, action: r.action, target: t[0], member: t[1] || '',
        reason: r.reason, status: r.status, approved_by: r.approved_by, result: r.result, updated: r.updated_at ? ymdOf(new Date(r.updated_at), TEAM_TZ) : '' };
    };
    var all = db_all('Provisioning');
    var people = {}; db_all('People').forEach(function (p) { people[p.person_id] = p; });
    var last = {}; try { last = JSON.parse(PropertiesService.getScriptProperties().getProperty('prov_last_run') || '{}'); } catch (e) { last = {}; }
    return {
      open: all.filter(function (r) { return r.status === 'pending' || r.status === 'approved'; }).map(view),
      recent: all.filter(function (r) { return r.status === 'done' || r.status === 'failed'; }).slice(-40).reverse().map(view),
      onshape: db_all('Accounts').filter(function (a) {
        var p = people[a.person_id];
        return a.service === 'onshape' && a.handle && a.status !== 'active' && a.status !== 'removed' && p && p.status === 'active';
      }).map(function (a) { var p = people[a.person_id]; return { account_id: a.account_id, name: names[a.person_id], email: a.handle, type: p.type, subteam: p.subteam || '' }; }),
      lastRun: last, githubReady: !!cfg_secretOptional('GITHUB_TOKEN')
    };
  });
}

function api_provDecide(sessionId, ids, decision) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    if (access.mentorViewOnly && !isManager(access)) throw new Error('FORBIDDEN');
    if (['approve', 'skip'].indexOf(decision) < 0) throw new Error('USER: Unknown decision.');
    var n = 0;
    db_withLock(function () {
      (ids || []).forEach(function (id) {
        var r = db_get('Provisioning', id);
        if (!r || (r.status !== 'pending' && r.status !== 'approved')) return;
        db_update('Provisioning', id, decision === 'approve' ? { status: 'approved', approved_by: access.email } : { status: 'skipped', approved_by: access.email, result: 'Skipped by a manager' }, access.email);
        n++;
      });
    });
    return { changed: n };
  });
}

function api_provRun(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    var started = Date.now(), done = 0, failed = 0;
    var rows = db_where('Provisioning', function (r) { return r.status === 'approved'; });
    for (var i = 0; i < rows.length && Date.now() - started < PROV_RUN_BUDGET_MS_; i++) {
      var r = rows[i], patch;
      try { patch = { status: 'done', result: String(prov_execute_(r)).slice(0, 300) }; done++; }
      catch (e) { patch = { status: 'failed', result: String(e.message || e).slice(0, 300) }; failed++; }
      db_withLock(function () { db_update('Provisioning', r.prov_id, patch, access.email); });
    }
    return { done: done, failed: failed, left: rows.length - done - failed };
  });
}

function api_provCheckNow(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    return prov_reconcile_();
  });
}

function api_onshapeDone(sessionId, accountId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin', 'mentor']);
    db_withLock(function () { db_update('Accounts', accountId, { status: 'active', last_checked: new Date(), last_error: '' }, access.email); });
    return {};
  });
}
