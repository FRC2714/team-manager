// Members: family invites, registration, uploads, profile and readiness board (CLAUDE.md section 9).
// Rules live in src/domain (registrationRules, readinessRules, accessRules); this file loads rows,
// checks access, applies the planned writes and sends emails. Never log submitted values.

var MEM_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
var MEM_UPLOAD_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

function mem_season_() { return String(cfg_get('season')); }

// The link people get in emails and Discord. _config app_url (https://app.team2714.com/ once that site is
// live, docs/web-domain.md); blank = the production /exec URL. Never getService().getUrl(), which can be a dev link.
function mem_appUrl_() { return String(cfg_get('app_url', '') || WEBAPP_URL); }

function mem_name_(p) {
  return (String(p.preferred_name || '').trim() || p.first || '') + ' ' + (p.last || '');
}

// ---------- Loading ----------

// Everything regPlan/regPrefill need for one household. Restricted data comes back as presence flags
// and this season's Consent rows (used only for upsert matching, never returned to the client).
function mem_loadHousehold_(householdId) {
  var season = mem_season_();
  var household = householdId ? db_get('Households', householdId) : null;
  var people = household ? db_where('People', function (p) { return p.household_id === householdId; }) : [];
  var ids = {};
  people.forEach(function (p) { ids[p.person_id] = true; });
  var mine = function (r) { return ids[r.person_id]; };
  var restricted = {};
  people.forEach(function (p) { restricted[p.person_id] = { emergency: false, insurance: false }; });
  db_where('Emergency', mine).forEach(function (r) { restricted[r.person_id].emergency = true; });
  db_where('Insurance', mine).forEach(function (r) { restricted[r.person_id].insurance = true; });
  return {
    household: household,
    people: people,
    accounts: db_where('Accounts', mine),
    forms: db_where('Forms', function (r) { return mine(r) && String(r.season) === season; }),
    dues: db_where('Dues', function (r) { return mine(r) && String(r.season) === season; }),
    provisioning: db_where('Provisioning', mine),
    consent: db_where('Consent', function (r) { return mine(r) && String(r.season) === season; }),
    restricted: restricted
  };
}

function mem_regContext_(actorEmail) {
  return {
    season: mem_season_(),
    now: new Date(),
    actorEmail: actorEmail,
    duesAmount: Number(cfg_get('dues_amount', 0)),
    versions: {
      registration: String(cfg_get('registration_version', '')),
      handbook: String(cfg_get('handbook_version', '')),
      code_of_conduct: String(cfg_get('code_of_conduct_version', '')),
      media_release: String(cfg_get('media_release_version', ''))
    },
    groups: { students: String(cfg_get('group_students', '')), parents: String(cfg_get('group_parents', '')) }
  };
}

// ---------- Invites (managers) ----------

function api_inviteFamily(sessionId, email) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['manager', 'admin']);
    email = String(email || '').trim().toLowerCase();
    if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) throw new Error('USER: Enter a valid Google account email.');
    var hh = db_withLock(function () {
      var taken = db_all('Households').some(function (h) { return parseList(h.signin_emails).indexOf(email) >= 0; });
      if (taken) throw new Error('USER: That email is already on a family record.');
      return db_insert('Households', { signin_emails: email }, access.email);
    });
    mail_send_(email, 'BBQ Robotics (FRC 2714): please register your family', {
      title: 'Welcome to FRC Team 2714!',
      intro: 'Please register your family for the ' + mem_season_() + ' season. One form covers all of your students and takes about 15 minutes.',
      blocks: [{ heading: 'Before you start', list: [
        'Sign in with this Google account: ' + email,
        'Have your insurance card handy (you will upload a photo of each side)',
        'Know your emergency contacts and any allergies or medications'
      ] }],
      button: { label: 'Register your family', path: '#register' },
      note: mem_appUrl_() ? '' : 'A team manager will send you the link.'
    });
    return { household_id: hh.household_id };
  });
}

