// Sponsors and outreach hours (docs/partners.md). Mentors look at sponsors, managers edit them, staff log hours.

var SPONSOR_FIELDS_ = ['org', 'tier', 'amount', 'in_kind', 'thank_you_sent', 'logo_link', 'renewal_date', 'contact_name', 'contact_email', 'notes'];

function out_date_(o, events) { return toYmd(o.date) || (events[o.event_id] ? toYmd(eventTiming(events[o.event_id], TEAM_TZ).start) : '') || toYmd(o.created_at); }

// {person_id: hours} for this season.
function out_hours_() {
  var b = seasonBounds(mem_season_()), events = {}, out = {};
  db_all('Events').forEach(function (e) { events[e.event_id] = e; });
  db_all('Outreach').forEach(function (o) {
    var d = out_date_(o, events);
    if (d >= b.start && d < b.end) out[o.person_id] = Math.round(((out[o.person_id] || 0) + (Number(o.hours) || 0)) * 100) / 100;
  });
  return out;
}

function api_partners(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['mentor', 'manager', 'admin']), season = mem_season_(), b = seasonBounds(season), names = pur_names_(), events = {}, groups = {};
    db_all('Events').forEach(function (e) { events[e.event_id] = e; });
    db_all('Outreach').forEach(function (o) {
      var d = out_date_(o, events); if (d < b.start || d >= b.end) return;
      var k = [d, o.description, o.hours].join('|');
      var g = groups[k] = groups[k] || { date: d, description: o.description || (events[o.event_id] || {}).title || '', hours: Number(o.hours) || 0, people: [], ids: [] };
      g.people.push(names[o.person_id] || '?'); g.ids.push(o.outreach_id);
    });
    return {
      manager: isManager(access), canLog: isManager(access) || !access.mentorViewOnly, season: season, today: ymdOf(new Date(), TEAM_TZ),
      sponsors: db_all('Sponsors').map(function (s) {
        var o = { sponsor_id: s.sponsor_id }; SPONSOR_FIELDS_.forEach(function (f) { o[f] = s[f] == null ? '' : s[f]; });
        o.amount = money(s.amount); o.renewal_date = toYmd(s.renewal_date); o.thank_you_sent = toYmd(s.thank_you_sent) || (/^(true|yes)$/i.test(String(s.thank_you_sent)) ? 'yes' : '');
        return o;
      }).sort(function (a, b2) { return b2.amount - a.amount || String(a.org).localeCompare(String(b2.org)); }),
      // Managers: guardians whose employer may match donations or give grants (from registration).
      employers: isManager(access) ? db_where('People', function (p) {
        return p.type === 'parent' && p.status !== 'inactive' && ['match', 'grant', 'both', 'unsure'].indexOf(String(p.employer_gives)) >= 0;
      }).map(function (p) {
        return { name: staff_name_(p), email: p.personal_email || p.team_email || '', employer: p.employer || '', gives: String(p.employer_gives) };
      }).sort(function (a, b2) { return String(a.employer).localeCompare(String(b2.employer)) || a.name.localeCompare(b2.name); }) : [],
      activities: Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b2) { return b2.date.localeCompare(a.date); }),
      people: db_where('People', function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor'); }).map(function (p) { return { person_id: p.person_id, name: staff_name_(p), type: p.type }; })
        .sort(function (a, b2) { return (a.type === 'student' ? 0 : 1) - (b2.type === 'student' ? 0 : 1) || a.name.localeCompare(b2.name); })
    };
  });
}

function api_sponsorSave(sessionId, sponsorId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), row = {}, e = {};
    SPONSOR_FIELDS_.forEach(function (f) { row[f] = String(input && input[f] || '').trim().slice(0, 1000); });
    if (!row.org) e.org = 'Name the sponsor.';
    row.amount = row.amount ? Number(row.amount.replace(/[$,]/g, '')) : 0;
    if (!(row.amount >= 0)) e.amount = 'Enter 0 or more.';
    if (row.logo_link && !/^https:\/\//.test(row.logo_link)) e.logo_link = 'Paste a link that starts with https://';
    if (Object.keys(e).length) return { errors: e };
    db_withLock(function () { if (sponsorId) db_update('Sponsors', sponsorId, row, access.email); else db_insert('Sponsors', row, access.email); });
    return {};
  });
}

// One activity: the same hours for everyone ticked.
function api_outreachSave(sessionId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['mentor', 'manager', 'admin']), e = {}, i = input || {}, hours = Number(i.hours);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date || '')) e.date = 'Enter the date.';
    if (!String(i.description || '').trim()) e.description = 'Say what it was.';
    if (!(hours > 0 && hours <= 24)) e.hours = 'Enter hours, up to 24.';
    var ids = (i.person_ids || []).filter(function (id, n, a) { return a.indexOf(id) === n; });
    if (!ids.length) e.person_ids = 'Tick who took part.';
    if (Object.keys(e).length) return { errors: e };
    db_withLock(function () {
      var people = staff_peopleById_();
      if (ids.some(function (id) { return !people[id]; })) throw new Error('USER: Someone in that list is not on the roster.');
      db_insertMany('Outreach', ids.map(function (id) { return { person_id: id, hours: hours, description: String(i.description).trim().slice(0, 300), date: i.date }; }), access.email);
    });
    return { count: ids.length };
  });
}

function api_outreachRemove(sessionId, ids) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    db_withLock(function () { db_deleteWhere('Outreach', function (r) { return (ids || []).indexOf(r.outreach_id) >= 0; }, access.email); });
    return {};
  });
}
