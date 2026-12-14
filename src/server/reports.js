// Season report, exports and matching bank deposits to dues (docs/reports.md). Managers only.
// Exports go by email to the manager who asked, never to Discord.

// Attendance totals for this season's past events. rows: Attendance rows.
function rep_stats_(rows) {
  var b = seasonBounds(mem_season_()), from = atTime(b.start, '00:00', TEAM_TZ).getTime(), to = Math.min(atTime(b.end, '00:00', TEAM_TZ).getTime(), Date.now()), events = {};
  db_all('Events').forEach(function (e) {
    var t = eventTiming(e, TEAM_TZ).start.getTime();
    if (e.status !== 'cancelled' && t >= from && t < to) events[e.event_id] = { required: e.required === true || String(e.required).toUpperCase() === 'TRUE' };
  });
  return attendanceTotals(rows, events);
}

function rep_rows_() {
  var stats = rep_stats_(db_all('Attendance')), outreach = out_hours_(), L = letteringRules(cfg_get('lettering_rules', ''));
  var rows = db_where('People', function (p) { return p.status === 'active' && (p.type === 'student' || p.type === 'mentor'); }).map(function (p) {
    var s = stats[p.person_id] || { tracked: 0, attended: 0, hours: 0, pct: null }, o = outreach[p.person_id] || 0;
    return { person_id: p.person_id, name: staff_name_(p), type: p.type, subteam: p.subteam || '', grad_year: p.grad_year || '', tracked: s.tracked, attended: s.attended, hours: s.hours, pct: s.pct, outreach: o,
      gaps: p.type === 'student' ? letteringGaps(s, o, L.rules) : null };
  }).sort(function (a, b) { return (a.type === 'student' ? 0 : 1) - (b.type === 'student' ? 0 : 1) || a.name.localeCompare(b.name); });
  return { rows: rows, lettering: L };
}

function api_reports(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var r = rep_rows_();
    return { season: mem_season_(), rows: r.rows, rules: r.lettering.rules, rulesUnknown: r.lettering.unknown };
  });
}

// kind: season | attendance | contacts | purchases_pdf
function api_export(sessionId, kind) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']), season = mem_season_(), file, subject;
    var csv = function (rows, name) { return Utilities.newBlob(csvText(rows), 'text/csv', name + '-' + season + '.csv'); };
    if (kind === 'season') {
      var r = rep_rows_();
      subject = 'Season report';
      file = csv([['Name', 'Type', 'Subteam', 'Class of', 'Meetings tracked', 'Attended', 'Required attendance %', 'Meeting hours', 'Outreach hours', 'Lettering']].concat(r.rows.map(function (x) {
        return [x.name, x.type, x.subteam, x.grad_year, x.tracked, x.attended, x.pct, x.hours, x.outreach, x.gaps ? x.gaps.join('; ') || 'Earned' : ''];
      })), 'season-report');
    } else if (kind === 'attendance') {
      var names = pur_names_(), events = {}, b = seasonBounds(season);
      db_all('Events').forEach(function (e) { events[e.event_id] = e; });
      var rows = db_all('Attendance').map(function (a) { var e = events[a.event_id]; return e ? { d: toYmd(eventTiming(e, TEAM_TZ).start), e: e, a: a } : null; })
        .filter(function (x) { return x && x.d >= b.start && x.d < b.end; }).sort(function (x, y) { return x.d.localeCompare(y.d); });
      subject = 'Attendance';
      file = csv([['Date', 'Event', 'Name', 'RSVP', 'Checked in', 'Checked out', 'Hours', 'Note']].concat(rows.map(function (x) {
        return [x.d, x.e.title, names[x.a.person_id], x.a.rsvp, x.a.checked_in_at ? formatAt(new Date(x.a.checked_in_at), TEAM_TZ) : '', x.a.checked_out_at ? formatAt(new Date(x.a.checked_out_at), TEAM_TZ) : '', x.a.hours_credited, x.a.note];
      })), 'attendance');
    } else if (kind === 'contacts') {
      var people = rosterRows(db_all('People'), db_all('Accounts'), db_all('Households'), Number(season));
      var cols = ['first', 'last', 'preferred_name', 'grad_year', 'subteam', 'team_email', 'personal_email', 'phone', 'g1_first', 'g1_last', 'g1_email', 'g1_phone', 'g2_first', 'g2_last', 'g2_email', 'g2_phone'];
      subject = 'Contact list';
      file = csv([cols].concat(people.map(function (p) { return cols.map(function (c) { return p[c]; }); })), 'contacts');
    } else if (kind === 'purchases_pdf') {
      var ps = pur_all_().filter(function (p) { return seasonOf(p._ymd) === season; }).map(function (p) { return Object.assign({}, p, { order_date: pur_ymd_(p.order_date) }); });
      subject = 'Purchases';
      file = Utilities.newBlob(purchasesHtml(ps, pur_names_(), season), 'text/html', 'purchases').getAs('application/pdf').setName('purchases-' + season + '.pdf');
    } else throw new Error('USER: Unknown export.');
    staff_email_([access.email], 'BBQ Robotics: ' + subject + ', season ' + season, {
      audience: 'staff', title: subject + ', season ' + season,
      intro: 'The file you asked for is attached.',
      blocks: [kind === 'contacts' ? { callout: 'It has family contact details. Please delete it when you are done.', tone: 'warn' } : null]
    }, [file]);
    return { to: access.email };
  });
}