// Households that were invited but have not registered anyone yet.
function api_pendingInvites(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var withPeople = {};
    db_all('People').forEach(function (p) { if (p.household_id) withPeople[p.household_id] = true; });
    return db_all('Households').filter(function (h) { return !withPeople[h.household_id]; })
      .map(function (h) { return { household_id: h.household_id, signin_emails: h.signin_emails, invited_at: h.created_at ? new Date(h.created_at).toISOString() : '' }; });
  });
}

// ---------- Registration ----------

function api_registrationGet(sessionId, householdId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var hid = householdId || access.householdIds[0] || access.ownHouseholdId || '';
    if (!canRegisterHousehold(access, hid)) throw new Error('FORBIDDEN');
    var existing = mem_loadHousehold_(hid);
    if (hid && !existing.household) throw new Error('USER: That family record was not found.');
    var prefill = existing.household ? regPrefill(existing) : null;
    if (prefill && !prefill.guardians.length && !isManager(access)) {
      // Invited family registering for the first time: start with the signed-in guardian's email.
      prefill.guardians = [{ first: '', last: '', personal_email: access.email, phone: '', can_drive: false }];
    }
    return {
      prefill: prefill,
      season: mem_season_(),
      duesAmount: Number(cfg_get('dues_amount', 0)),
      subteams: parseConfigList_(cfg_get('subteams', '')),
      shirtSizes: REG_SHIRT_SIZES,
      employerGives: REG_EMPLOYER_GIVES,
      gradeOptions: gradeOptions(mem_season_()),
      firstSeasonOptions: firstSeasonOptions(mem_season_()),
      handbookUrl: String(cfg_get('handbook_url', '')),
      firstJoinUrl: String(cfg_get('first_join_url', '')),
      zelleTag: String(cfg_get('zelle_tag', '')),
      payWays: mem_payWays_(0, ''),
      codeOfConductUrl: String(cfg_get('code_of_conduct_url', '')),
      registrationDue: String(cfg_get('registration_due', ''))
    };
  });
}

function parseConfigList_(s) {
  return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

// Saves one file for a household's registration. Returns {link}.
// kind: photo | insurance_front | insurance_back. Insurance cards go in their own folder.
function api_uploadRegistrationFile(sessionId, householdId, kind, dataUrl) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    if (!canRegisterHousehold(access, householdId)) throw new Error('FORBIDDEN');
    var m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!m || !MEM_UPLOAD_TYPES[m[1].toLowerCase()]) throw new Error('USER: Upload a JPG, PNG or PDF.');
    var bytes = Utilities.base64Decode(m[2]);
    if (bytes.length > MEM_UPLOAD_MAX_BYTES) throw new Error('USER: That file is too large (5 MB max).');
    var folderKey = kind === 'photo' ? 'FOLDER_UPLOADS' : (kind === 'insurance_front' || kind === 'insurance_back') ? 'FOLDER_INSURANCE_CARDS' : '';
    if (!folderKey) throw new Error('USER: Unknown upload type.');
    var name = (householdId || 'new') + '-' + kind + '-' + Utilities.formatDate(new Date(), 'America/Chicago', 'yyyyMMdd-HHmmss') + '.' + MEM_UPLOAD_TYPES[m[1].toLowerCase()];
    var file = DriveApp.getFolderById(cfg_secret(folderKey)).createFile(Utilities.newBlob(bytes, m[1].toLowerCase(), name));
    return { link: file.getUrl() };
  });
}

