// Fab queue (CLAUDE.md section 10): release, board, machine queues, claim, review, station view, #fab posts.
// Rules live in domain/fabRules.js.

var FAB_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];
var FAB_MENTOR_ROLES_ = ['mentor', 'manager', 'admin'];

function fab_isLead_(access) { return access.roles.some(function (r) { return FAB_LEAD_ROLES.indexOf(r) >= 0; }) && !(access.mentorViewOnly && !isManager(access) && !hasRole(access, 'student_lead')); }
function fab_isMentor_(access) { return (hasRole(access, 'mentor') && !access.mentorViewOnly) || isManager(access); }

function fab_iso_(v) { return v ? (v instanceof Date ? v : new Date(v)).toISOString() : ''; }
function fab_jobs_() { return db_all('FabJobs').map(function (j) { return Object.assign({}, j, { _released: fab_iso_(j.created_at) }); }); }
// Machine ids in People.trained_machines, upper-cased: older saves went through the lower-casing list helper.
function fab_ids_(s) { return fabList_(s).map(function (x) { return x.toUpperCase(); }); }
function fab_trained_(personId) { var p = personId && db_get('People', personId); return p ? fab_ids_(p.trained_machines) : []; }

// Miscellaneous is built in and cannot be removed.
function fab_ensureMisc_() {
  var misc = db_where('Projects', function (p) { return p.name === FAB_MISC_PROJECT; })[0];
  if (misc) return misc;
  var row;
  db_withLock(function () {
    misc = db_where('Projects', function (p) { return p.name === FAB_MISC_PROJECT; })[0];
    row = misc || db_insert('Projects', { name: FAB_MISC_PROJECT, archived: false }, 'system');
  });
  return row;
}

function fab_history_(job, from, to, actorId, reason) {
  db_insert('StatusHistory', { job_id: job.job_id, from_status: from || '', to_status: to, actor_id: actorId || '', reason: reason || '', at: new Date() }, 'fab');
}

// The whole board plus everything the page needs.
function api_fab(sessionId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    fab_ensureMisc_();
    var names = pur_names_();
    var since = Date.now() - 14 * 86400000;
    var jobs = fab_jobs_();
    var machines = db_all('Machines');
    var trainedBy = {};
    db_all('People').forEach(function (p) {
      fab_ids_(p.trained_machines).forEach(function (m) { (trainedBy[m] = trainedBy[m] || []).push({ person_id: p.person_id, name: names[p.person_id] }); });
    });
    var processes = {};
    machines.forEach(function (m) { fabList_(m.processes).forEach(function (p) { processes[p] = true; }); });
    return {
      me: access.person_id, isLead: fab_isLead_(access), isMentor: fab_isMentor_(access),
      trained: fab_trained_(access.person_id),
      projects: db_all('Projects').filter(function (p) { return !p.archived || p.archived === 'FALSE'; }).map(function (p) { return { project_id: p.project_id, name: p.name }; }),
      processes: Object.keys(processes).sort(),
      materials: Object.keys(processes).reduce(function (o, p) { o[p] = processMaterials(machines, p); return o; }, {}),
      kinds: Object.keys(FAB_KINDS).map(function (k) { return [k, FAB_KINDS[k].label]; }), presets: FAB_PRESETS, printUses: FAB_PRINT_USES,
      machines: machines.map(function (m) {
        return { machine_id: m.machine_id, name: m.name, processes: m.processes, location: m.location, status: m.status || 'up', maintenance_note: m.maintenance_note,
          kind: m.kind || '', materials: machineMaterials(m), materials_text: formatMaterialLines(machineMaterials(m)), max_size: m.max_size || '', notes: m.notes || '',
          howto_link: m.howto_link, queue: machineQueue(jobs, m).map(function (j) { return j.job_id; }),
          operators: (trainedBy[m.machine_id] || []).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }) };
      }),
      jobs: jobs.filter(function (j) { return j.status !== 'done' || new Date(j.updated_at).getTime() > since; }).map(function (j) {
        var checks = []; try { checks = JSON.parse(j.release_checks || '[]'); } catch (e) { checks = []; }
        return { job_id: j.job_id, name: j.name, project_id: j.project_id, process: j.process, machine_id: j.machine_id, qty: j.qty, material: j.material, color: j.color,
          due: j.due ? ymdOf(new Date(j.due), TEAM_TZ) : '', priority: j.priority, designer_notes: j.designer_notes, file_folder: j.file_folder, onshape_url: j.onshape_url,
          part_number: j.part_number, status: j.status, queue_position: j.queue_position, assignee_id: j.assignee_id, assignee: names[j.assignee_id] || '',
          requester: names[j.requester_id] || '', mine: j.requester_id === access.person_id, bin_location: j.bin_location, send_back_reason: j.send_back_reason,
          released: j._released.slice(0, 10), warnings: checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.msg; }),
          batch_id: j.batch_id || '', batch_name: j.batch_name || '', print_use: j.print_use || '', thickness: j.thickness || '', qty_done: Number(j.qty_done) || 0,
          needs_signoff: fabNeedsSignoff(j), signed_off_by: j.signoff_by ? names[j.signoff_by] || '' : '' };
      }),
      people: fab_isLead_(access) ? Object.keys(names).map(function (id) { return { person_id: id, name: names[id] }; }).filter(function (p) { return p.name; }).sort(function (a, b) { return a.name.localeCompare(b.name); }) : [],
      metrics: fab_isMentor_(access) ? fabMetrics(fab_jobs_(), db_all('StatusHistory')) : null
    };
  });
}

