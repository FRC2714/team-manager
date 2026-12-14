// Roster table (mentors and managers): one row per active student, one value per column with everything non-restricted
// that the team uses day to day. Restricted data (medical, dietary, insurance) never appears here.

// people: all People rows. accounts: Accounts rows. households: Households rows. season: number.
function rosterRows(people, accounts, households, season) {
  var byId = {};
  people.forEach(function (p) { byId[p.person_id] = p; });
  var handles = {};
  accounts.forEach(function (a) {
    if (a.status === 'removed') return;
    (handles[a.person_id] = handles[a.person_id] || {})[a.service] = a.handle;
  });
  var hh = {};
  households.forEach(function (h) { hh[h.household_id] = h; });
  function name(p) { return ((String(p.preferred_name || '').trim() || p.first || '') + ' ' + (p.last || '')).trim(); }
  return people.filter(function (p) { return p.type === 'student' && p.status === 'active'; }).map(function (p) {
    var h = hh[p.household_id] || {};
    var guardians = [h.primary_guardian_id, h.secondary_guardian_id].map(function (id) { return byId[id]; }).filter(Boolean);
    var acc = handles[p.person_id] || {};
    var g1 = guardians[0] || {}, g2 = guardians[1] || {};
    return {
      person_id: p.person_id, name: name(p), first: p.first || '', last: p.last || '', preferred_name: p.preferred_name || '', grade: gradeFor(p.grad_year, season), grad_year: p.grad_year || '',
      years_on_team: yearsOnTeam(p.first_season, season), school: p.school || '', school_district: p.school_district || '',
      subteam: p.subteam || '', subteam_interest: p.subteam_interest || '', leadership_interest: p.leadership_interest || '',
      prior_robotics: p.prior_robotics || '', shirt_size: p.shirt_size || '', team_email: p.team_email || '',
      personal_email: p.personal_email || '', phone: p.phone || '', discord: acc.discord || '', github: acc.github || '',
      g1_first: g1.first || '', g1_last: g1.last || '', g1_email: g1.personal_email || '', g1_phone: g1.phone || '',
      g2_first: g2.first || '', g2_last: g2.last || '', g2_email: g2.personal_email || '', g2_phone: g2.phone || ''
    };
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

// Shirt sizes in order, with counts, for ordering team shirts. Blank sizes count as "Not given".
function shirtCounts(rows, sizes) {
  var c = {};
  rows.forEach(function (r) { var s = r.shirt_size || 'Not given'; c[s] = (c[s] || 0) + 1; });
  var order = sizes.concat(Object.keys(c).filter(function (s) { return sizes.indexOf(s) < 0; }).sort());
  return order.filter(function (s) { return c[s]; }).map(function (s) { return { size: s, count: c[s] }; });
}

if (typeof module !== 'undefined') module.exports = { rosterRows, shirtCounts };