function api_registrationSubmit(sessionId, payload) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var hid = payload && payload.household && payload.household.household_id || '';
    if (!canRegisterHousehold(access, hid)) throw new Error('FORBIDDEN');
    var ctx = mem_regContext_(access.email);
    var errors = regValidate(payload, ctx);
    if (errors.length) return { saved: false, errors: errors };

    var result = db_withLock(function () {
      var existing = mem_loadHousehold_(hid);
      if (hid && !existing.household) throw new Error('USER: That family record was not found.');
      var plan;
      try { plan = regPlan(payload, existing, ctx); }
      catch (e) { if (/^UNKNOWN_PERSON/.test(e.message)) throw new Error('USER: This form is out of date. Reload the page and try again.'); throw e; }
      var refs = mem_applyOps_(plan.ops, access.email);
      return {
        householdId: regResolveRefs(plan.householdId, refs),
        studentIds: regResolveRefs(plan.studentIds, refs),
        guardianIds: regResolveRefs(plan.guardianIds, refs)
      };
    });

    try { mem_sendConfirmation_(result); } catch (e) { console.error('Confirmation email failed: ' + e.message); }
    return { saved: true, householdId: result.householdId, studentIds: result.studentIds };
  });
}

// Managers: save names, emails, phones and student details on a family already on file, without the full
// registration check (for example to fix a guardian's Google email). No forms, consent, dues or emails sent.
function api_registrationSave(sessionId, payload) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    if (!isManager(access)) throw new Error('FORBIDDEN');
    var hid = payload && payload.household && payload.household.household_id || '';
    if (!hid) throw new Error('USER: Save works on a family already on file. Use Submit for a new family.');
    return db_withLock(function () {
      var household = db_get('Households', hid);
      if (!household) throw new Error('USER: That family record was not found.');
      var plan = regPlanContacts(payload, { household: household, people: db_where('People', function (x) { return x.household_id === hid || x.type === 'parent'; }) });
      if (plan.errors.length) return { saved: false, errors: plan.errors };
      mem_applyOps_(plan.ops, access.email);
      return { saved: true, changed: plan.ops.length, skipped: plan.skipped };
    });
  });
}

// Applies planned ops in order, mapping refs ($S0) to the IDs that inserts assign.
function mem_applyOps_(ops, actor) {
  var refs = {};
  ops.forEach(function (op0) {
    var op = regResolveRefs({ tab: op0.tab, op: op0.op, row: op0.row, match: op0.match, patch: op0.patch }, refs);
    if (op.op === 'insert') {
      var row = db_insert(op.tab, op.row, actor);
      if (op0.ref) refs[op0.ref] = row[SCHEMA_TABLES[op.tab].cols[0]];
    } else {
      db_updateWhere(op.tab, op.match, op.patch, actor);
    }
  });
  return refs;
}

function mem_sendConfirmation_(result) {
  var hh = db_get('Households', result.householdId);
  var to = parseList(hh && hh.signin_emails);
  if (!to.length) return;
  var groups = result.studentIds.map(function (sid) {
    var p = db_get('People', sid);
    var items = mem_readinessFor_(p, mem_readinessData_([sid]));
    var gaps = items.filter(function (i) { return !i.ok; }).map(function (i) { return i.label + (i.detail ? ' (' + i.detail + ')' : ''); });
    return { name: mem_name_(p).trim(), items: gaps, done: 'All done' };
  });
  mail_send_(to, 'BBQ Robotics (FRC 2714): registration received', {
    title: 'Registration received',
    intro: 'Thanks! We received your registration for the ' + mem_season_() + ' season.',
    blocks: [
      { heading: 'Still to do', groups: groups },
      { heading: 'Next steps', list: mem_nextSteps_() },
      { text: 'A manager sets up new team accounts within a few days.' }
    ],
    button: { label: 'See your checklist', path: '#profile' }
  });
}

// Ways to pay dues (Zelle, PayPal) from the settings. amount 0 leaves the PayPal amount for the family to type.
function mem_payWays_(amount, note) {
  return duesPayWays({ zelle: cfg_get('zelle_tag', ''), paypal: cfg_get('paypal_email', ''), amount: amount, note: note });
}

