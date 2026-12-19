// Team access: managers see and edit the Roles tab from the web app (CLAUDE.md section 7).
// Every change writes a RoleChanges row and goes through db (so it is audited).

function api_rolesList(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var people = {};
    db_all('People').forEach(function (p) { people[p.person_id] = p; });
    return db_all('Roles').filter(function (r) { return String(r.roles || '').trim(); }).map(function (r) {
      var p = people[r.person_id];
      if (!p) p = db_where('People', function (x) { var e = String(r.email).toLowerCase(); return String(x.team_email).toLowerCase() === e || String(x.personal_email).toLowerCase() === e; })[0];
      return { email: r.email, roles: r.roles, name: p ? ((p.preferred_name || p.first) + ' ' + p.last) : '', onRoster: !!p, person_id: p ? p.person_id : '' };
    }).sort(function (a, b) { return String(a.email).localeCompare(String(b.email)); });
  });
}

// person: optional {first, last} to put an adult on the roster (People) when they are not on it yet.
// Managers keep this page even when their own mentor screening is not on record, so nobody locks themselves out.
function api_rolesSet(sessionId, email, roles, person) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    return db_withLock(function () {
      var plan = planRoleChange(db_all('Roles'), { email: email, roles: roles }, access);
      if (!plan.ok) throw new Error('USER: ' + plan.error);
      var row = plan.isNew ? null : db_where('Roles', function (r) { return String(r.email).toLowerCase() === plan.email; })[0];
      var roster = planRosterAdult({ email: plan.email, roles: plan.roles, first: person && person.first, last: person && person.last, personId: row && row.person_id }, db_all('People'), AUTH_TEAM_DOMAIN);
      if (roster.error) throw new Error('USER: ' + roster.error);
      var personId = (row && row.person_id) || roster.link || '';
      var added = false;
      if (roster.create) { personId = db_insert('People', roster.create, access.email).person_id; added = true; }
      if (!plan.changed && !added && !(row && personId && !row.person_id)) return { email: plan.email, roles: plan.roles, changed: false };
      if (plan.isNew) db_insert('Roles', { email: plan.email, person_id: personId, roles: plan.roles }, access.email);
      else db_updateRow_('Roles', row, { roles: plan.roles, person_id: personId }, access.email);
      if (!plan.changed) return { email: plan.email, roles: plan.roles, changed: true, added: added };
      db_insert('RoleChanges', { person_id: personId, system: 'roles_tab', from: plan.from, to: plan.roles, actor: access.email, at: new Date() }, access.email);
      return { email: plan.email, roles: plan.roles, changed: true, added: added };
    });
  });
}
