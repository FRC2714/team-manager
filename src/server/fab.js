// Fab queue (CLAUDE.md section 10): release, board, machine queues, claim, review, station view, #fab posts.
// Rules live in domain/fabRules.js.

var FAB_ROLES_ = ['student', 'student_lead', 'mentor', 'manager', 'admin'];
var FAB_MENTOR_ROLES_ = ['mentor', 'manager', 'admin'];

function fab_isLead_(access) { return access.roles.some(function (r) { return FAB_LEAD_ROLES.indexOf(r) >= 0; }) && !(access.mentorViewOnly && !isManager(access) && !hasRole(access, 'student_lead')); }
function fab_isMentor_(access) { return (hasRole(access, 'mentor') && !access.mentorViewOnly) || isManager(access); }

function fab_iso_(v) { return v ? (v instanceof Date ? v : new Date(v)).toISOString() : ''; }
function fab_jobs_() { return db_all('FabJobs').map(function (j) { return Object.assign({}, j, { _released: fab_iso_(j.created_at) }); }); }
function fab_trained_(personId) { var p = personId && db_get('People', personId); return p ? parseList(p.trained_machines) : []; }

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
      parseList(p.trained_machines).forEach(function (m) { (trainedBy[m] = trainedBy[m] || []).push({ person_id: p.person_id, name: names[p.person_id] }); });
    });
    var processes = {};
    machines.forEach(function (m) { parseList(m.processes).forEach(function (p) { processes[p] = true; }); });
    return {
      me: access.person_id, isLead: fab_isLead_(access), isMentor: fab_isMentor_(access),
      trained: fab_trained_(access.person_id),
      projects: db_all('Projects').filter(function (p) { return !p.archived || p.archived === 'FALSE'; }).map(function (p) { return { project_id: p.project_id, name: p.name }; }),
      processes: Object.keys(processes).sort(),
      laserMaterials: configList(cfg_get('laser_approved_materials', ''), []),
      machines: machines.map(function (m) {
        return { machine_id: m.machine_id, name: m.name, processes: m.processes, location: m.location, status: m.status || 'up', maintenance_note: m.maintenance_note,
          howto_link: m.howto_link, queue: machineQueue(jobs, m).map(function (j) { return j.job_id; }),
          operators: (trainedBy[m.machine_id] || []).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }) };
      }),
      jobs: jobs.filter(function (j) { return j.status !== 'done' || new Date(j.updated_at).getTime() > since; }).map(function (j) {
        var checks = []; try { checks = JSON.parse(j.release_checks || '[]'); } catch (e) { checks = []; }
        return { job_id: j.job_id, name: j.name, project_id: j.project_id, process: j.process, machine_id: j.machine_id, qty: j.qty, material: j.material, color: j.color,
          due: j.due ? ymdOf(new Date(j.due), TEAM_TZ) : '', priority: j.priority, designer_notes: j.designer_notes, file_folder: j.file_folder, onshape_url: j.onshape_url,
          part_number: j.part_number, status: j.status, queue_position: j.queue_position, assignee_id: j.assignee_id, assignee: names[j.assignee_id] || '',
          requester: names[j.requester_id] || '', mine: j.requester_id === access.person_id, bin_location: j.bin_location, send_back_reason: j.send_back_reason,
          released: j._released.slice(0, 10), warnings: checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.msg; }) };
      }),
      people: fab_isLead_(access) ? Object.keys(names).map(function (id) { return { person_id: id, name: names[id] }; }).filter(function (p) { return p.name; }).sort(function (a, b) { return a.name.localeCompare(b.name); }) : [],
      metrics: fab_isMentor_(access) ? fabMetrics(fab_jobs_(), db_all('StatusHistory')) : null
    };
  });
}

// Release a part to the board. Returns {checks} when a check blocks, else {job_id, checks}.
function api_fabRelease(sessionId, input) {
  return api_wrap_(function () {
    var access = auth_require(sessionId, FAB_ROLES_);
    if (!access.person_id) throw new Error('USER: Your account is not linked to a person on the roster.');
    input = input || {};
    var s = function (k, max) { return String(input[k] == null ? '' : input[k]).trim().slice(0, max || 500); };
    var clean = { name: s('name', 120), project_id: s('project_id', 20), process: s('process', 60), machine_id: s('machine_id', 20), qty: Number(input.qty) || 0,
      material: s('material', 80), color: s('color', 40), due: s('due', 10), priority: s('priority', 20), designer_notes: s('designer_notes', 1000),
      file_folder: s('file_folder', 500), onshape_url: s('onshape_url', 500), part_number: s('part_number', 80) };
    var errors = {};
    if (!clean.name) errors.name = 'Name the part.';
    if (!db_get('Projects', clean.project_id)) errors.project_id = 'Pick a project.';
    if (!clean.process) errors.process = 'Pick a process.';
    if (!(clean.qty >= 1) || Math.floor(clean.qty) !== clean.qty) errors.qty = 'Quantity must be a whole number above 0.';
    if (clean.due && !/^\d{4}-\d{2}-\d{2}$/.test(clean.due)) errors.due = 'Use a date.';
    if (clean.file_folder && !/^https:\/\/\S+$/.test(clean.file_folder)) errors.file_folder = 'Paste a full link starting with https://';
    if (clean.machine_id) {
      var m = db_get('Machines', clean.machine_id);
      if (!m) errors.machine_id = 'Unknown machine.';
      else if (parseList(m.processes).map(function (x) { return x.toLowerCase(); }).indexOf(clean.process.toLowerCase()) < 0) errors.machine_id = m.name + ' does not do ' + clean.process + '.';
    }
    var laser = laserMaterialProblem(clean.process, clean.material, configList(cfg_get('laser_approved_materials', ''), []));
    if (laser) errors.material = laser;
    if (Object.keys(errors).length) return { errors: errors };
    var result;
    db_withLock(function () {
      var rc = releaseChecks(clean, db_all('FabJobs'));
      if (rc.blocked) { result = { checks: rc.checks }; return; }
      var link = parseOnshapeUrl(clean.onshape_url);
      var row = db_insert('FabJobs', Object.assign({}, clean, {
        requester_id: access.person_id, status: 'backlog', queue_position: '', assignee_id: '',
        onshape_document_id: link.documentId, onshape_version_id: link.wvmId, onshape_element_id: link.elementId,
        release_checks: JSON.stringify(rc.checks)
      }), access.email);
      fab_history_(row, '', 'backlog', access.person_id, '');
      result = { job_id: row.job_id, checks: rc.checks };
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
      fab_history_(job, job.status, plan.patch.status, access.person_id, plan.reason || '');
      out.status = plan.patch.status;
    });
    return out;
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
    var clean = { name: String(m.name || '').trim().slice(0, 80), processes: String(m.processes || '').trim().slice(0, 200), location: String(m.location || '').trim().slice(0, 80),
      howto_link: String(m.howto_link || '').trim().slice(0, 500), owner_id: String(m.owner_id || '').trim() };
    if (!clean.name || !clean.processes) throw new Error('USER: A machine needs a name and at least one process.');
    if (clean.howto_link && !/^https:\/\/\S+$/.test(clean.howto_link)) throw new Error('USER: The how-to link must start with https://');
    db_withLock(function () {
      if (m.machine_id) db_update('Machines', m.machine_id, clean, access.email);
      else db_insert('Machines', Object.assign({ status: 'up' }, clean), access.email);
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
      var list = parseList(p.trained_machines).filter(function (m) { return m !== machineId; });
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