function mem_nextSteps_() {
  var out = [], join = String(cfg_get('first_join_url', '')), pay = duesPayText(mem_payWays_(0, ''));
  if (join) out.push('Register each student on the FIRST dashboard and join Team 2714: ' + join);
  if (pay) out.push(pay);
  out.push('Connect Discord from your checklist in the team app. It adds you to the team server.');
  return out;
}

// ---------- Readiness ----------

// Loads what studentReadiness needs for a set of people, in bulk. Restricted rows become flags.
// Who has the restricted items done, as yes/no only (what the readiness board shows). This is the only thing
// taken from the Restricted Sheet that is ever cached; the medical and insurance details never are.
function mem_restrictedDone_(season) {
  var now = new Date();
  return tcache_derived_('ready', ['Emergency', 'Insurance', 'Consent'], season + ',' + ymdOf(now, TEAM_TZ), function () {
    var flags = function (tab) {
      var out = {};
      db_all(tab).forEach(function (r) { out[r.person_id] = true; });
      return out;
    };
    var consent = {};
    db_where('Consent', function (r) { return String(r.season) === season; }).forEach(function (r) { consent[r.person_id] = readinessConsent(r, now); });
    return { emergency: flags('Emergency'), insurance: flags('Insurance'), consent: consent };
  });
}

function mem_readinessData_(personIds) {
  var season = mem_season_();
  var want = {};
  personIds.forEach(function (id) { want[id] = true; });
  var mine = function (r) { return want[r.person_id]; };
  var group = function (rows) {
    var out = {};
    rows.forEach(function (r) { (out[r.person_id] = out[r.person_id] || []).push(r); });
    return out;
  };
  var priv = mem_restrictedDone_(season);
  var dues = {};
  db_where('Dues', function (r) { return mine(r) && String(r.season) === season; }).forEach(function (r) { dues[r.person_id] = r; });
  return {
    season: season, now: new Date(),
    forms: group(db_where('Forms', mine)), accounts: group(db_where('Accounts', mine)),
    emergency: priv.emergency, insurance: priv.insurance, consent: priv.consent, dues: dues
  };
}

function mem_readinessFor_(person, data) {
  var id = person.person_id;
  return studentReadiness({
    person: person, season: data.season, now: data.now,
    forms: data.forms[id] || [], accounts: data.accounts[id] || [], dues: data.dues[id] || null,
    hasEmergency: !!data.emergency[id], hasInsurance: !!data.insurance[id], consentCheck: data.consent[id] || null
  });
}

function api_readiness(sessionId, filter) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    if (!canViewReadiness(access)) throw new Error('FORBIDDEN');
    var students = db_where('People', function (p) { return p.type === 'student' && p.status === 'active'; });
    var data = mem_readinessData_(students.map(function (p) { return p.person_id; }));
    var rows = students.map(function (p) {
      return { person_id: p.person_id, name: mem_name_(p), grad_year: p.grad_year, subteam: p.subteam, items: mem_readinessFor_(p, data) };
    });
    rows.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return { items: READINESS_ITEMS, rows: readinessFilter(rows, filter || 'all'), total: rows.length };
  });
}

// ---------- Profile ----------