// Release parts to the board, one or many. shared: settings for every row (project_id, process, machine_id, material,
// other_material, print_use, thickness, color, due, priority, designer_notes, batch_name). rows: [{name, qty, part_number,
// link, and any shared field to override}]. All or nothing: returns {errors: {row: {field: msg}}, checks: {row: [...]}}
// when anything blocks, else {job_ids, batch_id, warnings: {row: [msg]}}. Two or more rows become one batch.
function api_fabReleaseMany(sessionId, shared, rows) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (!access.person_id) throw new Error('USER: Your account is not linked to a person on the roster.');
    shared = shared || {};
    rows = (rows || []).filter(function (r) { return r && (String(r.name || '').trim() || String(r.link || '').trim()); });
    if (!rows.length) throw new Error('USER: Add at least one part.');
    if (rows.length > 100) throw new Error('USER: Release at most 100 parts at a time.');
    var misc = fab_ensureMisc_(), machines = db_all('Machines');
    var errors = {}, checks = {}, warnings = {}, clean = [];
    var str = function (v, max) { return String(v == null ? '' : v).trim().slice(0, max || 500); };
    rows.forEach(function (r, i) {
      var pick = function (k, max) { var v = str(r[k], max); return v || str(shared[k], max); };
      var link = str(r.link || r.onshape_url || r.file_folder, 500);
      var onshape = /onshape\.com/i.test(link) ? link : str(r.onshape_url, 500);
      var files = onshape === link ? str(r.file_folder, 500) || str(shared.file_folder, 500) : link || str(shared.file_folder, 500);
      var c = { name: str(r.name, 120), project_id: pick('project_id', 20) || misc.project_id, process: pick('process', 60), machine_id: pick('machine_id', 20),
        qty: Number(r.qty || 1), material: pick('material', 80), other_material: pick('other_material', 60), print_use: pick('print_use', 20), thickness: pick('thickness', 20),
        color: pick('color', 40), due: pick('due', 10), priority: pick('priority', 20) || 'normal', designer_notes: pick('designer_notes', 1000),
        file_folder: files, onshape_url: onshape, part_number: str(r.part_number, 80) };
      var e = {};
      if (!c.name) e.name = 'Name the part.';
      if (!db_get('Projects', c.project_id)) e.project_id = 'Pick a project.';
      if (!c.process) e.process = 'Pick 3D print or a cutting process.';
      if (!(c.qty >= 1) || Math.floor(c.qty) !== c.qty || c.qty > 9999) e.qty = 'Quantity must be a whole number above 0.';
      if (c.due && !/^\d{4}-\d{2}-\d{2}$/.test(c.due)) e.due = 'Use a date.';
      if (c.file_folder && !/^https:\/\/\S+$/.test(c.file_folder)) e.file_folder = 'Paste a full link starting with https://';
      if (FAB_PRIORITIES.map(function (p) { return p[0]; }).indexOf(c.priority) < 0) c.priority = 'normal';
      var plan = fabPartPlan(c, machines);
      Object.keys(plan.errors).forEach(function (k) { if (!e[k]) e[k] = plan.errors[k]; });
      c.material = plan.material; c.print_use = plan.print_use; c.thickness = plan.thickness; c.needs_signoff = plan.needs_signoff;
      delete c.other_material;
      if (Object.keys(e).length) errors[i] = e;
      clean.push(c);
    });
    if (Object.keys(errors).length) return { errors: errors };
    var result;
    db_withLock(function () {
      var existing = db_all('FabJobs'), blocked = false;
      clean.forEach(function (c, i) {
        var rc = releaseChecks(c, existing.concat(clean.slice(0, i).map(function (x) { return { job_id: 'row ' + (clean.indexOf(x) + 1), part_number: x.part_number, status: 'backlog' }; })));
        checks[i] = rc.checks;
        if (rc.blocked) blocked = true;
        var w = rc.checks.filter(function (k) { return !k.ok && k.level === 'warn'; }).map(function (k) { return k.msg; });
        if (w.length) warnings[i] = w;
      });
      if (blocked) { result = { checks: checks }; return; }
      var batchName = str(shared.batch_name, 80), ids = [], batchId = '';
      clean.forEach(function (c, i) {
        var link = parseOnshapeUrl(c.onshape_url) || {};
        var row = db_insert('FabJobs', Object.assign({}, c, {
          requester_id: access.person_id, status: 'backlog', queue_position: '', assignee_id: '', qty_done: 0, signoff_by: '',
          batch_id: batchId, batch_name: clean.length > 1 ? batchName || (c.name + ' and ' + (clean.length - 1) + ' more') : '',
          onshape_document_id: link.documentId || '', onshape_version_id: link.wvmId || '', onshape_element_id: link.elementId || '',
          release_checks: JSON.stringify(checks[i])
        }), access.email);
        if (clean.length > 1 && !batchId) { batchId = row.job_id; db_update('FabJobs', row.job_id, { batch_id: batchId }, access.email); }
        fab_history_(row, '', 'backlog', access.person_id, '');
        ids.push(row.job_id);
      });
      result = { job_ids: ids, batch_id: batchId, warnings: warnings };
    });
    return result;
  });
}

