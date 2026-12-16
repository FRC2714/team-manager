// Registration (CLAUDE.md section 9): validate a household submission, turn it into row operations,
// and build the prefill for returning families. Pure: the server loads existing rows and applies the ops.
//
// Payload shape (from the web app):
// {
//   household: {household_id, address, preferred_language},
//   guardians: [{person_id, first, last, personal_email, phone, can_drive, discord, employer, employer_gives}],   // 1 or 2, first is primary
//   payment_contact_index: 0 | 1,
//   students: [{
//     person_id, first, last, preferred_name, pronouns, grad_year, school, subteam, shirt_size, photo_url,
//     handles: {discord, github, onshape_email},
//     emergency_unchanged: bool, has_emergency_on_file: bool,
//     emergency: {contact1_name, contact1_relation, contact1_phone, contact2_name, contact2_relation, contact2_phone,
//                 allergies, medications, conditions, physician, preferred_hospital},
//     insurance_unchanged: bool, has_insurance_on_file: bool,
//     insurance: {carrier, policy_holder, member_id, group_number, card_front_link, card_back_link}
//   }],
//   media_release: true | false, handbook_ack: true, code_of_conduct_ack: true,
//   medical_authorization: true, travel_consent: bool, signature: 'Typed full name',
//   scholarship_request: bool,
//   first_registered: bool   // family says each student joined Team 2714 on the FIRST dashboard
// }