function api_profile(sessionId, personId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    var id = personId || access.person_id;
    var p = id ? db_get('People', id) : null;
    if (!p) {
      // An invited guardian with no person record yet: send them to registration.
      return { needsRegistration: canRegisterHousehold(access, access.householdIds[0] || ''), people: [] };
    }
    if (!canViewPerson(access, p)) throw new Error('FORBIDDEN');
    var contact = canSeeContact(access, p);
    var out = {
      person: {
        person_id: p.person_id, name: mem_name_(p), first: p.first, last: p.last, preferred_name: p.preferred_name,
        pronouns: p.pronouns, type: p.type, status: p.status, grad_year: p.grad_year, school: p.school,
        grade: gradeFor(p.grad_year, mem_season_()), years_on_team: yearsOnTeam(p.first_season, mem_season_()), school_district: p.school_district,
        subteam: p.subteam, team_email: p.team_email, photo_url: p.photo_url,
        phone: contact ? p.phone : '', personal_email: contact ? p.personal_email : ''
      },
      application: p.type === 'student' && (isManager(access) || hasRole(access, 'mentor') || canEditPerson(access, p))
        ? { subteam_interest: p.subteam_interest, leadership_interest: p.leadership_interest, prior_robotics: p.prior_robotics } : null,
      canEdit: canEditPerson(access, p),
      canEmergencyCard: p.type === 'student' && canViewEmergencyCard(access),
      canRegister: !!p.household_id && canRegisterHousehold(access, p.household_id),
      household_id: p.household_id || ''
    };

    out.accounts = db_where('Accounts', function (a) { return a.person_id === p.person_id; })
      .map(function (a) { return { service: a.service, handle: a.handle, status: a.status }; });
    out.discordLinked = !!p.discord_user_id;
    out.canLinkDiscord = out.canEdit && !access.mentorViewOnly && (p.type === 'student' || p.type === 'mentor' || p.type === 'parent');

    if (p.type === 'student') {
      out.checklist = mem_readinessFor_(p, mem_readinessData_([p.person_id]));
      out.registrationDue = String(cfg_get('registration_due', ''));
      var owes = (out.checklist.filter(function (i) { return i.key === 'dues' && !i.ok; })[0] || {}).detail || '';
      var bal = /^Owes \$([\d.]+)/.exec(owes);
      if (bal) out.payWays = mem_payWays_(Number(bal[1]), 'Team 2714 dues ' + mem_season_() + ': ' + mem_name_(p).trim());
    }

    // Guardians, and for a parent, their own children (so they can switch between them).
    if (p.household_id && contact) {
      var hh = db_get('Households', p.household_id) || {};
      var members = db_where('People', function (x) { return x.household_id === p.household_id && x.person_id !== p.person_id && x.status !== 'inactive'; });
      out.address = hh.address || '';
      out.family = members.map(function (x) {
        return { person_id: x.person_id, name: mem_name_(x), type: x.type, phone: x.type === 'parent' ? x.phone : '', email: x.type === 'parent' ? x.personal_email : '' };
      });
    }

    out.attendance = mem_attendanceSummary_(p.person_id);
    out.requests = mem_requests_(p.person_id);
    out.outreachHours = out_hours_()[p.person_id] || 0;
    return out;
  });
}

function mem_attendanceSummary_(personId) {
  var s = rep_stats_(db_where('Attendance', function (a) { return a.person_id === personId; }))[personId];
  return s ? { tracked: s.tracked, attended: s.attended, hours: s.hours } : { tracked: 0, attended: 0, hours: 0 };
}

function mem_requests_(personId) {
  var open = function (s) { return ['closed', 'rejected', 'cancelled', 'done'].indexOf(String(s)) < 0; };
  var purchases = db_where('Purchases', function (r) { return r.requester_id === personId && open(r.status); })
    .map(function (r) { return { id: r.req_id, kind: 'Purchase', title: r.item, status: r.status }; });
  var fab = db_where('FabJobs', function (r) { return r.requester_id === personId && open(r.status); })
    .map(function (r) { return { id: r.job_id, kind: 'Fab job', title: r.name, status: r.status }; });
  return purchases.concat(fab).slice(0, 20);
}

// ---------- Roster table ----------

// Mentors and managers: every active student with grade, school, subteam, shirt size, handles and guardians.
function api_roster(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId);
    if (!canViewReadiness(access)) throw new Error('FORBIDDEN');
    var rows = rosterRows(db_all('People'), db_all('Accounts'), db_all('Households'), Number(mem_season_()));
    return { rows: rows, shirts: shirtCounts(rows, REG_SHIRT_SIZES), season: mem_season_() };
  });
}
