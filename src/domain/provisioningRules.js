// Account provisioning (CLAUDE.md sections 7 and 9). Pure functions: desired access from the roster,
// diffed against actual access, as Provisioning rows a manager approves before anything runs.

var PROV_DISCORD_MANAGED = ['Student', 'Mentor', 'Parent', 'Alumni'];

function provLower_(s) { return String(s || '').trim().toLowerCase(); }
function provList_(s) { return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function provExpires_(p, now) {
  var v = p && p.screening_expires; if (!v) return false;
  var d = v instanceof Date ? v : new Date(String(v).length === 10 ? v + 'T23:59:59' : v);
  return !isNaN(d) && d >= now;
}

// ctx: {groups: {students, parents, mentors, alumni, alumniparents}, subteamGroups: {Subteam: group},
//       githubTeams: {student|mentor|alumni|<Subteam>: team_slug}, now}
// people, households, roles: tab rows. accounts: Accounts rows (github handles).
// Returns {groups: {group: {email: person_id}}, discord: {discord_user_id: {person_id, roles: [names]}},
//          github: {username_lower: {person_id, username, teams: [slug]}}, createUsers: [person_id]}
function desiredAccess(people, households, roles, accounts, ctx) {
  var now = ctx.now || new Date();
  var byId = {};
  people.forEach(function (p) { byId[p.person_id] = p; });
  var rolesOf = {};
  roles.forEach(function (r) { if (r.person_id) rolesOf[r.person_id] = (rolesOf[r.person_id] || []).concat(provList_(r.roles).map(provLower_)); });
  var isMentor = function (p) { var r = rolesOf[p.person_id] || []; return (p.type === 'mentor' || r.indexOf('mentor') >= 0 || r.indexOf('manager') >= 0) && p.status === 'active'; };
  var groups = {};
  var add = function (g, email, pid) { if (!g || !email) return; (groups[g] = groups[g] || {})[provLower_(email)] = pid; };
  Object.keys(ctx.groups || {}).forEach(function (k) { if (ctx.groups[k]) groups[ctx.groups[k]] = groups[ctx.groups[k]] || {}; });
  Object.keys(ctx.subteamGroups || {}).forEach(function (k) { groups[ctx.subteamGroups[k]] = groups[ctx.subteamGroups[k]] || {}; });

  var activeHouse = {}, alumniHouse = {};
  var students = people.filter(function (p) { return p.type === 'student'; });
  students.forEach(function (s) {
    if (s.status === 'active') activeHouse[s.household_id] = true;
    else if (s.status === 'alumni' || s.status === 'inactive') alumniHouse[s.household_id] = true;
  });
  var guardiansOf = function (hid) {
    var h = households.filter(function (x) { return x.household_id === hid; })[0];
    var ids = h ? [h.primary_guardian_id, h.secondary_guardian_id].filter(Boolean) : [];
    people.forEach(function (p) { if (p.type === 'parent' && p.household_id === hid && ids.indexOf(p.person_id) < 0) ids.push(p.person_id); });
    return ids.map(function (id) { return byId[id]; }).filter(Boolean);
  };
  var createUsers = [];
  students.forEach(function (s) {
    if (s.status === 'active') {
      if (s.team_email) add(ctx.groups.students, s.team_email, s.person_id); else createUsers.push(s.person_id);
      var sg = ctx.subteamGroups && ctx.subteamGroups[s.subteam];
      if (sg && s.team_email) add(sg, s.team_email, s.person_id);
    } else if (s.status === 'alumni' || s.status === 'inactive') {
      add(ctx.groups.alumni, s.team_email || s.personal_email, s.person_id);
    }
  });
  Object.keys(activeHouse).forEach(function (hid) {
    guardiansOf(hid).forEach(function (g) { add(ctx.groups.parents, g.personal_email || g.team_email, g.person_id); });
  });
  Object.keys(alumniHouse).forEach(function (hid) {
    if (activeHouse[hid]) return;
    guardiansOf(hid).forEach(function (g) { add(ctx.groups.alumniparents, g.personal_email || g.team_email, g.person_id); });
  });
  people.forEach(function (p) {
    if (isMentor(p) && provExpires_(p, now)) add(ctx.groups.mentors, p.team_email || p.personal_email, p.person_id);
  });

  var discord = {};
  people.forEach(function (p) {
    if (!p.discord_user_id) return;
    var want = [];
    if (p.type === 'student' && p.status === 'active') want.push('Student');
    else if (p.type === 'student' && (p.status === 'alumni' || p.status === 'inactive')) want.push('Alumni');
    else if (p.type === 'alumni') want.push('Alumni');
    else if (isMentor(p) && provExpires_(p, now)) want.push('Mentor');
    else if (p.type === 'parent' && activeHouse[p.household_id]) want.push('Parent');
    discord[String(p.discord_user_id)] = { person_id: p.person_id, roles: want };
  });

  // GitHub: active students and mentors are org members; students who left stay in the org on the alumni team
  // (their write teams go). Team slugs come from ctx.githubTeams; a missing key means no team.
  var github = {}, gt = ctx.githubTeams || {};
  var slug = function (k) { return provLower_(gt[k]); };
  accounts.forEach(function (a) {
    if (a.service !== 'github' || !String(a.handle || '').trim()) return;
    var p = byId[a.person_id]; if (!p) return;
    var teams;
    if (p.type === 'student' && p.status === 'active') teams = [slug('student'), p.subteam ? slug(p.subteam) : ''];
    else if (isMentor(p)) teams = [slug('mentor')];
    else if ((p.type === 'student' && (p.status === 'alumni' || p.status === 'inactive')) || p.type === 'alumni') {
      if (!slug('alumni')) return; // no alumni team: people who left are removed from the org
      teams = [slug('alumni')];
    } else return;
    github[provLower_(a.handle)] = { person_id: p.person_id, username: String(a.handle).trim(), invite: p.status === 'active', teams: teams.filter(function (t, i, all) { return t && all.indexOf(t) === i; }) };
  });
  return { groups: groups, discord: discord, github: github, createUsers: createUsers };
}

function provKey_(r) { return [r.person_id || '', r.service, r.action, provLower_(r.target)].join('|'); }

// actual: {groups: {group: [member emails]} (only groups we could read), discord: {user_id: [role names]} or null,
//          github: {members: [username], invited: [username], personOf: {username_lower: person_id},
//                   teams: {slug: [username]} (only teams we could read)} or null}
// open: Provisioning rows not yet done (pending or approved). emailToPerson: {email_lower: person_id}.
// Returns {add: [rows to insert], stale: [prov_id of open rows no longer needed]}.
function planReconcile(desired, actual, open, emailToPerson) {
  var rows = [];
  var push = function (pid, service, action, target, reason) { rows.push({ person_id: pid || '', service: service, action: action, target: target, reason: reason }); };
  Object.keys(actual.groups || {}).forEach(function (g) {
    var want = desired.groups[g]; if (!want) return;
    var have = {}; (actual.groups[g] || []).forEach(function (e) { have[provLower_(e)] = true; });
    Object.keys(want).forEach(function (e) { if (!have[e]) push(want[e], 'workspace', 'add_group', g + '|' + e, 'On the roster for ' + g); });
    Object.keys(have).forEach(function (e) { if (!(e in want)) push(emailToPerson[e] || '', 'workspace', 'remove_group', g + '|' + e, 'In ' + g + ' but the roster does not put them there'); });
  });
  desired.createUsers.forEach(function (pid) { push(pid, 'workspace', 'create_user', '', 'Active student with no team account'); });
  if (actual.discord) {
    Object.keys(desired.discord).forEach(function (uid) {
      var have = actual.discord[uid]; if (!have) return; // not in the server: nothing to do here
      var d = desired.discord[uid];
      d.roles.forEach(function (r) { if (have.indexOf(r) < 0) push(d.person_id, 'discord', 'add_role', r, 'Roster says ' + r); });
      have.forEach(function (r) { if (PROV_DISCORD_MANAGED.indexOf(r) >= 0 && d.roles.indexOf(r) < 0) push(d.person_id, 'discord', 'remove_role', r, 'Roster no longer supports ' + r); });
    });
  }
  if (actual.github) {
    var mem = {}; actual.github.members.concat(actual.github.invited).forEach(function (u) { mem[provLower_(u)] = true; });
    Object.keys(desired.github).forEach(function (u) { if (!mem[u] && desired.github[u].invite) push(desired.github[u].person_id, 'github', 'invite', desired.github[u].username, 'Active member with a GitHub username'); });
    var ghPerson = actual.github.personOf || {};
    actual.github.members.forEach(function (u) {
      var k = provLower_(u);
      if (!desired.github[k] && ghPerson[k]) push(ghPerson[k], 'github', 'remove', u, 'Left the team or no longer active');
    });
    // Teams: only for org members (invited people get theirs once they accept), and only people we know.
    var orgMember = {}; actual.github.members.forEach(function (u) { orgMember[provLower_(u)] = u; });
    Object.keys(actual.github.teams || {}).forEach(function (t) {
      var inTeam = {}; actual.github.teams[t].forEach(function (u) { inTeam[provLower_(u)] = u; });
      Object.keys(desired.github).forEach(function (u) {
        var d = desired.github[u];
        if (orgMember[u] && d.teams.indexOf(t) >= 0 && !inTeam[u]) push(d.person_id, 'github', 'add_team', t + '|' + orgMember[u], 'On the roster for team ' + t);
      });
      Object.keys(inTeam).forEach(function (u) {
        var d = desired.github[u];
        if (!d) return; // not on the roster, or leaving the org anyway
        if (d.teams.indexOf(t) < 0) push(d.person_id, 'github', 'remove_team', t + '|' + inTeam[u], 'In team ' + t + ' but the roster does not put them there');
      });
    });
  }
  var openKeys = {};
  open.forEach(function (r) {
    openKeys[provKey_(r)] = r;
    // Rows queued by registration or import name only the group; match them to the person's address in it.
    var g = desired.groups[r.target];
    if (r.service === 'workspace' && /_group$/.test(r.action) && g) {
      Object.keys(g).forEach(function (e) { if (g[e] === r.person_id) openKeys[provKey_(Object.assign({}, r, { target: r.target + '|' + e }))] = r; });
    }
  });
  var wanted = {};
  rows.forEach(function (r) { wanted[provKey_(r)] = true; });
  return {
    add: rows.filter(function (r) { return !openKeys[provKey_(r)]; }).map(function (r) { return Object.assign(r, { status: 'pending' }); }),
    // Open reconcile rows whose condition cleared (only for services we could read this run).
    stale: open.filter(function (r) {
      if (wanted[provKey_(r)] || !/^On the roster|^In |^Roster|^Active member|^Left the team|^Active student/.test(String(r.reason || ''))) return false;
      if (r.service === 'workspace' && r.action !== 'create_user') return !!actual.groups[String(r.target).split('|')[0]];
      if (r.service === 'discord') return !!actual.discord;
      if (r.service === 'github') return !!actual.github;
      return r.action === 'create_user';
    }).map(function (r) { return r.prov_id; })
  };
}

// The email a family gets when a student's team account is created. The new mailbox cannot be read until the
// student sets a password, so it goes to the student's personal address (To) with the guardians copied (Cc);
// with no personal address for the student, the guardians are the recipients. Never carries a password:
// the starting one is random and unknown to everyone. guardians: People rows. recovery: the one address Google
// sends its code to, named in the steps so copied guardians know whose inbox to check.
// Returns {to, cc, subject, spec}, or null when there is nobody to write to.
function newAccountEmail(student, teamEmail, guardians, recovery) {
  var seen = {};
  var uniq = function (list) {
    return list.map(function (e) { return String(e || '').trim(); }).filter(function (e) {
      var k = e.toLowerCase();
      if (!e || e.indexOf('@') < 0 || seen[k]) return false;
      seen[k] = true; return true;
    });
  };
  var to = uniq([student && student.personal_email]);
  var cc = uniq((guardians || []).map(function (g) { return g.personal_email || g.team_email; }));
  if (!to.length) { to = cc; cc = []; }
  if (!to.length) return null;
  var name = (String(student.preferred_name || '').trim() || student.first || '') + ' ' + (student.last || '');
  var first = String(student.preferred_name || '').trim() || student.first || 'your student';
  return {
    to: to, cc: cc,
    subject: 'BBQ Robotics (FRC 2714): ' + first + '\'s team account is ready',
    spec: {
      audience: 'family',
      title: 'Your team account is ready',
      intro: name.trim() + ' now has a BBQ Robotics Google account. It is used for the team calendar, Drive and the Team Manager app. Nobody has been given a password yet, so the first step is to set one.',
      blocks: [
        { heading: 'Account', rows: [['Student', name.trim()], ['Team email', teamEmail]] },
        { heading: 'Set your password (about 2 minutes)', list: [
          'Open the Google sign-in page (the button below) and enter ' + teamEmail + '.',
          'Click Next, then Forgot password?',
          'Google sends a verification code to ' + recovery + ' only. Check that inbox, or ask the person who uses it.',
          'Enter the code and choose a new password.',
          'Sign in at app.team2714.com with the team email to use the Team Manager.'] },
        { callout: 'If Google does not offer a code, or the code never arrives, email contact@team2714.com and a manager will reset the password.', tone: 'info' }
      ],
      button: { label: 'Open Google sign-in', url: 'https://accounts.google.com/' }
    }
  };
}

// The guardians to use for a student's new account: primary, secondary, then other parents in the household,
// leaving out anyone marked inactive. house may be null; people: People rows.
function accountGuardians(student, house, people) {
  var ids = house ? [house.primary_guardian_id, house.secondary_guardian_id].filter(Boolean) : [];
  people.forEach(function (p) { if (p.type === 'parent' && student.household_id && p.household_id === student.household_id) ids.push(p.person_id); });
  return ids.filter(function (id, i) { return ids.indexOf(id) === i; })
    .map(function (id) { return people.filter(function (p) { return p.person_id === id; })[0]; })
    .filter(function (p) { return p && p.status !== 'inactive'; });
}

// The one address Google's Forgot password code goes to: the student's own, or the first guardian who has one.
function accountRecoveryEmail(student, guardians) {
  return [student].concat(guardians).map(function (p) { return String(p.personal_email || '').trim(); }).filter(Boolean)[0] || '';
}

// A new team account name: first.last@domain, made unique against taken (lowercase emails).
function teamEmailFor(person, domain, taken) {
  var clean = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var base = clean(person.preferred_name || person.first) + '.' + clean(person.last);
  if (base === '.') return '';
  var email = base + '@' + domain, n = 2;
  while (taken.indexOf(email) >= 0) email = base + n++ + '@' + domain;
  return email;
}

// Discord role to give someone when "Connect Discord" adds them to the server. Mentors get theirs from the
// nightly reconcile, which checks screening first. hasActiveStudent: the person's household has an active student.
function provJoinRoles(p, hasActiveStudent) {
  if (!p) return [];
  if (p.type === 'student' && p.status === 'active') return ['Student'];
  if (p.type === 'student' || p.type === 'alumni') return ['Alumni'];
  if (p.type === 'parent' && hasActiveStudent) return ['Parent'];
  return [];
}

if (typeof module !== 'undefined') module.exports = { newAccountEmail, accountGuardians, accountRecoveryEmail, provJoinRoles, PROV_DISCORD_MANAGED, desiredAccess, planReconcile, teamEmailFor };
