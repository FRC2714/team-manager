// Records page: what staff mark by hand (dues, FIRST consent, screening, drivers), and the Monday emails.
// Mentors mark payments; everything else is for managers. Rules in domain/recordsRules.js.

// ---------- Helpers shared by the staff modules ----------

// Signed-in staff who may change things: a mentor whose screening lapsed can only look.
function staff_require_(sessionId, roles) {
  var access = auth_require(sessionId, roles);
  if (access.mentorViewOnly && !isManager(access)) throw new Error('USER: Your access is view-only until your screening is renewed.');
  return access;
}
function staff_managerEmails_() {
  return db_where('Roles', function (r) { return parseList(r.roles).indexOf('manager') >= 0; }).map(function (r) { return r.email; });
}
// spec: the email layout spec (domain/emailTemplate.js), sent through mail_send_.
function staff_email_(to, subject, spec, attachments) { mail_send_(to || [], subject, spec, attachments); }
function staff_personEmail_(p) { return !p ? '' : p.type === 'parent' ? p.personal_email || p.team_email : p.team_email || p.personal_email; }
function staff_peopleById_() { var o = {}; db_all('People').forEach(function (p) { o[p.person_id] = p; }); return o; }
function staff_name_(p) { return p ? mem_name_(p).trim() : ''; }

// ---------- Records page ----------

function api_records(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, ['mentor', 'manager', 'admin']);
    var season = mem_season_(), manager = isManager(access), now = new Date();
    var dues = {}, fc = {};
    db_where('Dues', function (d) { return String(d.season) === season; }).forEach(function (d) { dues[d.person_id] = d; });
    db_where('Forms', function (f) { return String(f.season) === season && f.form_type === 'first_consent'; }).forEach(function (f) { fc[f.person_id] = f; });
    var people = db_all('People');
    var byName = function (a, b) { return a.name.localeCompare(b.name); };
    var out = { manager: manager, canEdit: manager || !access.mentorViewOnly, season: season, duesAmount: Number(cfg_get('dues_amount', 0)), paypalOn: mem_payWays_(0, '').some(function (w) { return w.method === 'paypal'; }), today: ymdOf(now, TEAM_TZ),
      students: people.filter(function (p) { return p.type === 'student' && p.status === 'active'; }).map(function (p) {
        var d = dues[p.person_id], f = fc[p.person_id];
        return { person_id: p.person_id, name: staff_name_(p), first_consent: !!f && READINESS_FORM_DONE.indexOf(String(f.status)) >= 0, consent_date: f ? toYmd(f.received_date) : '',
          dues: d ? { amount_due: money(d.amount_due), amount_paid: money(d.amount_paid), balance: money(d.balance), method: d.method || '', paid_date: toYmd(d.paid_date), scholarship: d.scholarship || '' } : null };
      }).sort(byName) };
    if (manager) {
      out.adults = people.filter(isAdult).map(function (p) {
        return { person_id: p.person_id, name: staff_name_(p), type: p.type, completed: toYmd(p.screening_completed), expires: toYmd(p.screening_expires), current: screeningCurrent(p, now),
          can_drive: /^(true|yes)$/i.test(String(p.can_drive)), driver_until: toYmd(p.driver_verified_until) };
      }).sort(function (a, b) { return (a.type === b.type ? 0 : a.type === 'mentor' ? -1 : 1) || byName(a, b); });
    }
    return out;
  });
}

function api_duesSave(sessionId, personId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['mentor', 'manager', 'admin']), season = mem_season_(), out = {};
    var p = db_get('People', personId);
    if (!p || p.type !== 'student') throw new Error('USER: That student is not on the roster.');
    db_withLock(function () {
      var row = db_where('Dues', function (d) { return d.person_id === personId && String(d.season) === season; })[0];
      input = Object.assign({}, input);
      if (!isManager(access)) { // scholarships and the amount owed are a manager's decision
        input.scholarship = row ? row.scholarship : '';
        input.amount_due = row ? row.amount_due : cfg_get('dues_amount', 0);
      }
      var plan = duesPatch(input);
      if (Object.keys(plan.errors).length) { out.errors = plan.errors; return; }
      if (row) db_update('Dues', row.dues_id, plan.patch, access.email);
      else db_insert('Dues', Object.assign({ person_id: personId, season: season }, plan.patch), access.email);
    });
    return out;
  });
}

// Mark or clear FIRST consent for several students at once (a manager checked the FIRST dashboard).
function api_firstConsent(sessionId, personIds, done) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), season = mem_season_(), today = ymdOf(new Date(), TEAM_TZ);
    db_withLock(function () {
      var people = staff_peopleById_(), have = {}, fresh = [];
      db_where('Forms', function (f) { return f.form_type === 'first_consent' && String(f.season) === season; }).forEach(function (f) { have[f.person_id] = f; });
      (personIds || []).forEach(function (id) {
        if (!people[id] || people[id].type !== 'student') return;
        var patch = { status: done ? 'received' : 'missing', received_date: done ? today : '' };
        if (have[id]) db_update('Forms', have[id].form_id, patch, access.email);
        else if (done) fresh.push(Object.assign({ person_id: id, form_type: 'first_consent', season: season }, patch));
      });
      db_insertMany('Forms', fresh, access.email);
    });
    return {};
  });
}

