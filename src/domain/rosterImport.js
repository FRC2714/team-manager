// Roster import: turns the team application form's responses (pasted as CSV) into People, Households,
// Accounts and Emergency rows. Pure: the server passes existing rows and applies the returned ops
// with the same applier registration uses. Re-running is safe: people already on file are skipped.
//
// Columns used (by header name, extra columns are ignored):
//   Student First Name, Student Last Name, Discord Name, Team2714.com Email Address, Student Email Address,
//   Student Phone Number, Parent/Guardian 1 Name|Email|Phone Number, Parent/Guardian 2 Name|Email|Phone Number,
//   Dietary Restrictions/Preferences, T-Shirt Size, School, Current Grade

var ROSTER_COLS = {
  first: 'Student First Name', last: 'Student Last Name', discord: 'Discord Name',
  team_email: 'Team2714.com Email Address', personal_email: 'Student Email Address', phone: 'Student Phone Number',
  g1_name: 'Parent/Guardian 1 Name', g1_email: 'Parent/Guardian 1 Email', g1_phone: 'Parent/Guardian 1 Phone Number',
  g2_name: 'Parent/Guardian 2 Name', g2_email: 'Parent/Guardian 2 Email', g2_phone: 'Parent/Guardian 2 Phone Number',
  dietary: 'Dietary Restrictions/Preferences', shirt: 'T-Shirt Size', school: 'School', grade: 'Current Grade',
  district: 'School District', prior: 'Have you participated in a robotics team before? If so, which one(s)?',
  leadership: 'Would you like to be considered for a leadership role?',
  pref_design: 'Rate your preference for the following subteams: [Design]', pref_electrical: 'Rate your preference for the following subteams: [Electrical]',
  pref_fabrication: 'Rate your preference for the following subteams: [Fabrication]', pref_programming: 'Rate your preference for the following subteams: [Programming]',
  pref_strategy: 'Rate your preference for the following subteams: [Strategy]'
};
var ROSTER_SUBTEAMS = ['Design', 'Electrical', 'Fabrication', 'Programming', 'Strategy'];

// "Programming (strong), Design (some)": strong first, then some, "No Interest" left out.
function rosterSubteamInterest(r) {
  var strong = [], some = [];
  ROSTER_SUBTEAMS.forEach(function (t) {
    var v = String(r['pref_' + t.toLowerCase()] || '').toLowerCase();
    if (v.indexOf('strong') >= 0) strong.push(t + ' (strong)'); else if (v.indexOf('some') >= 0) some.push(t + ' (some)');
  });
  return strong.concat(some).join(', ');
}

// Short application answers kept on People. "No" and "None" mean nothing to record.
function rosterAppFields(r) {
  var no = /^(no|none|n\/?a|nope)\.?$/i;
  return {
    school_district: r.district || '',
    subteam_interest: rosterSubteamInterest(r),
    leadership_interest: no.test(r.leadership || '') ? '' : (r.leadership || ''),
    prior_robotics: no.test(r.prior || '') ? '' : (r.prior || '')
  };
}