// ---------- Bank deposits ----------

function dep_dues_() {
  var season = mem_season_(), people = staff_peopleById_(), houses = {};
  Object.keys(people).forEach(function (id) { var p = people[id]; if (p.household_id) (houses[p.household_id] = houses[p.household_id] || []).push({ first: p.first, last: p.last }); });
  return db_where('Dues', function (d) { return String(d.season) === season; }).map(function (d) {
    var p = people[d.person_id] || {};
    return { dues_id: d.dues_id, name: staff_name_(p), balance: money(d.balance), names: p.household_id ? houses[p.household_id] : [{ first: p.first, last: p.last }] };
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function api_deposits(sessionId) {
  return api_wrap_(function () {
    auth_require(sessionId, ['manager', 'admin']);
    var dues = dep_dues_(), names = {};
    dues.forEach(function (d) { names[d.dues_id] = d.name; });
    var all = db_all('Deposits').map(function (d) { return { deposit_id: d.deposit_id, date: toYmd(d.date), amount: money(d.amount), description: d.description, status: d.status, dues_id: d.dues_id, name: names[d.dues_id] || '' }; });
    return {
      open: all.filter(function (d) { return d.status === 'new'; }).map(function (d) { return Object.assign(d, { suggestions: suggestDues(d, dues) }); }),
      done: all.filter(function (d) { return d.status !== 'new'; }).slice(-60).reverse(),
      dues: dues.map(function (d) { return { dues_id: d.dues_id, name: d.name, balance: d.balance }; })
    };
  });
}

function api_depositsImport(sessionId, text) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    if (String(text || '').length > 2000000) throw new Error('USER: That file is too big. Export one season at a time.');
    var parsed = parseDeposits(parseCsv(text)), added = 0;
    if (parsed.error) throw new Error('USER: ' + parsed.error);
    db_withLock(function () {
      var have = {}; db_all('Deposits').forEach(function (d) { have[d.source_key] = true; });
      var fresh = parsed.rows.filter(function (r) { return !have[r.source_key]; });
      added = fresh.length;
      db_insertMany('Deposits', fresh.map(function (r) { return Object.assign({ status: 'new' }, r); }), access.email);
    });
    return { added: added, known: parsed.rows.length - added, skipped: parsed.skipped };
  });
}

// duesId: count the deposit toward those dues. '' with ignore: it is not dues. undo: put it back in the list.
function api_depositDecide(sessionId, depositId, what, duesId) {
  return api_wrap_(function () {
    var access = staff_require_(sessionId, ['manager', 'admin']);
    db_withLock(function () {
      var d = db_get('Deposits', depositId);
      if (!d) throw new Error('USER: That deposit is gone.');
      if (what === 'undo') {
        if (d.status === 'matched') {
          var was = db_get('Dues', d.dues_id);
          if (was) {
            var paid = Math.max(0, Math.round((Number(was.amount_paid) - Number(d.amount)) * 100) / 100);
            db_update('Dues', was.dues_id, duesPatch({ amount_due: Number(was.amount_due) || 0, amount_paid: paid, method: was.method || 'other', paid_date: toYmd(was.paid_date) || toYmd(d.date), scholarship: was.scholarship }).patch, access.email);
          }
        }
        return db_update('Deposits', depositId, { status: 'new', dues_id: '', matched_by: '' }, access.email);
      }
      if (d.status !== 'new') throw new Error('USER: That deposit was already handled.');
      if (what === 'ignore') return db_update('Deposits', depositId, { status: 'ignored', matched_by: access.email }, access.email);
      var row = db_get('Dues', duesId);
      if (what !== 'match' || !row) throw new Error('USER: Choose whose dues this pays.');
      db_update('Dues', duesId, duesAddPayment(row, d.amount, 'zelle', toYmd(d.date)), access.email);
      db_update('Deposits', depositId, { status: 'matched', dues_id: duesId, matched_by: access.email }, access.email);
    });
    return {};
  });
}