// claim | unclaim | finish | accept | send_back. fields: {machine_id, assignee_id, bin_location, reason}.
function api_fabMove(sessionId, jobId, action, fields) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (access.mentorViewOnly && !isManager(access) && !hasRole(access, 'student')) throw new Error('USER: Your access is view-only until your screening is renewed.');
    fields = fields || {};
    var out = {};
    db_withLock(function () {
      var job = db_get('FabJobs', jobId);
      if (!job) throw new Error('USER: That job no longer exists.');
      var machineId = fields.machine_id || job.machine_id;
      var assignee = fields.assignee_id || '';
      if (assignee && assignee !== access.person_id && !fab_isLead_(access) && action === 'claim') assignee = '';
      var plan = planFabMove(action, job, {
        actorId: access.person_id, roles: access.roles, trained: fab_trained_(access.person_id),
        machine: machineId ? db_get('Machines', machineId) : null,
        assigneeId: assignee, assigneeTrained: assignee ? fab_trained_(assignee) : [], fields: fields
      });
      if (plan.error) throw new Error('USER: ' + plan.error);
      db_update('FabJobs', jobId, plan.patch, access.email);
      if (plan.patch.status !== job.status) fab_history_(job, job.status, plan.patch.status, access.person_id, plan.reason || '');
      out.status = plan.patch.status;
    });
    return out;
  });
}

