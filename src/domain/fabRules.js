// Fab queue (CLAUDE.md section 10). Pure functions.

var FAB_STATUSES = ['backlog', 'in_progress', 'review', 'done'];
var FAB_LEAD_ROLES = ['student_lead', 'mentor', 'manager', 'admin'];
var FAB_MISC_PROJECT = 'Miscellaneous';
var FAB_PLACEHOLDER_MATERIALS = ['', 'none', 'tbd', 'todo', 'material', 'no material', 'unknown', '?', 'n/a', 'na', '-'];

// Onshape link -> {documentId, kind ('v' version, 'w' workspace, 'm' microversion), wvmId, elementId} or null.
function parseOnshapeUrl(url) {
  var m = /^https:\/\/[a-z0-9.-]*onshape\.com\/documents\/([0-9a-f]{24})\/([wvm])\/([0-9a-f]{24})(?:\/e\/([0-9a-f]{24}))?/i.exec(String(url || '').trim());
  if (!m) return null;
  return { documentId: m[1].toLowerCase(), kind: m[2].toLowerCase(), wvmId: m[3].toLowerCase(), elementId: (m[4] || '').toLowerCase() };
}

function fabNorm_(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }

// Release checks. input: {onshape_url, part_number, material, designer_notes, onshape_part_id}. jobs: existing FabJobs.
// Returns {checks: [{key, level ('block'|'warn'), ok, msg}], blocked}.
function releaseChecks(input, jobs) {
  var link = parseOnshapeUrl(input.onshape_url);
  var pn = fabNorm_(input.part_number);
  var mat = String(input.material || '').trim();
  var onBoard = jobs.filter(function (j) {
    if (j.status === 'done') return false;
    if (pn && fabNorm_(j.part_number) === pn) return true;
    return !!(link && link.kind === 'v' && j.onshape_version_id === link.wvmId && j.onshape_element_id === link.elementId &&
      String(j.onshape_part_id || '') === String(input.onshape_part_id || '') && (link.elementId || input.onshape_part_id));
  });
  var checks = [
    { key: 'version', level: 'block', ok: !!link && link.kind === 'v',
      msg: !link ? 'Paste the Onshape link to a saved version (it has /v/ in it).' : link.kind === 'v' ? 'Links to a saved version.' : 'This links to a workspace, which can still change. Save a version in Onshape and link to that.' },
    { key: 'part_number', level: 'block', ok: !!pn, msg: pn ? 'Part number ' + String(input.part_number).trim() + '.' : 'Set the part number.' },
    { key: 'material', level: 'block', ok: FAB_PLACEHOLDER_MATERIALS.indexOf(mat.toLowerCase()) < 0, msg: FAB_PLACEHOLDER_MATERIALS.indexOf(mat.toLowerCase()) < 0 ? 'Material ' + mat + '.' : 'Set a real material.' },
    { key: 'not_on_board', level: 'block', ok: !onBoard.length, msg: onBoard.length ? 'Already on the board as ' + onBoard.map(function (j) { return j.job_id; }).join(', ') + '.' : 'Not already on the board.' },
    { key: 'description', level: 'warn', ok: !!String(input.designer_notes || '').trim(), msg: String(input.designer_notes || '').trim() ? 'Has notes for the operator.' : 'No notes for the operator. Add any finishing, tolerance or orientation notes.' }
  ];
  return { checks: checks, blocked: checks.some(function (c) { return c.level === 'block' && !c.ok; }) };
}

