// Team access: managers see and edit the Roles tab from the web app (CLAUDE.md section 7).
// Every change writes a RoleChanges row and goes through db (so it is audited).

function api_rolesList(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var people = {};
    db_all('People').forEach(function (p) { people[p.person_id] = p; });
    return db_all('Roles').filter(function (r) { return String(r.roles || '').trim(); }).map(function (r) {
      var p = people[r.person_id];
      return { email: r.email, roles: r.roles, name: p ? ((p.preferred_name || p.first) + ' ' + p.last) : '' };
    }).sort(function (a, b) { return String(a.email).localeCompare(String(b.email)); });
  });
}

function api_rolesSet(sessionId, email, roles) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    if (access.mentorViewOnly) throw new Error('FORBIDDEN');
    return db_withLock(function () {
      var plan = planRoleChange(db_all('Roles'), { email: email, roles: roles }, access);
      if (!plan.ok) throw new Error('USER: ' + plan.error);
      if (!plan.changed) return { email: plan.email, roles: plan.roles, changed: false };
      var personId = '';
      if (plan.isNew) {
        var match = db_where('People', function (p) {
          return String(p.team_email).toLowerCase() === plan.email || String(p.personal_email).toLowerCase() === plan.email;
        })[0];
        personId = match ? match.person_id : '';
        db_insert('Roles', { email: plan.email, person_id: personId, roles: plan.roles }, access.email);
      } else {
        var row = db_where('Roles', function (r) { return String(r.email).toLowerCase() === plan.email; })[0];
        personId = row.person_id || '';
        db_updateRow_('Roles', row, { roles: plan.roles }, access.email);
      }
      db_insert('RoleChanges', { person_id: personId, system: 'roles_tab', from: plan.from, to: plan.roles, actor: access.email, at: new Date() }, access.email);
      return { email: plan.email, roles: plan.roles, changed: true };
    });
  });
}