// RFC 4180 style: commas, double quotes, "" escapes, newlines inside quotes. Also accepts tabs (pasted from a sheet).
function parseCsv(text) {
  var s = String(text || '').replace(/\r\n?/g, '\n');
  var firstLine = s.split('\n')[0] || '';
  var sep = firstLine.indexOf('\t') >= 0 && firstLine.indexOf(',') < 0 ? '\t' : ',';
  var rows = [], row = [], field = '', inQ = false;
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (inQ) {
      if (c === '"') { if (s.charAt(i + 1) === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"' && field === '') inQ = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
}

// Table (first row = headers) -> records keyed by our short names. Missing required headers throw.
function rosterRecords(table) {
  if (!table.length) return [];
  var headers = table[0].map(function (h) { return String(h).trim(); });
  var idx = {};
  Object.keys(ROSTER_COLS).forEach(function (k) { idx[k] = headers.indexOf(ROSTER_COLS[k]); });
  var missing = ['first', 'last', 'g1_email'].filter(function (k) { return idx[k] < 0; });
  if (missing.length) throw new Error('USER: Missing column: ' + missing.map(function (k) { return ROSTER_COLS[k]; }).join(', '));
  return table.slice(1).map(function (r, n) {
    var o = { row: n + 2 };
    Object.keys(idx).forEach(function (k) { o[k] = idx[k] >= 0 ? String(r[idx[k]] == null ? '' : r[idx[k]]).trim() : ''; });
    return o;
  });
}

function rosterPhone(v) {
  var d = String(v || '').replace(/\.0+$/, '').replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
  return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(v || '').trim();
}

function rosterEmail(v) {
  var e = String(v || '').trim().toLowerCase();
  return /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e) ? e : '';
}

function rosterShirt(v) {
  var s = String(v || '').trim().toUpperCase().replace(/^XXL$/, '2XL').replace(/^XXXL$/, '3XL');
  return s;
}

// "None", "N/A", "no" and the like mean nothing to record.
function rosterDietary(v) {
  var s = String(v || '').trim();
  return /^(none|n\/?a|no|nope|nothing|-+|\.)\.?$/i.test(s) ? '' : s;
}

// Season 2027 is the 2026-27 school year, so a senior (grade 12) graduates in 2027.
function rosterGradYear(grade, season) {
  var g = parseInt(String(grade || '').replace(/\.0+$/, ''), 10);
  return isNaN(g) ? '' : Number(season) + (12 - g);
}

function rosterSplitName(name) {
  var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  // Keep suffixes with the last name: "Eric Miller II" -> Eric / Miller II.
  if (parts.length > 2 && /^(jr|sr|ii|iii|iv|v)\.?$/i.test(parts[parts.length - 1])) {
    return { first: parts.slice(0, -2).join(' '), last: parts.slice(-2).join(' ') };
  }
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}

// existing: {people, households}. ctx: {season, groups: {students, parents}}.
// Returns {ops, counts: {households, guardians, students, skipped}, warnings: [row-number messages, no personal data]}.
function planRosterImport(records, existing, ctx) {
  var people = existing.people || [], households = existing.households || [];
  var ops = [], warnings = [];
  var counts = { households: 0, guardians: 0, students: 0, skipped: 0, updated: 0 };

  var byEmail = {};
  people.forEach(function (p) {
    [p.team_email, p.personal_email].forEach(function (e) { e = rosterEmail(e); if (e) byEmail[e] = p; });
  });
  var hhByEmail = {};
  households.forEach(function (h) { parseList(h.signin_emails).forEach(function (e) { hhByEmail[e] = h.household_id; }); });

  // Keep usable records; skip students already on file.
  var recs = [];
  records.forEach(function (r) {
    if (!r.first || !r.last) { warnings.push('Row ' + r.row + ': no student name, skipped.'); return; }
    var g1 = rosterEmail(r.g1_email);
    if (!g1) { warnings.push('Row ' + r.row + ': no valid Parent/Guardian 1 email, skipped.'); return; }
    var known = byEmail[rosterEmail(r.team_email)] || byEmail[rosterEmail(r.personal_email)];
    if (known) {
      // Already on file: fill only fields that are still blank, never overwrite.
      var app = rosterAppFields(r), patch = {};
      if (!known.grad_year && r.grade) app.grad_year = rosterGradYear(r.grade, ctx.season);
      Object.keys(app).forEach(function (k) { if (app[k] !== '' && String(known[k] == null ? '' : known[k]) === '') patch[k] = app[k]; });
      if (Object.keys(patch).length) { ops.push({ tab: 'People', op: 'update', match: { person_id: known.person_id }, patch: patch }); counts.updated++; }
      counts.skipped++;
      return;
    }
    if (r.team_email && !rosterEmail(r.team_email)) warnings.push('Row ' + r.row + ': team email is not a valid address, left blank.');
    recs.push(r);
  });

  // Siblings share a household when any guardian email matches.
  var parent = recs.map(function (_, i) { return i; });
  function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
  var firstByEmail = {};
  recs.forEach(function (r, i) {
    [rosterEmail(r.g1_email), rosterEmail(r.g2_email)].filter(Boolean).forEach(function (e) {
      if (firstByEmail[e] === undefined) firstByEmail[e] = i; else parent[find(i)] = find(firstByEmail[e]);
    });
  });
  var groups = {};
  recs.forEach(function (r, i) { var k = find(i); (groups[k] = groups[k] || []).push(r); });

  var gn = 0, sn = 0;
  Object.keys(groups).forEach(function (k) {
    var kids = groups[k];
    var hn = gn++;
    // Guardians in order of first appearance, deduped by email.
    var guardians = [], seen = {};
    kids.forEach(function (r) {
      var own = [rosterEmail(r.team_email), rosterEmail(r.personal_email)];
      [[r.g1_name, r.g1_email, r.g1_phone], [r.g2_name, r.g2_email, r.g2_phone]].forEach(function (g, gi) {
        var e = rosterEmail(g[1]);
        if (e && own.indexOf(e) >= 0) { warnings.push('Row ' + r.row + ': Parent/Guardian ' + (gi + 1) + ' email is the student\'s own email, so that guardian was not given a login.'); return; }
        if (!e || seen[e]) return;
        seen[e] = true;
        guardians.push({ name: g[0], email: e, phone: rosterPhone(g[2]) });
      });
    });
    var emails = guardians.map(function (g) { return g.email; });
    var hid = emails.map(function (e) { return hhByEmail[e]; }).filter(Boolean)[0];
    if (hid) {
      var cur = households.filter(function (h) { return h.household_id === hid; })[0];
      var merged = parseList(cur.signin_emails);
      emails.forEach(function (e) { if (merged.indexOf(e) < 0) merged.push(e); });
      ops.push({ tab: 'Households', op: 'update', match: { household_id: hid }, patch: { signin_emails: merged.join(', ') } });
    } else {
      hid = '$H' + hn;
      ops.push({ tab: 'Households', op: 'insert', ref: hid, row: { signin_emails: emails.join(', ') } });
      counts.households++;
    }

    var gids = guardians.map(function (g, j) {
      var hit = byEmail[g.email];
      if (hit) return hit.person_id;
      var nm = rosterSplitName(g.name);
      var ref = '$G' + hn + '_' + j;
      ops.push({ tab: 'People', op: 'insert', ref: ref, row: {
        type: 'parent', status: 'active', first: nm.first, last: nm.last, personal_email: g.email, phone: g.phone, household_id: hid
      } });
      counts.guardians++;
      return ref;
    });
    var grp = ctx.groups || {};
    gids.forEach(function (gid) {
      if (grp.parents) ops.push({ tab: 'Provisioning', op: 'insert', row: { person_id: gid, service: 'workspace', action: 'add_group', target: grp.parents, reason: 'roster import ' + ctx.season, status: 'pending' } });
    });
    ops.push({ tab: 'Households', op: 'update', match: { household_id: hid }, patch: {
      primary_guardian_id: gids[0] || '', secondary_guardian_id: gids[1] || '', payment_contact_id: gids[0] || ''
    } });

    kids.forEach(function (r) {
      var sid = '$S' + (sn++);
      var team = rosterEmail(r.team_email);
      ops.push({ tab: 'People', op: 'insert', ref: sid, row: Object.assign({
        type: 'student', status: 'active', first: r.first, last: r.last, team_email: team,
        personal_email: rosterEmail(r.personal_email), phone: rosterPhone(r.phone),
        grad_year: rosterGradYear(r.grade, ctx.season), school: r.school, shirt_size: rosterShirt(r.shirt), household_id: hid
      }, rosterAppFields(r)) });
      counts.students++;
      if (team) ops.push({ tab: 'Accounts', op: 'insert', row: { person_id: sid, service: 'workspace', handle: team, status: 'active' } });
      if (!team) ops.push({ tab: 'Provisioning', op: 'insert', row: { person_id: sid, service: 'workspace', action: 'create_user', target: '', reason: 'roster import ' + ctx.season, status: 'pending' } });
      if (grp.students) ops.push({ tab: 'Provisioning', op: 'insert', row: { person_id: sid, service: 'workspace', action: 'add_group', target: grp.students, reason: 'roster import ' + ctx.season, status: 'pending' } });
      if (r.discord) ops.push({ tab: 'Accounts', op: 'insert', row: { person_id: sid, service: 'discord', handle: r.discord, status: 'requested' } });
      ops.push({ tab: 'Emergency', op: 'insert', row: {
        person_id: sid,
        contact1_name: r.g1_name, contact1_relation: r.g1_name ? 'Parent/Guardian' : '', contact1_phone: rosterPhone(r.g1_phone),
        contact2_name: r.g2_name, contact2_relation: r.g2_name ? 'Parent/Guardian' : '', contact2_phone: rosterPhone(r.g2_phone),
        allergies: rosterDietary(r.dietary)
      } });
    });
  });

  return { ops: ops, counts: counts, warnings: warnings };
}

if (typeof module !== 'undefined') module.exports = { ROSTER_COLS, rosterSubteamInterest, rosterAppFields, parseCsv, rosterRecords, rosterPhone, rosterShirt, rosterDietary, rosterGradYear, rosterSplitName, planRosterImport };
