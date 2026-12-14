// Made-up people and records for scripts/preview.js, in the shapes the api_ endpoints return. Runs in the browser.
(function () {
  var ROLE = window.PREVIEW_ROLE, DAY = 86400000;
  var ROLES = { manager: ['mentor', 'manager', 'admin'], expired: ['manager'], mentor: ['mentor'], student: ['student'], parent: ['parent'], new: ['parent'] };
  var staff = ROLE === 'manager' || ROLE === 'mentor', manager = ROLE === 'manager';
  var ymd = function (n) { return new Date(Date.now() + n * DAY).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); };
  var at = function (n, h) { return new Date(Date.parse(ymd(n) + 'T00:00:00-06:00') + h * 3600000).toISOString(); };
  var copy = function (x) { return JSON.parse(JSON.stringify(x)); };

  var FIRST = 'Maya Leo Priya Jordan Ava Noah Zoe Sam Ethan Lily Omar Grace Mateo Hannah Ravi Chloe Diego Nora Felix Ivy Marcus Tessa Kenji Elena'.split(' ');
  var LAST = 'Rodriguez Rodriguez Patel Lee Nguyen Green Kim Torres Walker Chen Hassan Okafor Silva Schmidt Iyer Bennett Morales Fitzgerald-Montgomery Brandt Santos Hill Vaughn Sato Petrov'.split(' ');
  var SUB = ['Programming', 'Build', 'Design', 'Electrical', 'Business', ''];
  var ITEMS = ['Registration', 'FIRST consent', 'Media release', 'Handbook', 'Code of conduct', 'Emergency info', 'Insurance', 'Medical consent', 'Dues', 'Team account', 'Discord linked'];
  var students = FIRST.map(function (f, i) {
    var id = 'P-' + String(i + 1).padStart(4, '0');
    return { person_id: id, name: f + ' ' + LAST[i], first: f, last: LAST[i], subteam: SUB[i % 6], i: i, grad_year: 2027 + i % 4,
      items: ITEMS.map(function (l, k) { var ok = i % 4 === 0 || (i * 7 + k * 5) % 11 > 3; return { key: 'k' + k, label: l, ok: ok, detail: !ok && l === 'FIRST consent' ? 'Done on the FIRST dashboard; a manager marks it here.' : '' }; }) };
  });
  var mentors = ['Dana Kessler', 'Raj Pillai', 'Corinne Webb'].map(function (n, i) { return { person_id: 'P-010' + i, name: n }; });
  var ME = { manager: 'P-0100', expired: 'P-0100', mentor: 'P-0101', student: 'P-0002', parent: 'P-0200', new: '' }[ROLE];
  var mine = ROLE === 'parent' ? ['P-0001', 'P-0002'] : ME ? [ME] : [];
  var nameOf = function (id) { var p = students.concat(mentors, [{ person_id: 'P-0200', name: 'Elena Rodriguez' }]).filter(function (x) { return x.person_id === id; })[0]; return p ? p.name : ''; };

  function ev(id, n, h1, h2, title, o) {
    o = o || {};
    var day = o.days != null;
    var team = !o.role;
    return { event_id: id, calendar_role: o.role || 'team_meeting', title: title, location: o.where === undefined ? 'Shop' : o.where, description: o.desc || '', link: 'https://calendar.google.com/', type: 'hourly', status: o.status || 'active',
      start: at(n, day ? 0 : h1), end: at(day ? n + o.days : n, day ? 0 : h2), date: day ? ymd(n) : '', hours: 3, required: !o.optional, takes_attendance: team && !o.parent, rsvp_open: n >= 0,
      rsvps: team && !o.parent ? mine.map(function (p, i) { return { person_id: p, name: nameOf(p), rsvp: i + n === 0 ? 'attending' : 'no_response' }; }) : [], meal: o.meal || null };
  }
  var comp = ev('E-0109', 26, 0, 0, 'Scrimmage weekend', { days: 2, where: 'Greenville ISD fieldhouse', parent: true });
  comp.days = [ev('E-0110', 26, 0, 0, 'Scrimmage weekend', { days: 1 }), ev('E-0111', 27, 0, 0, 'Scrimmage weekend', { days: 1 })];
  var events = [
    ev('E-0100', -3, 18, 21, 'Build meeting'),
    ev('E-0101', 0, 18, 21, 'Build meeting', { desc: 'Drivetrain assembly and swerve testing.\nBring safety glasses.' }),
    ev('E-0102', 2, 18, 21, 'Build meeting and team dinner', { meal: { slot_id: 'S-0001', headcount: 18, note: '2 dietary needs, see lead mentor', provider: '', mine: false } }),
    ev('E-0103', 3, 16, 18, 'Library robot demo', { optional: true, where: 'Public library' }),
    ev('E-0104', 4, 19, 20, 'Parent night', { status: 'cancelled' }),
    ev('E-0105', 6, 10, 16, 'Open shop', { optional: true, meal: { slot_id: 'S-0002', headcount: 9, note: '', provider: 'Patel family', mine: false } }),
    ev('E-0106', 9, 0, 0, 'School closed: winter break', { days: 12, role: 'informational', where: '' }),
    ev('E-0108', 24, 11, 13, 'Kickoff stream', { role: 'informational', where: '' }), comp
  ].concat(staff ? [ev('E-0107', 8, 19, 20, 'Mentor planning call', { role: 'mentor', where: 'Google Meet' })] : []);
  events.sort(function (a, b) { return a.start.localeCompare(b.start); });

  function profile(id) {
    var s = students.filter(function (x) { return x.person_id === id; })[0];
    if (ROLE === 'new') return { needsRegistration: true, people: [] };
    var base = { accounts: [{ service: 'workspace', handle: 'someone@team2714.com', status: 'active' }, { service: 'discord', handle: 'gear_goblin', status: 'requested' }, { service: 'github', handle: 'gearhead-dev', status: 'invited' }, { service: 'onshape', handle: 'someone@example.com', status: 'mentor_task' }],
      attendance: { tracked: 16, attended: 14, hours: 41.5 }, requests: s ? [{ id: 'R-0031', kind: 'Purchase', title: 'Bearing blocks x4', status: 'ordered' }, { id: 'J-0207', kind: 'Fab job', title: 'Intake side plate', status: 'in_progress' }] : [], canRegister: ROLE === 'parent' || manager, household_id: 'H-0001', canLinkDiscord: id === ME, discordLinked: false };
    if (!s) return Object.assign(base, { person: { person_id: id, name: nameOf(id), first: nameOf(id).split(' ')[0], type: ROLE === 'parent' ? 'parent' : 'mentor', subteam: '', phone: '(512) 555-0142', personal_email: 'someone@example.com' }, accounts: base.accounts.slice(0, 2), canLinkDiscord: ROLE !== 'parent',
      address: ROLE === 'parent' ? '100 Example Lane, Austin TX' : '', family: ROLE === 'parent' ? [0, 1].map(function (i) { return { person_id: students[i].person_id, name: students[i].name, type: 'student' }; }) : null });
    return Object.assign(base, { person: { person_id: id, name: s.name, first: s.first, last: s.last, type: 'student', subteam: s.subteam, grade: 12 - (s.grad_year - 2027), grad_year: s.grad_year, years_on_team: 2, school: 'Example High School', school_district: 'Example ISD', pronouns: '', team_email: s.first.toLowerCase() + '@team2714.com', personal_email: s.first.toLowerCase() + '@example.com', phone: '(512) 555-0110' },
      checklist: s.items, registrationDue: ymd(12), canEmergencyCard: manager, canLinkDiscord: ROLE !== 'mentor', application: { subteam_interest: 'Programming (strong), Design (some)', leadership_interest: 'Yes', prior_robotics: 'FLL for 2 years' },
      address: '100 Example Lane, Austin TX', family: [{ person_id: 'P-0200', name: 'Elena Rodriguez', type: 'parent', phone: '(512) 555-0142', email: 'elena@example.com' }, { person_id: 'P-0001', name: 'Maya Rodriguez', type: 'student' }] });
  }

  function req(n, item, vendor, qty, price, status, line, priority, o) {
    var acts = { submitted: manager ? ['lead_review', 'approve', 'reject', 'cancel'] : [], lead_review: manager ? ['approve', 'reject'] : [], approved: manager ? ['cart', 'order', 'reject', 'cancel'] : [], in_cart: manager ? ['uncart', 'order'] : [], ordered: ['receive'], received: manager ? ['close'] : [] }[status] || [];
    return Object.assign({ req_id: 'R-00' + n, item: item, vendor: vendor, part_number: vendor.slice(0, 3).toUpperCase() + '-' + n + '41', link: 'https://example.com/part', qty: qty, unit_price: price, shipping: 8, total: qty * price + 8, budget_line: line, priority: priority, need_by: ymd(5), why: 'Needed to finish the drivetrain this week.', subteam: 'Build', status: status, requester: students[n % 24].name, mine: n % 3 === 0,
      approver: ['submitted', 'lead_review'].indexOf(status) < 0 ? 'Dana Kessler' : '', card_holder: '', order_number: status === 'ordered' || status === 'received' ? '114-20' + n : '', order_date: ymd(-3), tracking: '', received_date: '', receipt_link: '', submitted: ymd(-5), comments: [{ by: 'Raj Pillai', at: ymd(-4), text: 'We have two of these in bin C-02, do we still need all of them?' }], actions: acts, warning: '', duplicates: [] }, o || {});
  }
  var requests = [req(39, 'NEO Vortex motors', 'REV', 4, 90, 'submitted', 'Robot', 'blocking', { warning: 'This puts Robot at 92 percent of its budget.' }), req(38, 'Aluminum tube stock, 2x1x0.125', 'McMaster-Carr', 6, 31.5, 'submitted', 'Robot', 'this_week', { duplicates: ['R-0035'] }), req(37, 'Pool noodles for bumpers', 'Amazon', 10, 3.25, 'lead_review', 'Spares', 'nice_to_have'),
    req(36, 'MAXSwerve module', 'REV', 2, 325, 'approved', 'Robot', 'blocking'), req(35, 'Ferrule crimp kit', 'DigiKey', 1, 42, 'in_cart', 'Tools', 'this_week'), req(34, 'Outreach table cover', 'Other', 1, 118, 'ordered', 'Outreach', 'nice_to_have'), req(33, 'Planetary gearbox', 'AndyMark', 3, 74.5, 'received', 'Robot', 'this_week'), req(32, 'Shop towels', 'Amazon', 2, 18, 'closed', 'Shop', 'nice_to_have'), req(31, 'RGB light strips', 'Amazon', 8, 22, 'rejected', 'Robot', 'nice_to_have')];
  var budget = [['Robot', 4000, 1350, 2330], ['Spares', 1200, 120, 240], ['Tools', 600, 42, 460], ['Outreach', 500, 126, 60], ['Travel', 6000, 0, 0], ['Shop', 300, 0, 342]].map(function (b) { var u = b[2] + b[3]; return { line: b[0], allocated: b[1], committed: b[2], spent: b[3], remaining: b[1] - u, pct: Math.round(u / b[1] * 100), warn: u >= .8 * b[1], over: u > b[1] }; });

  var machines = [['M-0001', 'Printer 1', '3D print'], ['M-0002', 'Printer 2', '3D print'], ['M-0003', 'Laser cutter', 'Laser'], ['M-0004', 'CNC router', 'CNC router'], ['M-0005', 'Manual lathe', 'Lathe']].map(function (m, i) {
    return { machine_id: m[0], name: m[1], processes: m[2], location: i < 3 ? 'Print room' : 'Main shop', status: i === 3 ? 'maintenance' : 'up', maintenance_note: i === 3 ? 'Spindle bearing is loud. Waiting on a part.' : '', howto_link: i < 3 ? 'https://example.com/howto' : '', queue: [], operators: i === 4 ? [] : [students[i], students[i + 1], students[i + 5]].map(function (s) { return { person_id: s.person_id, name: s.name }; }) };
  });
  function job(n, name, process, machine, qty, material, status, o) {
    return Object.assign({ job_id: 'J-0' + n, name: name, project_id: 'PJ-' + (n % 3 + 1), process: process, machine_id: machine, qty: qty, material: material, color: '', due: ymd(n % 5), priority: 'normal', designer_notes: '', file_folder: 'https://drive.google.com/', onshape_url: 'https://cad.onshape.com/', part_number: '2714-27-0' + n, status: status, queue_position: '', assignee_id: '', assignee: '', requester: students[n % 24].name, mine: false, bin_location: '', send_back_reason: '', released: ymd(-2), warnings: [] }, o || {});
  }
  var jobs = [job(207, 'Intake side plates', 'CNC router', 'M-0004', 2, '6061 aluminum, 1/4 in', 'backlog', { priority: 'high' }), job(208, 'Camera mount v3', '3D print', '', 1, 'PETG', 'backlog', { color: 'Black', designer_notes: 'Print flat side down.\n40% infill.' }), job(209, 'Cable chain links', '3D print', 'M-0001', 40, 'PLA+', 'backlog', { queue_position: 1, due: ymd(-1) }),
    job(204, 'Swerve module covers', '3D print', 'M-0002', 4, 'PETG', 'in_progress', { assignee_id: 'P-0001', assignee: 'Maya Rodriguez', color: 'Orange' }), job(203, 'Encoder brackets', '3D print', 'M-0001', 4, 'Nylon CF', 'in_progress', { assignee_id: 'P-0002', assignee: 'Leo Rodriguez', mine: ROLE === 'student', send_back_reason: 'Mounting holes are 0.5 mm small. Reprint with hole compensation.' }),
    job(202, 'Bumper number plates', 'Laser', 'M-0003', 4, 'Plywood, 1/8 in', 'review', { assignee: 'Zoe Kim' }), job(201, 'Drivetrain spacers', 'Lathe', 'M-0005', 16, 'Delrin', 'done', { assignee: 'Omar Hassan', bin_location: 'B-04' })];
  function queues() { machines.forEach(function (m) { m.queue = m.status === 'maintenance' ? [] : jobs.filter(function (j) { return j.status === 'backlog' && (j.machine_id === m.machine_id || (!j.machine_id && m.processes === j.process)); }).map(function (j) { return j.job_id; }); }); return machines; }

  var prov = [['P-0003', 'discord', 'add_role', 'Student', 'Active student'], ['P-0004', 'workspace', 'create_user', 'jordan.lee@team2714.com', 'No team email yet'], ['P-0005', 'groups', 'add_group', 'students@team2714.com', 'Active student'], ['P-0100', 'groups', 'remove_group', 'business@team2714.com', 'Not on that subteam']].map(function (r, i) { return { prov_id: 'V-' + i, person: nameOf(r[0]), service: r[1], action: r[2], target: r[3], member: i === 2 ? 'ava@team2714.com' : '', reason: r[4], status: i === 2 ? 'approved' : 'pending', result: '', updated: ymd(-1) }; });
  var posts = [{ post_id: 'C-3', title: 'Build meeting', when: 'Today, 6 to 9 pm', status: 'open', cutoff: 'Tomorrow, 12:00 am', last_error: '', link: 'https://discord.com/' }, { post_id: 'C-2', title: 'Open shop', when: 'Yesterday, 10 am to 4 pm', status: 'failed', cutoff: 'Today, 12:00 am', last_error: '1 person who reacted is not on the roster.', link: 'https://discord.com/' }, { post_id: 'C-1', title: 'Build meeting', when: '3 days ago, 6 to 9 pm', status: 'closed', cutoff: '', last_error: '', link: 'https://discord.com/' }];
  var roles = [{ email: 'dana@team2714.com', roles: 'mentor, manager, admin', name: 'Dana Kessler' }, { email: 'raj@example.com', roles: 'mentor', name: 'Raj Pillai' }, { email: 'priya@team2714.com', roles: 'student, student_lead', name: 'Priya Patel' }, { email: 'someone.new@example.com', roles: 'mentor', name: '' }];
  var kiosk = {};
  var config = { season: '2027', timezone: 'America/Chicago', discord_posting: 'on', summary_email_parents: 'off', checkin_hourly_hours_before: '4', weekly_summary_time: 'SUN 12:00', laser_approved_materials: 'Plywood, acrylic, MDF, cardboard, paper', registration_due: ymd(12), dues_amount: '350' };
  var find = function (list, k, v) { return list.filter(function (x) { return x[k] === v; })[0]; };
  function card(s) {
    return { person_id: s.person_id, name: s.name, legal_name: s.name, grad_year: s.grad_year, warnings: s.i % 4 ? ['Medical consent is missing for this season.'] : [], contacts: [{ name: 'Elena ' + s.last, relation: 'Mother', phone: '(512) 555-0142', tel: 'tel:+15125550142' }, { name: 'Carlos ' + s.last, relation: 'Father', phone: '(512) 555-0187', tel: 'tel:+15125550187' }],
      medical: { allergies: 'Sample allergy', medications: 'Sample medication', conditions: 'None', physician: 'Dr. Example, (512) 555-0100', preferred_hospital: 'Example Hospital' }, insurance: { carrier: 'Example Health', policy_holder: 'Elena ' + s.last, member_id: 'SAMPLE-000', group_number: '000', has_card_photo: true }, consent: s.i % 4 ? null : { medical_authorization: true, guardian_name: 'Elena ' + s.last, expires_on: ymd(250), travel_consent: true } };
  }

  var API = {
    api_me: function () { return { known: true, email: ROLE + '@example.com', person_id: ME, roles: ROLES[ROLE], mentorViewOnly: false, chaperoneActive: false }; },
    api_signOut: function () { return null; },
    api_home: function () {
      if (ROLE === 'expired') throw new Error('SESSION_EXPIRED');
      var who = function (id) { var d = profile(id), p = d.person; return { person_id: p.person_id, name: p.name, first: p.first, type: p.type, subteam: p.subteam, checklist: d.checklist || [], due: d.registrationDue || '', attendance: d.attendance, requests: d.requests, needsDiscord: d.canLinkDiscord }; };
      var T = function (label, count, href, tone) { return { label: label, count: count, href: href, tone: tone }; };
      var ready = students.filter(function (s) { return s.items.every(function (i) { return i.ok; }); }).length;
      return { needsRegistration: ROLE === 'new', me: ME ? who(ME) : null, students: ROLE === 'parent' ? mine.map(who) : [], events: events.filter(function (e) { return e.status !== 'cancelled' && new Date(e.end) > new Date(); }).slice(0, 5), isFamily: ROLE === 'parent',
        readiness: staff ? { total: 24, ready: ready, gaps: ITEMS.map(function (l, k) { return { label: l, count: students.filter(function (s) { return !s.items[k].ok; }).length }; }).sort(function (a, b) { return b.count - a.count; }) } : null,
        todos: manager ? [T('Attendance posts that failed to close', 1, '#attendance', 'bad'), T('Purchase requests to approve', 3, '#purchases', 'warn'), T('Fab jobs to review', 1, '#fab', 'warn'), T('Machines down', 1, '#fab/machines', 'bad'), T('Account changes to approve', 3, '#provisioning', 'info')] : ROLE === 'student' ? [T('Parts of yours sent back', 1, '#fab', 'bad')] : [] };
    },
    api_calendar: function () { return { events: events, canRsvp: true, isFamily: ROLE === 'parent' }; },
    api_rsvp: function (e, p, v) { if (e === 'E-0103') throw new Error('RSVP for this event just closed.'); events.concat(comp.days).forEach(function (x) { if (x.event_id === e) find(x.rsvps, 'person_id', p).rsvp = v; }); },
    api_mealSignup: function (id, take) { events.forEach(function (e) { if (e.meal && e.meal.slot_id === id) { e.meal.provider = take ? 'Rodriguez family' : ''; e.meal.mine = take; } }); },
    api_profile: function (id) { return profile(id || ME); },
    api_updateHandles: function () { return null; },
    api_readiness: function () { return { items: ITEMS.map(function (l, k) { return { key: 'k' + k, label: l }; }), rows: students, total: students.length }; },
    api_roster: function () {
      return { season: '2027', shirts: [{ size: 'S', count: 5 }, { size: 'M', count: 9 }, { size: 'L', count: 7 }, { size: 'XL', count: 3 }], rows: students.map(function (s) {
        return { person_id: s.person_id, first: s.first, last: s.last, grade: 12 - (s.grad_year - 2027), grad_year: s.grad_year, years_on_team: s.i % 3 + 1, school: 'Example High School', school_district: 'Example ISD', subteam: s.subteam, subteam_interest: 'Build (strong)', leadership_interest: s.i % 2 ? 'Yes' : '', prior_robotics: 'FLL', shirt_size: 'SML'[s.i % 3], team_email: s.first.toLowerCase() + '@team2714.com', personal_email: s.first.toLowerCase() + '@example.com', phone: '(512) 555-01' + (10 + s.i), discord: s.first.toLowerCase() + '_bot', github: '', g1_first: 'Elena', g1_last: s.last, g1_email: 'elena@example.com', g1_phone: '(512) 555-0142', g2_first: '', g2_last: '', g2_email: '', g2_phone: '' };
      }) };
    },
    api_emergencyList: function () { return students; }, api_emergencyCard: function (id) { return card(find(students, 'person_id', id)); }, api_emergencyCardsAll: function () { return students.slice(0, 4).map(card); },
    api_purchases: function () { return { me: ME, isManager: manager, season: '2027', vendors: ['REV', 'AndyMark', 'WCP', 'McMaster-Carr', 'DigiKey', 'Amazon', 'Other'], lines: ['Robot', 'Spares', 'Tools', 'Outreach', 'Travel', 'Shop'], priorities: ['blocking', 'this_week', 'nice_to_have'], subteams: SUB.slice(0, 5), requests: requests, budget: staff ? budget : undefined, cardHolders: mentors, reimbursements: [{ reimb_id: 'B-1', person: 'Raj Pillai', req_id: 'R-0030', amount: 46.2, receipt_link: '' }] }; },
    api_purchaseSubmit: function (f) { if (!f.item || !f.vendor) return { errors: { item: f.item ? '' : 'Say what to buy.', vendor: 'Pick a vendor.' } }; if (f.part_number === 'dupe' && !f.confirmDuplicate) return { duplicates: ['R-0038'] }; requests.unshift(req(40, f.item, f.vendor, Number(f.qty), Number(f.unit_price) || 1, 'submitted', f.budget_line, f.priority, { mine: true })); return { req_id: 'R-0040' }; },
    api_purchaseAction: function (id, a, f) { var p = find(requests, 'req_id', id); if (a === 'order' && !f.card_holder_id) return { errors: { card_holder_id: 'x' } }; if (a === 'comment') { p.comments.push({ by: 'You', at: ymd(0), text: f.text }); return {}; } p.status = { lead_review: 'lead_review', approve: 'approved', reject: 'rejected', cancel: 'cancelled', cart: 'in_cart', uncart: 'approved', order: 'ordered', receive: 'received', close: 'closed' }[a]; p.actions = []; return {}; },
    api_budgetSave: function (l, v) { find(budget, 'line', l).allocated = Number(v); }, api_reimbursePaid: function () { return null; }, api_purchaseExport: function () { return { count: 9, to: 'you@example.com' }; },
    api_fab: function () { return { me: ME, isLead: staff, isMentor: staff, trained: ['M-0001'], projects: [{ project_id: 'PJ-1', name: 'Intake' }, { project_id: 'PJ-2', name: 'Drivetrain' }, { project_id: 'PJ-3', name: 'Miscellaneous' }], processes: ['3D print', 'CNC router', 'Laser', 'Lathe'], laserMaterials: ['Plywood', 'Acrylic', 'MDF', 'Cardboard', 'Paper'], machines: queues(), jobs: jobs, people: students, metrics: staff ? { processes: [{ process: '3D print', done: 31, avgHoursToDone: 20.4, sendBackRate: 9 }, { process: 'Laser', done: 12, avgHoursToDone: 6.1, sendBackRate: 0 }], partsPerWeek: [['2026-W46', 12], ['2026-W47', 31], ['2026-W48', 8], ['2026-W49', 44], ['2026-W50', 27]].map(function (w) { return { week: w[0], parts: w[1] }; }) } : null }; },
    api_fabMove: function (id, a, f) { var j = find(jobs, 'job_id', id); j.status = { claim: 'in_progress', unclaim: 'backlog', finish: 'review', accept: 'done', send_back: 'in_progress' }[a]; if (a === 'claim') { j.machine_id = f.machine_id; j.assignee_id = ME; j.assignee = nameOf(ME); } if (a === 'unclaim') j.assignee = j.assignee_id = ''; if (f.bin_location) j.bin_location = f.bin_location; if (f.reason) j.send_back_reason = f.reason; },
    api_fabRelease: function (f) { if (!f.name) return { errors: { name: 'Give the part a name.' } }; var ok = /\/v\//.test(f.onshape_url); return { job_id: ok ? 'J-0210' : '', checks: [{ ok: ok, level: 'block', msg: 'The link is a saved version' }, { ok: true, level: 'block', msg: 'Part number is set' }, { ok: false, level: 'warn', msg: 'No description' }] }; },
    api_fabPosition: function (id, m, p) { var j = find(jobs, 'job_id', id); j.machine_id = m; j.queue_position = p; }, api_fabMachineStatus: function (id, st, note) { var m = find(machines, 'machine_id', id); m.status = st; m.maintenance_note = note; }, api_fabMachineSave: function (m) { if (m.machine_id) Object.assign(find(machines, 'machine_id', m.machine_id), m); },
    api_fabTrain: function (mid, pid, on) { var m = find(machines, 'machine_id', mid); m.operators = m.operators.filter(function (o) { return o.person_id !== pid; }).concat(on ? [{ person_id: pid, name: nameOf(pid) }] : []); }, api_fabProject: function () { return null; },
    api_kiosk: function () { return { event_id: 'E-0101', events: [{ event_id: 'E-0101', title: 'Build meeting', when: 'Today, 6:00 to 9:00 pm' }], people: students.concat(mentors).map(function (p) { var k = kiosk[p.person_id]; return { person_id: p.person_id, name: p.name, type: p.i === undefined ? 'mentor' : 'student', state: k || '', at: k ? '6:04 pm' : '' }; }) }; },
    api_kioskTap: function (e, id) { kiosk[id] = kiosk[id] === 'in' ? 'out' : 'in'; return { name: nameOf(id), action: kiosk[id], at: '6:04 pm' }; },
    api_checkinPosts: function () { return { discordOn: true, tokenSet: true, posts: posts }; }, api_rerunCutoff: function (id, force) { if (!force) return { ok: false, last_error: posts[1].last_error }; posts[1].status = 'closed'; posts[1].last_error = ''; return { ok: true }; }, api_discordMatch: function () { return { members: 41, linked: ['Ava Nguyen'], unlinked: 6 }; },
    api_rolesList: function () { return roles; }, api_rolesSet: function (email, r) { var row = find(roles, 'email', email); if (row) row.roles = r; else roles.push({ email: email, roles: r, name: '' }); roles = roles.filter(function (x) { return x.roles; }); },
    api_pendingInvites: function () { return [{ household_id: 'H-0040', signin_emails: 'newfamily@example.com', invited_at: ymd(-6) }]; }, api_inviteFamily: function () { return null; },
    api_provisioning: function () { return { open: prov.filter(function (r) { return r.status === 'pending' || r.status === 'approved'; }), recent: [Object.assign({}, prov[0], { status: 'done', result: 'Role added' }), Object.assign({}, prov[1], { status: 'failed', result: 'That address is taken' })], onshape: [{ account_id: 'A-1', name: 'Ava Nguyen', email: 'ava@example.com', type: 'student', subteam: 'Design' }], lastRun: { at: at(0, 2), errors: [] }, githubReady: false }; },
    api_provDecide: function (ids, d) { prov.forEach(function (r) { if (ids.indexOf(r.prov_id) >= 0) r.status = d === 'approve' ? 'approved' : 'skipped'; }); }, api_provRun: function () { var n = 0; prov.forEach(function (r) { if (r.status === 'approved') { r.status = 'done'; n++; } }); return { done: n, failed: 0, left: 0 }; }, api_provCheckNow: function () { return { added: 0, stale: 0, errors: [] }; }, api_onshapeDone: function () { return null; },
    api_rosterImport: function (t, commit) { if (!t) throw new Error('Paste the responses first.'); return { imported: commit, counts: { students: 3, guardians: 5, households: 3, skipped: 24, updated: 2 }, warnings: ['Row 4: the guardian email is the same as the student email, so no sign-in was made.'] }; },
    api_settingsGet: function () { return { config: Object.keys(config).map(function (k) { return { key: k, value: config[k] }; }), calendars: [{ id: 'c1', name: 'BBQ Robotics: Team Meetings', access: 'owner' }, { id: 'c2', name: 'BBQ Robotics: Informational', access: 'owner' }], roles: [{ role: 'team_meeting', label: 'Team Meetings (attendance is taken)', calendar_id: 'c1' }, { role: 'informational', label: 'Informational (closures, deadlines)', calendar_id: 'c2' }, { role: 'mentor', label: 'Mentor-only', calendar_id: '' }] }; },
    api_settingsSet: function (k, v) { config[k] = v; }, api_calendarAssign: function () { return null; },
    api_registrationGet: function () {
      var kid = function (i) { return { person_id: students[i].person_id, first: students[i].first, last: students[i].last, grad_year: students[i].grad_year, first_season: 2026, school: 'Example High School', school_district: 'Example ISD', subteam: students[i].subteam, shirt_size: 'M', handles: { discord: 'gear_goblin' }, has_emergency_on_file: i === 0, has_insurance_on_file: i === 0 }; };
      return { season: '2027', duesAmount: 350, subteams: SUB.slice(0, 5), shirtSizes: ['S', 'M', 'L', 'XL'], gradeOptions: [9, 10, 11, 12].map(function (g) { return { value: 2039 - g, label: g + 'th grade (class of ' + (2039 - g) + ')' }; }), firstSeasonOptions: [{ value: 2027, label: 'First season' }, { value: 2026, label: '2nd season (joined 2026)' }], handbookUrl: 'https://example.com/handbook', codeOfConductUrl: '', registrationDue: ymd(12),
        prefill: ROLE === 'new' ? null : { household: { household_id: 'H-0001', address: '100 Example Lane, Austin TX', preferred_language: 'English' }, guardians: [{ first: 'Elena', last: 'Rodriguez', personal_email: 'elena@example.com', phone: '(512) 555-0142', can_drive: true }], payment_contact_index: 0, students: [kid(0), kid(1)] } };
    },
    api_registrationSubmit: function (f) { return f.signature ? { saved: true } : { saved: false, errors: [{ field: 'signature', message: 'Type your name to sign.' }, { field: 'media_release', message: 'Choose yes or no for the media release.' }] }; }
  };

  // Stands in for google.script.run: same handler chaining, a short delay, and JSON copies like the real thing.
  function runner(ok, fail) {
    return new Proxy({}, { get: function (t, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, fail); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        var args = Array.prototype.slice.call(arguments, 1), res;
        try {
          if (!API[name]) throw new Error('No sample data for ' + name);
          var data = API[name].apply(null, args);
          res = { ok: true, data: data == null ? null : copy(data) };
        } catch (e) { res = { ok: false, error: e.message }; }
        setTimeout(function () { if (ok) ok(res); }, 250);
      };
    } });
  }
  window.google = { script: { run: runner(), url: { getLocation: function (f) { f({ hash: '' }); } }, history: { replace: function () {} } } };
})();
