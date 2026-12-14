// Youth protection sweep (CLAUDE.md section 11). Pure: rows and a Discord snapshot in, findings out.
// The sweep only reports. It never changes access.

var FINDING_LABELS = {
  unknown_account: 'Discord account not on the roster', consent_missing: 'No medical consent this season', consent_expired: 'Medical consent expired or not authorized',
  screening_expired: 'Adult without a current screening', channel_coverage: 'Channel without enough screened adults', admin_safety: 'Unsafe Discord admin rights', role_conflict: 'Discord role does not match the roster'
};
var FINDING_DISCORD_KINDS = ['unknown_account', 'channel_coverage', 'admin_safety', 'role_conflict'];

// Permission bits are 64-bit, so they need BigInt.
var DPERM_ADMIN = BigInt(8), DPERM_VIEW = BigInt(1024), DPERM_MANAGE_ROLES = BigInt(268435456);
function dpBits_(s) { return BigInt(String(s || '0')); }
function dpHas_(bits, p) { return (bits & p) === p; }

// Server-wide permissions for a member with these role ids. guild: {id, owner_id, roles: [{id, permissions}]}.
function discordBasePerms(guild, roleIds) {
  return guild.roles.reduce(function (b, r) { return r.id === guild.id || roleIds.indexOf(r.id) >= 0 ? b | dpBits_(r.permissions) : b; }, BigInt(0));
}

// Can a member see a channel? Discord's order: @everyone overwrite, then all role overwrites together, then the member's own.
function discordCanView(guild, channel, userId, roleIds) {
  if (userId && userId === guild.owner_id) return true;
  var perms = discordBasePerms(guild, roleIds), ow = channel.permission_overwrites || [];
  if (dpHas_(perms, DPERM_ADMIN)) return true;
  var apply = function (o) { perms = (perms & ~dpBits_(o.deny)) | dpBits_(o.allow); };
  ow.filter(function (o) { return o.id === guild.id; }).forEach(apply);
  var deny = BigInt(0), allow = BigInt(0);
  ow.forEach(function (o) { if (o.id !== guild.id && roleIds.indexOf(o.id) >= 0) { deny |= dpBits_(o.deny); allow |= dpBits_(o.allow); } });
  perms = (perms & ~deny) | allow;
  if (userId) ow.filter(function (o) { return o.id === userId; }).forEach(apply);
  return dpHas_(perms, DPERM_VIEW);
}

// input: {people, roles (Roles rows), consent: {person_id: {ok}}, desired: desiredAccess().discord, now,
//   studentRoleId, managedRoles: {role_id: name},
//   guild: {id, owner_id, roles, channels: [{id, name, type, permission_overwrites}], members: [{id, username, bot, roles: [id]}]} or null}
// Returns [{kind, subject_key, subject_label, details}].
function complianceFindings(input) {
  var out = [], now = input.now;
  var add = function (kind, key, label, details) { out.push({ kind: kind, subject_key: key, subject_label: label, details: details }); };
  var name = function (p) { return ((String(p.preferred_name || '').trim() || p.first || '') + ' ' + (p.last || '')).trim(); };
  var staff = {};
  input.roles.forEach(function (r) { if (r.person_id && parseList(r.roles).some(function (x) { return x === 'mentor' || x === 'manager'; })) staff[r.person_id] = true; });

  input.people.forEach(function (p) {
    if (p.status !== 'active') return;
    if (p.type === 'student') {
      var c = input.consent[p.person_id];
      if (!c) add('consent_missing', p.person_id, name(p), 'No consent form for this season.');
      else if (!c.ok) add('consent_expired', p.person_id, name(p), 'The form on file does not count. Renew it with registration.');
    } else if ((p.type === 'mentor' || staff[p.person_id]) && !screeningCurrent(p, now)) {
      var exp = toYmd(p.screening_expires);
      add('screening_expired', p.person_id, name(p), exp ? 'Ended ' + exp + '. Mentor access is view-only until it is renewed.' : 'No screening recorded. Mentor access is view-only until one is.');
    }
  });

  var g = input.guild;
  if (!g) return out;
  var byDiscord = {};
  input.people.forEach(function (p) { if (p.discord_user_id) byDiscord[String(p.discord_user_id)] = p; });
  var members = g.members.filter(function (m) { return !m.bot; });
  var screened = members.filter(function (m) { var p = byDiscord[m.id]; return p && isAdult(p) && screeningCurrent(p, now); });
  var isOwner = function (m) { return m.id === g.owner_id; };
  var adminAdults = screened.filter(function (m) { return isOwner(m) || dpHas_(discordBasePerms(g, m.roles), DPERM_ADMIN); });

  members.forEach(function (m) {
    var p = byDiscord[m.id], have = m.roles.map(function (id) { return input.managedRoles[id]; }).filter(Boolean);
    if (!p) return add('unknown_account', m.id, m.username, 'In the server' + (have.length ? ' with ' + have.join(' and ') : '') + ' but not linked to anyone on the roster.');
    if (p.type === 'student') {
      var perms = discordBasePerms(g, m.roles);
      if (isOwner(m) || dpHas_(perms, DPERM_ADMIN) || dpHas_(perms, DPERM_MANAGE_ROLES)) add('admin_safety', m.id, name(p), 'A student has ' + (isOwner(m) || dpHas_(perms, DPERM_ADMIN) ? 'Administrator' : 'Manage Roles') + '.');
    }
    var want = (input.desired[m.id] || { roles: [] }).roles, extra = have.filter(function (r) { return want.indexOf(r) < 0; });
    if (have.indexOf('Student') >= 0 && have.indexOf('Mentor') >= 0) add('role_conflict', m.id, name(p), 'Has both the Student and Mentor roles.');
    else if (extra.length) add('role_conflict', m.id, name(p), 'Has ' + extra.join(' and ') + ', which the roster does not support.');
  });
  if (adminAdults.length < 2) add('admin_safety', 'admins', 'Discord administrators', adminAdults.length + ' screened adult' + (adminAdults.length === 1 ? ' has' : 's have') + ' Administrator. At least 2 are needed.');

  // 0 text, 2 voice, 5 announcement, 13 stage, 15 forum, 16 media. Categories and threads follow these.
  if (input.studentRoleId) g.channels.filter(function (c) { return [0, 2, 5, 13, 15, 16].indexOf(c.type) >= 0; }).forEach(function (c) {
    if (!discordCanView(g, c, '', [input.studentRoleId])) return;
    var n = screened.filter(function (m) { return discordCanView(g, c, m.id, m.roles); }).length;
    if (n < 2) add('channel_coverage', c.id, '#' + c.name, 'Students can see it, but only ' + n + ' screened adult' + (n === 1 ? '' : 's') + ' can.');
  });
  return out;
}