// The same move on many jobs (a batch, or ticked cards). Each job is checked on its own; the ones that pass are saved.
// Returns {done: n, errors: [{job_id, name, msg}]}.
function api_fabMoveMany(sessionId, jobIds, action, fields) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (access.mentorViewOnly && !isManager(access) && !hasRole(access, 'student')) throw new Error('USER: Your access is view-only until your screening is renewed.');
    if (['claim', 'unclaim', 'finish', 'accept', 'send_back'].indexOf(action) < 0) throw new Error('USER: Unknown action.');
    jobIds = (jobIds || []).slice(0, 200);
    fields = fields || {};
    var out = { done: 0, errors: [] }, trained = fab_trained_(access.person_id);
    db_withLock(function () {
      jobIds.forEach(function (id) {
        var job = db_get('FabJobs', id);
        if (!job) return out.errors.push({ job_id: id, name: '', msg: 'No longer exists.' });
        var machineId = fields.machine_id || job.machine_id;
        var plan = planFabMove(action, job, { actorId: access.person_id, roles: access.roles, trained: trained,
          machine: machineId ? db_get('Machines', machineId) : null, assigneeId: '', assigneeTrained: [], fields: fields });
        if (plan.error) return out.errors.push({ job_id: id, name: job.name, msg: plan.error });
        db_update('FabJobs', id, plan.patch, access.email);
        fab_history_(job, job.status, plan.patch.status, access.person_id, plan.reason || '');
        out.done++;
      });
    });
    return out;
  });
}

// Pasted rows for the New parts page (rules in fabParseRows).
function api_fabParse(sessionId, text) {
  return api_wrap_(function () { auth_require(sessionId, FAB_ROLES_); return { rows: fabParseRows(String(text || '').slice(0, 50000)).slice(0, 100) }; });
}

// A mentor signs off on a job in a sign-off material (router aluminum) so it can be claimed.
function api_fabSignoff(sessionId, jobId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_MENTOR_ROLES_);
    if (!fab_isMentor_(access)) throw new Error('USER: Your access is view-only until your screening is renewed.');
    db_withLock(function () {
      var job = db_get('FabJobs', jobId);
      if (!job || !fabNeedsSignoff(job)) throw new Error('USER: That job does not need a sign-off.');
      db_update('FabJobs', jobId, { signoff_by: access.person_id }, access.email);
    });
    return {};
  });
}

// Mentors set a job's place in a machine's queue (position 0 or blank = not positioned; machine blank = process queue).
function api_fabPosition(sessionId, jobId, machineId, position) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_MENTOR_ROLES_);
    if (!fab_isMentor_(access)) throw new Error('USER: Your access is view-only until your screening is renewed.');
    db_withLock(function () {
      var job = db_get('FabJobs', jobId);
      if (!job || job.status !== 'backlog') throw new Error('USER: Only backlog jobs can be moved in a queue.');
      if (machineId) {
        var m = db_get('Machines', machineId);
        if (!m || !machineTakes(Object.assign({}, m, { status: 'up' }), job.process)) throw new Error('USER: That machine does not do ' + job.process + '.');
      }
      var pos = Number(position) > 0 ? Math.floor(Number(position)) : '';
      db_update('FabJobs', jobId, { machine_id: machineId || '', queue_position: machineId ? pos : '' }, access.email);
    });
    return {};
  });
}

// Add or edit a machine (mentors). Anyone on the fab roster can report a machine down with a note.
function api_fabMachineSave(sessionId, m) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_MENTOR_ROLES_);
    if (!fab_isMentor_(access)) throw new Error('USER: Your access is view-only until your screening is renewed.');
    m = m || {};
    var plan = planMachine(m);
    if (plan.errors) throw new Error('USER: ' + plan.errors[Object.keys(plan.errors)[0]]);
    var clean = Object.assign(plan.row, { location: String(m.location || '').trim().slice(0, 80), howto_link: String(m.howto_link || '').trim().slice(0, 500) });
    if (clean.howto_link && !/^https:\/\/\S+$/.test(clean.howto_link)) throw new Error('USER: The how-to link must start with https://');
    var count = m.machine_id ? 1 : Math.min(20, Math.max(1, Math.floor(Number(m.count) || 1)));
    db_withLock(function () {
      if (m.machine_id) return db_update('Machines', m.machine_id, clean, access.email);
      for (var i = 1; i <= count; i++) db_insert('Machines', Object.assign({ status: 'up' }, clean, { name: count > 1 ? clean.name + ' ' + i : clean.name }), access.email);
    });
    return {};
  });
}