// Grade and years on team are derived, not stored: grad_year and first_season stay right every season.
// Season 2027 is the 2026-27 school year, so a senior (grade 12) graduates in 2027.
function gradeFor(gradYear, season) {
  var gy = Number(gradYear);
  return gy ? 12 - (gy - Number(season)) : '';
}
function gradYearForGrade(grade, season) { return Number(season) + (12 - Number(grade)); }
function yearsOnTeam(firstSeason, season) {
  var f = Number(firstSeason);
  return f && f <= Number(season) ? Number(season) - f + 1 : '';
}
function regOrdinal_(n) { return n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
// Choices for the registration form: [{value, label}].
function gradeOptions(season) {
  var out = [];
  for (var g = 6; g <= 12; g++) out.push({ value: gradYearForGrade(g, season), label: regOrdinal_(g) + ' grade (class of ' + gradYearForGrade(g, season) + ')' });
  return out;
}
function firstSeasonOptions(season) {
  var out = [];
  for (var n = 1; n <= 7; n++) out.push({ value: Number(season) - n + 1, label: n === 1 ? 'First season on the team' : regOrdinal_(n) + ' season (joined ' + (Number(season) - n + 1) + ')' });
  return out;
}

var REG_SHIRT_SIZES = ['YS', 'YM', 'YL', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
var REG_EMAIL_RE = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
var REG_GITHUB_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
var REG_DISCORD_RE = /^[a-z0-9_.]{2,32}$/;
// Does a guardian's employer match donations or give grants (often volunteer grants for hours with the team)?
var REG_EMPLOYER_GIVES = [['match', 'Matches donations'], ['grant', 'Gives grants, such as volunteer grants'], ['both', 'Both'], ['no', 'No'], ['unsure', 'Not sure']];
var REG_PROVISION_ACTIVE = ['pending', 'approved', 'done'];

function regStr_(v) { return String(v == null ? '' : v).trim(); }
function regEmail_(v) { return regStr_(v).toLowerCase(); }

// Returns [{field, message}]. Messages never include the submitted values.
function regValidate(p, ctx) {
  var errors = [];
  function err(field, message) { errors.push({ field: field, message: message }); }
  function req(v, field, label) { if (!regStr_(v)) err(field, label + ' is required.'); }
  p = p || {};
  var season = Number(ctx.season);

  req(p.household && p.household.address, 'household.address', 'Home address');

  var guardians = p.guardians || [];
  if (guardians.length < 1) err('guardians', 'Add at least one parent or guardian.');
  if (guardians.length > 2) err('guardians', 'Add at most two parents or guardians.');
  guardians.forEach(function (g, i) {
    var f = 'guardians.' + i + '.';
    req(g.first, f + 'first', 'First name');
    req(g.last, f + 'last', 'Last name');
    req(g.phone, f + 'phone', 'Phone');
    if (!REG_EMAIL_RE.test(regEmail_(g.personal_email))) err(f + 'personal_email', 'A valid Google account email is required.');
    if (regStr_(g.employer_gives) && !REG_EMPLOYER_GIVES.some(function (o) { return o[0] === regStr_(g.employer_gives); })) err(f + 'employer_gives', 'Choose an answer from the list.');
    if (regStr_(g.discord) && !REG_DISCORD_RE.test(regStr_(g.discord).toLowerCase().replace(/^@/, ''))) err(f + 'discord', 'Discord usernames are 2 to 32 lowercase letters, numbers, dots or underscores.');
  });
  if (guardians.length === 2 && regEmail_(guardians[0].personal_email) === regEmail_(guardians[1].personal_email)) {
    err('guardians.1.personal_email', 'Each guardian needs their own email.');
  }
  var pay = Number(p.payment_contact_index || 0);
  if (!(pay >= 0 && pay < guardians.length)) err('payment_contact_index', 'Choose who handles dues.');

  var students = p.students || [];
  if (students.length < 1) err('students', 'Add at least one student.');
  students.forEach(function (s, i) {
    var f = 'students.' + i + '.';
    req(s.first, f + 'first', 'First name');
    req(s.last, f + 'last', 'Last name');
    req(s.school, f + 'school', 'School');
    req(s.school_district, f + 'school_district', 'School district');
    var fs = Number(s.first_season);
    if (!(fs >= season - 6 && fs <= season)) err(f + 'first_season', 'Choose how many seasons this student has been on the team.');
    req(s.subteam, f + 'subteam', 'Subteam');
    var gy = Number(s.grad_year);
    if (!(gy >= season && gy <= season + 6)) err(f + 'grad_year', 'Choose the student\'s grade this school year.');
    if (REG_SHIRT_SIZES.indexOf(regStr_(s.shirt_size)) < 0) err(f + 'shirt_size', 'Choose a shirt size.');

    var h = s.handles || {};
    if (regStr_(h.github) && !REG_GITHUB_RE.test(regStr_(h.github))) err(f + 'handles.github', 'That does not look like a GitHub username.');
    if (regStr_(h.discord) && !REG_DISCORD_RE.test(regStr_(h.discord).toLowerCase().replace(/^@/, ''))) err(f + 'handles.discord', 'Discord usernames are 2 to 32 lowercase letters, numbers, dots or underscores.');
    if (regStr_(h.onshape_email) && !REG_EMAIL_RE.test(regEmail_(h.onshape_email))) err(f + 'handles.onshape_email', 'Enter a valid Onshape email.');

    if (s.emergency_unchanged) {
      if (!s.has_emergency_on_file) err(f + 'emergency', 'We have no emergency info on file. Please fill it in.');
    } else {
      var e = s.emergency || {};
      req(e.contact1_name, f + 'emergency.contact1_name', 'Emergency contact name');
      req(e.contact1_relation, f + 'emergency.contact1_relation', 'Emergency contact relation');
      req(e.contact1_phone, f + 'emergency.contact1_phone', 'Emergency contact phone');
    }
    if (s.insurance_unchanged) {
      if (!s.has_insurance_on_file) err(f + 'insurance', 'We have no insurance info on file. Please fill it in.');
    } else {
      var ins = s.insurance || {};
      req(ins.carrier, f + 'insurance.carrier', 'Insurance carrier');
      req(ins.policy_holder, f + 'insurance.policy_holder', 'Policy holder');
      req(ins.member_id, f + 'insurance.member_id', 'Member ID');
      if (!regStr_(ins.card_front_link) && !s.has_insurance_on_file) err(f + 'insurance.card_front_link', 'Add a photo of the front of the insurance card.');
    }
  });

  if (p.media_release !== true && p.media_release !== false) err('media_release', 'Answer the media release question.');
  if (p.handbook_ack !== true) err('handbook_ack', 'Please confirm you have read the handbook.');
  if (p.code_of_conduct_ack !== true) err('code_of_conduct_ack', 'Please confirm the code of conduct.');
  if (p.medical_authorization !== true) err('medical_authorization', 'Medical authorization is required to take part.');
  req(p.signature, 'signature', 'Your typed name');
  return errors;
}

function regUnion_(list, more) {
  var seen = {}, out = [];
  list.concat(more).forEach(function (e) {
    var v = regEmail_(e);
    if (v && !seen[v]) { seen[v] = true; out.push(v); }
  });
  return out;
}

function regSplit_(s) { return String(s || '').split(',').map(regEmail_).filter(Boolean); }

function regAddYear_(d) { var x = new Date(d.getTime()); x.setFullYear(x.getFullYear() + 1); return x; }

// Turns a validated payload into ordered operations.
// existing: {household, people, accounts, forms, dues, provisioning, consent, restricted: {person_id: {emergency, insurance}}}
// ctx: {season, now, actorEmail, duesAmount, versions: {registration, handbook, code_of_conduct, media_release}, groups: {students, parents}}
// Op: {tab, op: 'insert', ref?, row} | {tab, op: 'update', match: {...}, patch: {...}}
// A ref like '$S0' stands for an ID assigned when that insert runs; later ops may use it as a value.
function regPlan(p, existing, ctx) {
  var ops = [];
  var season = String(ctx.season);
  var now = ctx.now;
  var people = existing.people || [];
  var byId = {};
  people.forEach(function (x) { byId[x.person_id] = x; });
  var restricted = existing.restricted || {};

  function findById(id, type, label) {
    if (!id) return null;
    var x = byId[id];
    if (!x || x.type !== type) throw new Error('UNKNOWN_PERSON: ' + label);
    return x;
  }
  function upsert(tab, match, rowIfNew, patchIfExisting, list, ref) {
    var hit = (list || []).filter(function (r) {
      return Object.keys(match).every(function (k) { return String(r[k]) === String(match[k]); });
    })[0];
    if (hit) { if (patchIfExisting) ops.push({ tab: tab, op: 'update', match: match, patch: patchIfExisting }); }
    else ops.push({ tab: tab, op: 'insert', ref: ref, row: Object.assign({}, match, rowIfNew) });
  }

  // Household
  var hh = existing.household;
  var hid = hh ? hh.household_id : '$H';
  var signin = regSigninEmails(hh, people, p.guardians || []);
  var hhFields = { address: regStr_(p.household.address), preferred_language: regStr_(p.household.preferred_language) || 'English', signin_emails: signin };
  if (hh) ops.push({ tab: 'Households', op: 'update', match: { household_id: hid }, patch: hhFields });
  else ops.push({ tab: 'Households', op: 'insert', ref: '$H', row: hhFields });

  // Guardians
  var gids = [];
  (p.guardians || []).forEach(function (g, i) {
    var email = regEmail_(g.personal_email);
    var hit = findById(g.person_id, 'parent', 'guardian ' + (i + 1)) ||
      people.filter(function (x) { return x.type === 'parent' && regEmail_(x.personal_email) === email; })[0] || null;
    var fields = { first: regStr_(g.first), last: regStr_(g.last), personal_email: email, phone: regStr_(g.phone), can_drive: !!g.can_drive,
      employer: regStr_(g.employer).slice(0, 100), employer_gives: regStr_(g.employer_gives) };
    if (hit) { ops.push({ tab: 'People', op: 'update', match: { person_id: hit.person_id }, patch: fields }); gids.push(hit.person_id); }
    else {
      ops.push({ tab: 'People', op: 'insert', ref: '$G' + i, row: Object.assign({ type: 'parent', status: 'active', household_id: hid }, fields) });
      gids.push('$G' + i);
    }
  });
  // A changed handle goes back to requested; a new one gets a row. Workspace always gets a row (students only).
  function accountOps(pid, svc, handle) {
    var cur = (existing.accounts || []).filter(function (a) { return a.person_id === pid && a.service === svc; })[0];
    var status = svc === 'onshape' ? 'mentor_task' : 'requested';
    if (!cur) {
      if (svc === 'workspace' || handle) ops.push({ tab: 'Accounts', op: 'insert', row: { person_id: pid, service: svc, handle: handle, status: status } });
    } else if (svc !== 'workspace' && handle && handle !== String(cur.handle)) {
      ops.push({ tab: 'Accounts', op: 'update', match: { account_id: cur.account_id }, patch: { handle: handle, status: status, external_id: '' } });
    }
  }
  (p.guardians || []).forEach(function (g, i) { accountOps(gids[i], 'discord', regStr_(g.discord).toLowerCase().replace(/^@/, '')); });

  ops.push({ tab: 'Households', op: 'update', match: { household_id: hid }, patch: {
    primary_guardian_id: gids[0] || '', secondary_guardian_id: gids[1] || '',
    payment_contact_id: gids[Number(p.payment_contact_index || 0)] || gids[0] || ''
  } });

  var provisioning = existing.provisioning || [];
  function provision(personId, service, action, target) {
    var dup = provisioning.some(function (r) {
      return r.person_id === personId && r.action === action && String(r.target) === String(target) && REG_PROVISION_ACTIVE.indexOf(r.status) >= 0;
    });
    if (!dup) ops.push({ tab: 'Provisioning', op: 'insert', row: { person_id: personId, service: service, action: action, target: target, reason: 'registration ' + season, status: 'pending' } });
  }
  gids.forEach(function (gid) { if (ctx.groups && ctx.groups.parents) provision(gid, 'workspace', 'add_group', ctx.groups.parents); });

  // Students
  var sids = [];
  var v = ctx.versions || {};
  (p.students || []).forEach(function (s, i) {
    var hit = findById(s.person_id, 'student', 'student ' + (i + 1));
    var fields = {
      first: regStr_(s.first), last: regStr_(s.last), preferred_name: regStr_(s.preferred_name), pronouns: regStr_(s.pronouns),
      grad_year: Number(s.grad_year), school: regStr_(s.school), school_district: regStr_(s.school_district),
      first_season: Number(s.first_season), subteam: regStr_(s.subteam), shirt_size: regStr_(s.shirt_size)
    };
    if (regStr_(s.photo_url)) fields.photo_url = regStr_(s.photo_url);
    var sid;
    if (hit) { sid = hit.person_id; ops.push({ tab: 'People', op: 'update', match: { person_id: sid }, patch: Object.assign({ status: 'active' }, fields) }); }
    else { sid = '$S' + i; ops.push({ tab: 'People', op: 'insert', ref: sid, row: Object.assign({ type: 'student', status: 'active', household_id: hid }, fields) }); }
    sids.push(sid);

    // Accounts: one row per service. A changed handle goes back to requested.
    var h = s.handles || {};
    var handles = { workspace: hit ? regStr_(hit.team_email) : '', discord: regStr_(h.discord).toLowerCase().replace(/^@/, ''), github: regStr_(h.github), onshape: regEmail_(h.onshape_email) };
    ['workspace', 'discord', 'github', 'onshape'].forEach(function (svc) { accountOps(sid, svc, handles[svc]); });

    // FIRST dashboard: the family says the student joined Team 2714 there (active), or still needs to (invited).
    // A manager still marks FIRST consent on the Records page.
    var fd = (existing.accounts || []).filter(function (a) { return a.person_id === sid && a.service === 'first_dashboard'; })[0];
    var fdStatus = p.first_registered ? 'active' : 'invited';
    if (!fd) ops.push({ tab: 'Accounts', op: 'insert', row: { person_id: sid, service: 'first_dashboard', handle: p.first_registered ? 'family confirmed' : '', status: fdStatus } });
    else if (p.first_registered && fd.status !== 'active') ops.push({ tab: 'Accounts', op: 'update', match: { account_id: fd.account_id }, patch: { status: 'active', handle: 'family confirmed' } });

    // Forms for this season
    var forms = [
      ['team_registration', 'received', v.registration],
      ['media_release', p.media_release ? 'granted' : 'declined', v.media_release],
      ['handbook_ack', 'received', v.handbook],
      ['code_of_conduct', 'received', v.code_of_conduct]
    ];
    forms.forEach(function (f) {
      var vals = { status: f[1], form_version: f[2] || '', received_date: now };
      upsert('Forms', { person_id: sid, form_type: f[0], season: season }, vals, vals, existing.forms);
    });

    // Dues
    var duesRow = (existing.dues || []).filter(function (d) { return d.person_id === sid && String(d.season) === season; })[0];
    if (!duesRow) {
      var amt = Number(ctx.duesAmount) || 0;
      ops.push({ tab: 'Dues', op: 'insert', row: { person_id: sid, season: season, amount_due: amt, amount_paid: 0, balance: amt, scholarship: p.scholarship_request ? 'requested' : '' } });
    } else if (p.scholarship_request && !regStr_(duesRow.scholarship)) {
      ops.push({ tab: 'Dues', op: 'update', match: { dues_id: duesRow.dues_id }, patch: { scholarship: 'requested' } });
    }

    // Restricted Sheet
    var onFile = restricted[sid] || {};
    if (!s.emergency_unchanged) {
      var e = s.emergency || {};
      var em = {};
      ['contact1_name', 'contact1_relation', 'contact1_phone', 'contact2_name', 'contact2_relation', 'contact2_phone',
        'allergies', 'medications', 'conditions', 'physician', 'preferred_hospital'].forEach(function (k) { em[k] = regStr_(e[k]); });
      if (onFile.emergency) ops.push({ tab: 'Emergency', op: 'update', match: { person_id: sid }, patch: em });
      else ops.push({ tab: 'Emergency', op: 'insert', row: Object.assign({ person_id: sid }, em) });
    }
    if (!s.insurance_unchanged) {
      var ins = s.insurance || {};
      var inr = { carrier: regStr_(ins.carrier), policy_holder: regStr_(ins.policy_holder), member_id: regStr_(ins.member_id), group_number: regStr_(ins.group_number) };
      if (regStr_(ins.card_front_link)) inr.card_front_link = regStr_(ins.card_front_link);
      if (regStr_(ins.card_back_link)) inr.card_back_link = regStr_(ins.card_back_link);
      if (onFile.insurance) ops.push({ tab: 'Insurance', op: 'update', match: { person_id: sid }, patch: inr });
      else ops.push({ tab: 'Insurance', op: 'insert', row: Object.assign({ person_id: sid }, inr) });
    }
    var consent = {
      guardian_name: regStr_(p.signature), guardian_email: regEmail_(ctx.actorEmail),
      medical_authorization: !!p.medical_authorization, photo_release: !!p.media_release, travel_consent: !!p.travel_consent,
      signed_on: now, form_version: v.registration || '', document_link: '', expires_on: regAddYear_(now), recorded_by: 'registration'
    };
    upsert('Consent', { person_id: sid, season: season }, consent, consent, existing.consent);

    // Access requests. A manager approves each one before it runs.
    if (!hit || !regStr_(hit.team_email)) provision(sid, 'workspace', 'create_user', '');
    if (ctx.groups && ctx.groups.students) provision(sid, 'workspace', 'add_group', ctx.groups.students);
  });

  return { ops: ops, householdId: hid, guardianIds: gids, studentIds: sids };
}

// Replaces refs ('$S0') with real IDs anywhere in an op's row, match or patch.
function regResolveRefs(value, map) {
  if (typeof value === 'string') return Object.prototype.hasOwnProperty.call(map, value) ? map[value] : value;
  if (value === null || typeof value !== 'object' || Object.prototype.toString.call(value) === '[object Date]') return value;
  if (Array.isArray(value)) return value.map(function (x) { return regResolveRefs(x, map); });
  var out = {};
  Object.keys(value).forEach(function (k) { out[k] = regResolveRefs(value[k], map); });
  return out;
}

// Prefill for a returning family. Restricted values are never sent back: only whether they are on file.
// existing: as for regPlan.
// The household's sign-in list after a save: what it had, minus the old email of a guardian whose email
// changed, plus every guardian's email now. Other emails on the list (added by a manager) stay.
function regSigninEmails(hh, people, guardians) {
  var drop = {};
  guardians.forEach(function (g) {
    var was = g.person_id && (people || []).filter(function (x) { return x.person_id === g.person_id; })[0];
    var old = was ? regEmail_(was.personal_email) : '', now = regEmail_(g.personal_email);
    if (old && now && old !== now) drop[old] = true;
  });
  var keep = (hh ? regSplit_(hh.signin_emails) : []).filter(function (e) { return !drop[e]; });
  return regUnion_(keep, guardians.map(function (g) { return regEmail_(g.personal_email); }).filter(Boolean)).join(', ');
}

var REG_GUARDIAN_FIELDS = ['first', 'last', 'personal_email', 'phone', 'employer', 'employer_gives'];
var REG_STUDENT_FIELDS = ['first', 'last', 'preferred_name', 'pronouns', 'grad_year', 'school', 'school_district', 'first_season', 'subteam', 'shirt_size'];

// Save without the full registration check (managers fixing a family's record, such as a guardian's
// Google email). Only names, contacts and student details on an existing household. Never touches
// forms, consent, dues, accounts or the Restricted Sheet, and never blanks a field: an empty box keeps
// what is on file. Returns {errors: [{field, message}], ops, skipped: [labels of new students not saved]}.
function regPlanContacts(p, existing) {
  var errors = [], ops = [], skipped = [];
  var hh = existing.household, people = existing.people || [];
  if (!hh) return { errors: [{ field: 'household', message: 'Save works on a family already on file. Use Submit for a new family.' }], ops: [], skipped: [] };
  var hid = hh.household_id;
  var mine = {};
  people.forEach(function (x) { if (x.household_id === hid) mine[x.person_id] = x; });
  var guardians = (p.guardians || []).slice(0, 2);
  guardians.forEach(function (g, i) {
    var email = regEmail_(g.personal_email);
    if (email && !REG_EMAIL_RE.test(email)) errors.push({ field: 'guardians.' + i + '.personal_email', message: 'That is not a valid email.' });
    if (g.person_id && !(mine[g.person_id] && mine[g.person_id].type === 'parent')) errors.push({ field: 'guardians.' + i, message: 'This form is out of date. Reload the page.' });
    if (!g.person_id && !email) errors.push({ field: 'guardians.' + i + '.personal_email', message: 'A new guardian needs an email.' });
    if (regStr_(g.employer_gives) && !REG_EMPLOYER_GIVES.some(function (o) { return o[0] === regStr_(g.employer_gives); })) errors.push({ field: 'guardians.' + i + '.employer_gives', message: 'Choose an answer from the list.' });
  });
  if (guardians.length === 2 && regEmail_(guardians[0].personal_email) && regEmail_(guardians[0].personal_email) === regEmail_(guardians[1].personal_email)) {
    errors.push({ field: 'guardians.1.personal_email', message: 'Each guardian needs their own email.' });
  }
  var taken = {};
  people.forEach(function (x) { if (x.type === 'parent' && x.household_id !== hid && regEmail_(x.personal_email)) taken[regEmail_(x.personal_email)] = true; });
  guardians.forEach(function (g, i) { if (taken[regEmail_(g.personal_email)]) errors.push({ field: 'guardians.' + i + '.personal_email', message: 'Another family already uses that email.' }); });
  (p.students || []).forEach(function (st, i) {
    if (st.person_id && !(mine[st.person_id] && mine[st.person_id].type === 'student')) errors.push({ field: 'students.' + i, message: 'This form is out of date. Reload the page.' });
    if (regStr_(st.shirt_size) && REG_SHIRT_SIZES.indexOf(regStr_(st.shirt_size)) < 0) errors.push({ field: 'students.' + i + '.shirt_size', message: 'Choose a shirt size.' });
  });
  if (errors.length) return { errors: errors, ops: [], skipped: [] };

  function patchOf(src, fields, cur) {
    var out = {};
    fields.forEach(function (k) {
      var v = k === 'personal_email' ? regEmail_(src[k]) : regStr_(src[k]);
      if (v !== '' && String(cur ? cur[k] == null ? '' : cur[k] : '') !== v) out[k] = v;
    });
    return out;
  }
  var hhPatch = patchOf(p.household || {}, ['address', 'preferred_language'], hh);
  var signin = regSigninEmails(hh, people, guardians);
  if (signin !== regSplit_(hh.signin_emails).join(', ')) hhPatch.signin_emails = signin;

  var gids = [];
  guardians.forEach(function (g, i) {
    if (g.person_id) {
      var patch = patchOf(g, REG_GUARDIAN_FIELDS, mine[g.person_id]);
      if (typeof g.can_drive === 'boolean') patch.can_drive = g.can_drive;
      ops.push({ tab: 'People', op: 'update', match: { person_id: g.person_id }, patch: patch });
      gids.push(g.person_id);
    } else {
      ops.push({ tab: 'People', op: 'insert', ref: '$G' + i, row: Object.assign({ type: 'parent', status: 'active', household_id: hid, can_drive: !!g.can_drive }, patchOf(g, REG_GUARDIAN_FIELDS, null)) });
      gids.push('$G' + i);
    }
  });
  if (!hh.primary_guardian_id && gids[0]) hhPatch.primary_guardian_id = gids[0];
  if (!hh.secondary_guardian_id && gids[1] && gids[1] !== hh.primary_guardian_id) hhPatch.secondary_guardian_id = gids[1];
  if (Object.keys(hhPatch).length) ops.unshift({ tab: 'Households', op: 'update', match: { household_id: hid }, patch: hhPatch });

  (p.students || []).forEach(function (st, i) {
    if (!st.person_id) { if (regStr_(st.first) || regStr_(st.last)) skipped.push(regStr_(st.first + ' ' + st.last) || 'Student ' + (i + 1)); return; }
    var patch = patchOf(st, REG_STUDENT_FIELDS, mine[st.person_id]);
    if (Object.keys(patch).length) ops.push({ tab: 'People', op: 'update', match: { person_id: st.person_id }, patch: patch });
  });
  ops = ops.filter(function (o) { return o.op === 'insert' || Object.keys(o.patch).length; });
  return { errors: [], ops: ops, skipped: skipped };
}

function regPrefill(existing) {
  var hh = existing.household || {};
  var people = existing.people || [];
  var restricted = existing.restricted || {};
  var guardianIds = [hh.primary_guardian_id, hh.secondary_guardian_id].filter(Boolean);
  var guardians = guardianIds.map(function (id) { return people.filter(function (x) { return x.person_id === id; })[0]; }).filter(Boolean);
  people.forEach(function (x) { if (x.type === 'parent' && x.status !== 'inactive' && guardianIds.indexOf(x.person_id) < 0 && guardians.length < 2) guardians.push(x); });
  var students = people.filter(function (x) { return x.type === 'student' && x.status === 'active'; });
  function handle(pid, svc) {
    var a = (existing.accounts || []).filter(function (r) { return r.person_id === pid && r.service === svc; })[0];
    return a ? String(a.handle || '') : '';
  }
  return {
    household: { household_id: hh.household_id || '', address: hh.address || '', preferred_language: hh.preferred_language || '' },
    guardians: guardians.map(function (g) {
      return { person_id: g.person_id, first: g.first, last: g.last, personal_email: g.personal_email, phone: g.phone, can_drive: g.can_drive === true || g.can_drive === 'TRUE', discord: handle(g.person_id, 'discord'), employer: g.employer || '', employer_gives: g.employer_gives || '' };
    }),
    payment_contact_index: Math.max(0, guardians.map(function (g) { return g.person_id; }).indexOf(hh.payment_contact_id)),
    students: students.map(function (s) {
      var r = restricted[s.person_id] || {};
      return {
        person_id: s.person_id, first: s.first, last: s.last, preferred_name: s.preferred_name, pronouns: s.pronouns,
        grad_year: s.grad_year, school: s.school, school_district: s.school_district, first_season: s.first_season, subteam: s.subteam, shirt_size: s.shirt_size, photo_url: s.photo_url,
        handles: { discord: handle(s.person_id, 'discord'), github: handle(s.person_id, 'github'), onshape_email: handle(s.person_id, 'onshape') },
        has_emergency_on_file: !!r.emergency, has_insurance_on_file: !!r.insurance
      };
    })
  };
}

if (typeof module !== 'undefined') module.exports = { REG_EMPLOYER_GIVES, gradeFor, gradYearForGrade, yearsOnTeam, gradeOptions, firstSeasonOptions, REG_SHIRT_SIZES, regValidate, regPlan, regResolveRefs, regPrefill, regSigninEmails, regPlanContacts };