// Compare with what is already recorded. rows: Findings rows. discordRead: false when Discord could not be read, so its
// findings are left as they are. Returns {add: [finding], seen: [{id, details}], close: [row]}.
// Acknowledged findings stay quiet while the condition lasts. One marked resolved comes back if it is still true.
function planFindings(rows, current, discordRead) {
  var key = function (f) { return f.kind + '|' + f.subject_key; };
  var now = {}, live = {}, out = { add: [], seen: [], close: [] };
  current.forEach(function (f) { now[key(f)] = f; });
  rows.forEach(function (r) {
    if (r.status !== 'open' && r.status !== 'acknowledged') return;
    if (!now[key(r)] && !discordRead && FINDING_DISCORD_KINDS.indexOf(r.kind) >= 0) return;
    if (now[key(r)] && !live[key(r)]) { live[key(r)] = true; out.seen.push({ id: r.finding_id, details: now[key(r)].details }); } else out.close.push(r);
  });
  Object.keys(now).forEach(function (k) { if (!live[k]) out.add.push(now[k]); });
  return out;
}

// One Discord post per kind, at most 15 findings each, so a first sweep does not flood the channel.
function groupFindings(findings) {
  var by = {}, out = [];
  findings.forEach(function (f) { (by[f.kind] = by[f.kind] || []).push(f); });
  Object.keys(by).forEach(function (k) { for (var i = 0; i < by[k].length; i += 15) out.push(by[k].slice(i, i + 15)); });
  return out;
}

// The post for a group, drawn again whenever one of its findings closes. Text from Discord names is made harmless.
function findingMessage(rows, appUrl) {
  var clean = function (s) { return String(s || '').replace(/[`*_~|<>@]/g, '').slice(0, 120); };
  var open = rows.filter(function (r) { return r.status === 'open' || r.status === 'acknowledged'; }).length;
  var lines = rows.map(function (r) {
    var line = clean(r.subject_label) + ': ' + clean(r.details);
    if (r.status === 'open') return '- ' + line;
    return r.status === 'acknowledged' ? '- ' + line + ' (acknowledged)' : '- ~~' + line + '~~ ' + (r.status === 'auto_closed' ? 'cleared' : 'resolved');
  });
  return { content: '**' + (FINDING_LABELS[rows[0].kind] || rows[0].kind) + '**' + (open ? '' : ' (all closed)') + '\n' + lines.join('\n').slice(0, 1700) + '\n' + appUrl + '#compliance', allowed_mentions: { parse: [] } };
}

if (typeof module !== 'undefined') module.exports = { FINDING_LABELS, discordBasePerms, discordCanView, complianceFindings, planFindings, groupFindings, findingMessage };
