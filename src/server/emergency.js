// Emergency cards (CLAUDE.md sections 7, 9, 15). Managers always; chaperones only inside their window.
// Every view and every print writes an AccessLog row in the Restricted Sheet. Nothing restricted is logged
// to the console, emailed or cached.

function em_require_(sessionId) {
  var access = auth_require(sessionId);
  if (!canViewEmergencyCard(access)) throw new Error('FORBIDDEN');
  return access;
}

function em_cards_(personIds) {
  var season = mem_season_();
  var want = {};
  personIds.forEach(function (id) { want[id] = true; });
  var mine = function (r) { return want[r.person_id]; };
  var index = function (rows) { var o = {}; rows.forEach(function (r) { o[r.person_id] = r; }); return o; };
  var people = {};
  db_all('People').forEach(function (p) { people[p.person_id] = p; });
  var households = index([]); db_all('Households').forEach(function (h) { households[h.household_id] = h; });
  var emergency = index(db_where('Emergency', mine));
  var insurance = index(db_where('Insurance', mine));
  var consent = index(db_where('Consent', function (r) { return mine(r) && String(r.season) === season; }));
  var now = new Date();
  return personIds.map(function (id) {
    var p = people[id];
    if (!p || p.type !== 'student') throw new Error('USER: That is not a student on the roster.');
    var h = households[p.household_id] || {};
    var guardians = [h.primary_guardian_id, h.secondary_guardian_id].map(function (g) { return people[g]; }).filter(Boolean);
    return emergencyCard(p, guardians, emergency[id] || null, insurance[id] || null, consent[id] || null, season, now);
  });
}

function em_log_(viewer, personIds, action) {
  var now = new Date();
  db_insertMany('AccessLog', personIds.map(function (id) { return { timestamp: now, viewer_email: viewer, person_id: id, action: action }; }), viewer);
}

// One student's card. action: 'view' (default) or 'print'.
function api_emergencyCard(sessionId, personId, action) {
  return api_wrap_(function () {
    var access = em_require_(sessionId);
    var card = em_cards_([String(personId)])[0];
    db_withLock(function () { em_log_(access.email, [card.person_id], action === 'print' ? 'print' : 'view'); });
    return card;
  });
}

// Every active student's card, for printing a full set. Logs one 'print' row per student.
function api_emergencyCardsAll(sessionId) {
  return api_wrap_(function () {
    var access = em_require_(sessionId);
    var ids = db_where('People', function (p) { return p.type === 'student' && p.status === 'active'; })
      .sort(function (a, b) { return String(a.last).localeCompare(String(b.last)) || String(a.first).localeCompare(String(b.first)); })
      .map(function (p) { return p.person_id; });
    var cards = em_cards_(ids);
    db_withLock(function () { em_log_(access.email, ids, 'print'); });
    return cards;
  });
}

// Students for the card picker (names only; no restricted data).
function api_emergencyList(sessionId) {
  return api_wrap_(function () {
    em_require_(sessionId);
    return db_where('People', function (p) { return p.type === 'student' && p.status === 'active'; }).map(function (p) {
      return { person_id: p.person_id, name: mem_name_(p).trim() };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  });
}