function api_fabMachineStatus(sessionId, machineId, status, note) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (['up', 'maintenance'].indexOf(status) < 0) throw new Error('USER: Unknown status.');
    if (status === 'maintenance' && !String(note || '').trim()) throw new Error('USER: Say what is wrong with it.');
    if (status === 'up' && !fab_isMentor_(access) && !hasRole(access, 'student_lead')) throw new Error('USER: A lead or mentor puts a machine back in service.');
    db_withLock(function () {
      var patch = status === 'maintenance'
        ? { status: 'maintenance', maintenance_note: String(note).trim().slice(0, 500), reported_by: access.person_id, reported_at: new Date() }
        : { status: 'up', maintenance_note: '', last_service: new Date() };
      db_update('Machines', machineId, patch, access.email);
    });
    return {};
  });
}

// Mentors record who is trained on a machine (People.trained_machines).
function api_fabTrain(sessionId, machineId, personId, trained) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_MENTOR_ROLES_);
    if (!fab_isMentor_(access)) throw new Error('USER: Your access is view-only until your screening is renewed.');
    if (!db_get('Machines', machineId)) throw new Error('USER: Unknown machine.');
    db_withLock(function () {
      var p = db_get('People', personId);
      if (!p) throw new Error('USER: Unknown person.');
      var list = fab_ids_(p.trained_machines).filter(function (m) { return m !== machineId; });
      if (trained) list.push(machineId);
      db_update('People', personId, { trained_machines: list.join(', ') }, access.email);
    });
    return {};
  });
}

function api_fabProject(sessionId, name, archiveId) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (!fab_isLead_(access)) throw new Error('USER: Leads and mentors manage projects.');
    db_withLock(function () {
      if (archiveId) {
        var p = db_get('Projects', archiveId);
        if (!p) throw new Error('USER: Unknown project.');
        if (p.name === FAB_MISC_PROJECT) throw new Error('USER: Miscellaneous is built in and cannot be removed.');
        db_update('Projects', archiveId, { archived: true }, access.email);
        return;
      }
      var n = String(name || '').trim().slice(0, 80);
      if (!n) throw new Error('USER: Name the project.');
      if (db_where('Projects', function (x) { return String(x.name).toLowerCase() === n.toLowerCase() && !x.archived; }).length) throw new Error('USER: That project already exists.');
      db_insert('Projects', { name: n, archived: false }, access.email);
    });
    return {};
  });
}

// ---------- #fab notifications: every 15 minutes, posts new status changes and machine up/down changes ----------

function fabNotifications() {
  job_run('fabNotifications', function (ctx) {
    var props = PropertiesService.getScriptProperties();
    var channel = cfg_get('discord_channel_fab', '');
    var posting = !!channel && att_discordOn_();
    var num = function (id) { return Number(String(id || '').replace(/\D/g, '')) || 0; };
    var last = Number(props.getProperty('fab_last_history') || 0);
    var hist = db_all('StatusHistory').filter(function (h) { return num(h.history_id) > last; }).sort(function (a, b) { return num(a.history_id) - num(b.history_id); });
    var messages = [];
    hist.forEach(function (h) {
      var job = db_get('FabJobs', h.job_id); if (!job) return;
      var designer = db_get('People', job.requester_id) || {};
      var mention = designer.discord_user_id ? '<@' + designer.discord_user_id + '>' : mem_name_(designer).trim();
      messages.push({ text: fabNotice(job, h.from_status, h.to_status, mention, h.from_status === 'review' && h.to_status !== 'done' ? h.reason : ''), user: designer.discord_user_id });
    });
    var snap = {}; try { snap = JSON.parse(props.getProperty('fab_machine_status') || '{}'); } catch (e) { snap = {}; }
    var now = {};
    db_all('Machines').forEach(function (m) {
      var st = m.status || 'up'; now[m.machine_id] = st;
      if (snap[m.machine_id] && snap[m.machine_id] !== st) {
        messages.push({ text: st === 'maintenance' ? '**' + m.name + ' is down.** ' + (m.maintenance_note || '') + ' Its queue is paused.' : '**' + m.name + ' is back up.**' });
      }
    });
    if (posting) {
      messages.forEach(function (m) {
        discord_post(channel, { content: m.text, allowed_mentions: { users: m.user ? [String(m.user)] : [] } });
        ctx.done(1);
      });
    }
    if (hist.length) props.setProperty('fab_last_history', String(num(hist[hist.length - 1].history_id)));
    props.setProperty('fab_machine_status', JSON.stringify(now));
  }, { lock: false });
}