function api_screeningSave(sessionId, personId, input) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    var plan = screeningPatch(input || {});
    if (Object.keys(plan.errors).length) return { errors: plan.errors };
    db_withLock(function () {
      if (!isAdult(db_get('People', personId))) throw new Error('USER: Screening is for active adults on the roster.');
      db_update('People', personId, plan.patch, access.email);
      db_insert('ScreeningHistory', { person_id: personId, type: 'youth_protection', completed: plan.patch.screening_completed, expires: plan.patch.screening_expires, recorded_by: access.email }, access.email);
    });
    return {};
  });
}

// A manager looked at the license and insurance: good through the earlier of the two dates. Blank takes it away.
function api_driverSave(sessionId, personId, until) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    until = String(until || '');
    if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { errors: { until: 'Enter a date.' } };
    db_withLock(function () {
      if (!isAdult(db_get('People', personId))) throw new Error('USER: Drivers are active adults on the roster.');
      db_update('People', personId, { driver_verified_until: until }, access.email);
    });
    return {};
  });
}

// ---------- Morning emails (one trigger, a Jobs row each) ----------

function morningReminders() { signupReminders(); readinessCheck(); screeningExpiry(); }

// Runs fn once per scheduled week; a missed morning catches up for 3 days. The mark is set only after it worked.
function rem_weekly_(key, spec, fn) {
  var sched = lastScheduled(spec, new Date(), TEAM_TZ), props = PropertiesService.getScriptProperties(), mark = ymdOf(sched, TEAM_TZ);
  if (props.getProperty(key) === mark || Date.now() - sched.getTime() > 3 * 86400000) return;
  fn();
  props.setProperty(key, mark);
}

function readinessCheck() {
  job_run('readinessCheck', function (ctx) {
    rem_weekly_('readiness_week', cfg_get('readiness_check_time', 'MON 08:00'), function () {
      var students = db_where('People', function (p) { return p.type === 'student' && p.status === 'active'; });
      var data = mem_readinessData_(students.map(function (p) { return p.person_id; }));
      var rows = students.map(function (p) { return { name: staff_name_(p), household_id: p.household_id, items: mem_readinessFor_(p, data) }; });
      var houses = {}; db_all('Households').forEach(function (h) { houses[h.household_id] = h; });
      var on = String(cfg_get('readiness_emails', 'off')).toLowerCase() === 'on';
      var families = on ? familyGaps(rows, houses) : [], due = String(cfg_get('registration_due', '')), failed = 0;
      families.forEach(function (f) {
        try {
          staff_email_(f.emails, 'BBQ Robotics (FRC 2714): items still needed', {
            title: 'A few items are still needed',
            intro: 'These are still missing for the ' + mem_season_() + ' season' + (due ? ', due ' + emailDate(due) : '') + '.',
            blocks: [{ groups: f.students.map(function (s) { return { name: s.name, items: s.gaps }; }) }],
            button: { label: 'Finish your checklist', path: '#profile' }
          });
          ctx.done();
        } catch (e) { failed++; }
      });
      var sum = homeReadiness(rows);
      staff_email_(staff_managerEmails_(), '[Team Manager] Readiness: ' + sum.ready + ' of ' + sum.total + ' students ready', {
        audience: 'staff', title: sum.ready + ' of ' + sum.total + ' students ready',
        blocks: [
          sum.gaps.length ? { heading: 'Most common gaps', rows: sum.gaps.map(function (g) { return [g.count + ' missing', g.label]; }) } : { callout: 'Everyone is ready.', tone: 'ok' },
          on ? { callout: (families.length - failed) + (families.length - failed === 1 ? ' family was' : ' families were') + ' emailed their list.' + (failed ? ' ' + failed + ' emails failed.' : ''), tone: failed ? 'warn' : 'info' }
             : { callout: 'Families were not emailed: readiness_emails is off in Settings.', tone: 'info' }
        ],
        button: { label: 'Open the readiness board', path: '#readiness/gaps' }
      });
    });
  }, { lock: false });
}

// Mondays: adults whose screening ends in the next 30 days get an email, and managers get the whole list.
function screeningExpiry() {
  job_run('screeningExpiry', function (ctx) {
    rem_weekly_('screening_week', 'MON 08:00', function () {
      var due = screeningDue(db_all('People').filter(isAdult), ymdOf(new Date(), TEAM_TZ), 30);
      if (!due.length) return;
      due.filter(function (d) { return !d.expired; }).forEach(function (d) {
        staff_email_([staff_personEmail_(d.person)], 'BBQ Robotics: your Youth Protection screening ends ' + d.expires, {
          title: 'Your Youth Protection screening ends ' + emailDate(d.expires),
          intro: 'Please renew it on the FIRST dashboard before then.',
          blocks: [{ heading: 'If it lapses', list: ['Your mentor access in the team app becomes view-only', 'You cannot chaperone trips or supervise the shop'] }],
          button: { label: 'Open the FIRST dashboard', url: 'https://my.firstinspires.org/' },
          note: 'When it is done, tell a manager so they can update your record.'
        });
        ctx.done();
      });
      staff_email_(staff_managerEmails_(), '[Team Manager] Screenings to renew (' + due.length + ')', {
        audience: 'staff', title: 'Screenings to renew',
        intro: 'These adults\' Youth Protection screening has ended or ends within 30 days. Those still current were emailed a reminder.',
        blocks: [{ rows: due.map(function (d) { return [staff_name_(d.person), (d.expired ? 'Ended ' : 'Ends ') + emailDate(d.expires)]; }) }],
        button: { label: 'Open Records', path: '#records/adults' }
      });
    });
  }, { lock: false });
}