function fabList_(s) { return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function fabLower_(list) { return list.map(function (x) { return x.toLowerCase(); }); }

// Laser jobs only in approved materials (no PVC or other chlorinated plastics). Returns '' or the problem.
function laserMaterialProblem(process, material, approvedList) {
  if (!/laser/i.test(String(process || ''))) return '';
  var m = String(material || '').trim().toLowerCase();
  if (/pvc|vinyl|chlor|polycarbonate|lexan|abs/.test(m)) return m + ' is not safe in the laser.';
  var ok = fabLower_(approvedList).some(function (a) { return m === a || m.indexOf(a) >= 0; });
  return ok ? '' : 'Laser jobs must use an approved material: ' + approvedList.join(', ') + '.';
}

function machineTakes(machine, process) {
  if (!machine || machine.status === 'maintenance') return false;
  return fabLower_(fabList_(machine.processes)).indexOf(String(process || '').trim().toLowerCase()) >= 0;
}

// Backlog for one machine: mentor-positioned jobs first in their order, then unpositioned jobs assigned to it,
// then process-queue jobs it can run; each group oldest release first, then due date. Jobs need _released (ISO).
function machineQueue(jobs, machine) {
  if (!machine || machine.status === 'maintenance') return [];
  var byAge = function (a, b) {
    var r = String(a._released || '').localeCompare(String(b._released || ''));
    return r || String(a.due || '9999').localeCompare(String(b.due || '9999'));
  };
  var mine = jobs.filter(function (j) { return j.status === 'backlog' && j.machine_id === machine.machine_id && machineTakes(machine, j.process); });
  var positioned = mine.filter(function (j) { return Number(j.queue_position) > 0; })
    .sort(function (a, b) { return Number(a.queue_position) - Number(b.queue_position) || byAge(a, b); });
  var assigned = mine.filter(function (j) { return !(Number(j.queue_position) > 0); }).sort(byAge);
  var pool = jobs.filter(function (j) { return j.status === 'backlog' && !j.machine_id && machineTakes(machine, j.process); }).sort(byAge);
  return positioned.concat(assigned, pool);
}

// Status moves. ctx: {actorId, roles, trained (machine_ids the actor may run), machine (the job's or chosen machine), assigneeId, fields}.
// Returns {error} or {patch, reason}.
function planFabMove(action, job, ctx) {
  var lead = ctx.roles.some(function (r) { return FAB_LEAD_ROLES.indexOf(r) >= 0; });
  var f = ctx.fields || {};
  if (action === 'claim') {
    if (job.status !== 'backlog') return { error: 'Only backlog jobs can be claimed.' };
    if (job.assignee_id && job.assignee_id !== ctx.actorId) return { error: 'This job is already claimed.' };
    var machine = ctx.machine;
    if (!machine) return { error: 'Pick the machine you will run it on.' };
    if (job.machine_id && job.machine_id !== machine.machine_id) return { error: 'This job is queued for another machine.' };
    if (!machineTakes(machine, job.process)) return { error: machine.name + ' cannot run ' + job.process + ' jobs right now.' };
    var assignee = ctx.assigneeId || ctx.actorId;
    if (assignee === ctx.actorId && (ctx.trained || []).indexOf(machine.machine_id) < 0) return { error: 'You are not trained on ' + machine.name + '.' };
    if (assignee !== ctx.actorId && (ctx.assigneeTrained || []).indexOf(machine.machine_id) < 0) return { error: 'That person is not trained on ' + machine.name + '.' };
    return { patch: { status: 'in_progress', assignee_id: assignee, machine_id: machine.machine_id, queue_position: '' } };
  }
  if (action === 'unclaim') {
    if (job.status !== 'in_progress') return { error: 'Only jobs in progress can be unclaimed.' };
    if (job.assignee_id !== ctx.actorId && !lead) return { error: 'Only the person running it or a lead can unclaim it.' };
    return { patch: { status: 'backlog', assignee_id: '' } };
  }
  if (action === 'finish') {
    if (job.status !== 'in_progress') return { error: 'Only jobs in progress can go to review.' };
    if (job.assignee_id !== ctx.actorId && !lead) return { error: 'Only the person running it or a lead can mark it done.' };
    return { patch: { status: 'review' } };
  }
  if (action === 'accept') {
    if (job.status !== 'review') return { error: 'Only jobs in review can be accepted.' };
    if (!lead) return { error: 'Only leads and mentors review parts.' };
    if (!String(f.bin_location || '').trim()) return { error: 'Say which bin the parts are in.' };
    return { patch: { status: 'done', bin_location: String(f.bin_location).trim(), send_back_reason: '' } };
  }
  if (action === 'send_back') {
    if (job.status !== 'review') return { error: 'Only jobs in review can be sent back.' };
    if (!lead) return { error: 'Only leads and mentors review parts.' };
    var reason = String(f.reason || '').trim();
    if (!reason) return { error: 'Say what needs fixing. The designer sees this.' };
    return { patch: { status: job.assignee_id ? 'in_progress' : 'backlog', send_back_reason: reason }, reason: reason };
  }
  return { error: 'Unknown action.' };
}

// Discord text for a status change. designerMention: '<@id>' or the plain name.
function fabNotice(job, from, to, designerMention, reason) {
  var label = { backlog: 'Backlog', in_progress: 'In progress', review: 'Ready for review', done: 'Done' };
  var head = '**' + job.job_id + ' ' + job.name + '** (' + job.process + (job.qty ? ', x' + job.qty : '') + '): ' + (label[from] || from || 'New') + ' -> ' + (label[to] || to);
  var tail = to === 'done' && job.bin_location ? ' Parts are in ' + job.bin_location + '.' : '';
  if (reason) tail += ' Sent back: ' + reason;
  return head + '. ' + designerMention + tail;
}

// Metrics: release-to-done hours by process, parts done per ISO week, send-back rate by process. No per-person data.
// history: StatusHistory rows ({job_id, from_status, to_status, at}). jobs: FabJobs with _released.
function fabMetrics(jobs, history) {
  var byJob = {};
  jobs.forEach(function (j) { byJob[j.job_id] = j; });
  var proc = {}, weeks = {};
  var P = function (p) { return proc[p] = proc[p] || { process: p, done: 0, hours: 0, reviews: 0, sendBacks: 0 }; };
  history.forEach(function (h) {
    var j = byJob[h.job_id]; if (!j) return;
    var p = P(j.process);
    if (h.from_status === 'review') { p.reviews++; if (h.to_status !== 'done') p.sendBacks++; }
    if (h.to_status === 'done') {
      p.done++;
      var hrs = (new Date(h.at) - new Date(j._released)) / 3600000;
      if (hrs >= 0) p.hours += hrs;
      var wk = isoWeekKey_(new Date(h.at));
      weeks[wk] = (weeks[wk] || 0) + (Number(j.qty) || 1);
    }
  });
  return {
    processes: Object.keys(proc).sort().map(function (k) {
      var p = proc[k];
      return { process: k, done: p.done, avgHoursToDone: p.done ? Math.round(p.hours / p.done * 10) / 10 : null, sendBackRate: p.reviews ? Math.round(p.sendBacks / p.reviews * 100) : null };
    }),
    partsPerWeek: Object.keys(weeks).sort().map(function (k) { return { week: k, parts: weeks[k] }; })
  };
}

function isoWeekKey_(d) {
  var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  var day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  var y = t.getUTCFullYear();
  var wk = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return y + '-W' + (wk < 10 ? '0' : '') + wk;
}

if (typeof module !== 'undefined') module.exports = { FAB_STATUSES, FAB_LEAD_ROLES, FAB_MISC_PROJECT, parseOnshapeUrl, releaseChecks, laserMaterialProblem, machineTakes, machineQueue, planFabMove, fabNotice, fabMetrics };
