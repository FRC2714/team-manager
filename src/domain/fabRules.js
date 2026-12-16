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

// Release checks. input: {onshape_url, file_folder, part_number, material, onshape_part_id}. jobs: existing FabJobs.
// A file is required: an Onshape link or a link to the files. A workspace link or a missing part number only warns.
// Returns {checks: [{key, level ('block'|'warn'), ok, msg}], blocked}.
function releaseChecks(input, jobs) {
  var url = String(input.onshape_url || '').trim(), link = parseOnshapeUrl(url), files = String(input.file_folder || '').trim();
  var pn = fabNorm_(input.part_number);
  var mat = String(input.material || '').trim();
  var onBoard = jobs.filter(function (j) {
    if (j.status === 'done') return false;
    if (pn && fabNorm_(j.part_number) === pn) return true;
    return !!(link && link.kind === 'v' && j.onshape_version_id === link.wvmId && j.onshape_element_id === link.elementId &&
      String(j.onshape_part_id || '') === String(input.onshape_part_id || '') && (link.elementId || input.onshape_part_id));
  });
  var realMat = FAB_PLACEHOLDER_MATERIALS.indexOf(mat.toLowerCase()) < 0;
  var checks = [
    { key: 'file', level: 'block', ok: (!url || !!link) && !!(link || files),
      msg: url && !link ? 'That is not an Onshape document link.' : link || files ? (link ? 'Has an Onshape link.' : 'Has a link to the files.') : 'Add an Onshape link or a link to the files (STL, 3MF, DXF, STEP).' },
    { key: 'version', level: 'warn', ok: !link || link.kind === 'v', msg: !link || link.kind === 'v' ? 'Links to a saved version.' : 'Links to a workspace, which can still change. A saved version is safer.' },
    { key: 'part_number', level: 'warn', ok: !!pn, msg: pn ? 'Part number ' + String(input.part_number).trim() + '.' : 'No part number.' },
    { key: 'material', level: 'block', ok: realMat, msg: realMat ? 'Material ' + mat + '.' : 'Pick a material.' },
    { key: 'not_on_board', level: 'block', ok: !onBoard.length, msg: onBoard.length ? 'Already on the board as ' + onBoard.map(function (j) { return j.job_id; }).join(', ') + '.' : 'Not already on the board.' }
  ];
  return { checks: checks, blocked: checks.some(function (c) { return c.level === 'block' && !c.ok; }) };
}

// ---------- Machine catalog ----------

// Kinds of machine. process: the name jobs and queues use. A machine's processes column is set from its kind.
var FAB_KINDS = {
  printer: { label: '3D printer', process: '3D print' },
  router: { label: 'CNC router', process: 'CNC router' },
  fiber: { label: 'Fiber laser', process: 'Fiber laser' },
  co2: { label: 'CO2 laser', process: 'CO2 laser' },
  other: { label: 'Other', process: '' }
};
// Starting points for "Add a machine". Materials: {name, max (thickness, cut machines), signoff (a mentor approves each job)}.
var FAB_PRESETS = [
  { key: 'x1c', label: 'Bambu X1 Carbon', kind: 'printer', max_size: '256 x 256 x 256 mm', materials: [{ name: 'PLA+' }, { name: 'TPU' }] },
  { key: 'h2d', label: 'Bambu H2D', kind: 'printer', max_size: '350 x 320 x 325 mm', materials: [{ name: 'PLA+' }, { name: 'TPU' }] },
  { key: 'router', label: 'CNC router', kind: 'router', max_size: '4 ft x 8 ft', materials: [{ name: 'Plywood' }, { name: 'MDF' }, { name: 'Polycarbonate' }, { name: 'HDPE' }, { name: 'Aluminum', signoff: true }],
    notes: 'Aluminum jobs need a mentor to sign off first.' },
  { key: 'fiber', label: 'Fiber laser', kind: 'fiber', max_size: '24 in x 24 in', materials: [{ name: 'Aluminum', max: '1/4 in' }, { name: 'Steel', max: '3/8 in' }] },
  { key: 'co2', label: 'CO2 laser (Thunder Nova 63)', kind: 'co2', max_size: '900 x 600 mm (35.4 x 23.6 in)',
    materials: [{ name: 'Plywood' }, { name: 'MDF' }, { name: 'MAX composite (SRPP)' }, { name: 'Polypropylene' }, { name: 'HDPE' }, { name: 'Acetal (Delrin)' }, { name: 'Acrylic' }, { name: 'Cardboard' }],
    notes: 'Never PVC, vinyl or polycarbonate.' }
];
var FAB_OTHER_FILAMENT = 'Other';
// What a 3D print is for. The team keeps slicer profiles with these names.
var FAB_PRINT_USES = [
  ['structural', 'Structural', 'Carries load: gussets, mounts, spacers under force. Slower, stronger.'],
  ['low_force', 'Low force', 'Brackets, covers, cable guides. Normal settings.'],
  ['prototype', 'Fit check or prototype', 'Test fits and throwaway parts. Fastest.'],
  ['flexible', 'Flexible', 'TPU parts.']
];
var FAB_PRIORITIES = [['normal', 'Normal'], ['high', 'High'], ['low', 'Low']];

function fabIsLaser_(process) { return /laser/i.test(String(process || '')); }
function fabUnsafeForLaser_(name) { return /pvc|vinyl|chlor|polycarbonate|lexan|\babs\b/i.test(String(name || '')); }

// A machine's materials from its row: [{name, max, signoff}].
function machineMaterials(machine) {
  var list = [];
  try { list = JSON.parse((machine && machine.materials) || '[]'); } catch (e) { list = []; }
  return Array.isArray(list) ? list.filter(function (m) { return m && String(m.name || '').trim(); }).map(function (m) {
    return { name: String(m.name).trim(), max: String(m.max || '').trim(), signoff: !!m.signoff };
  }) : [];
}

// Checks a machine before it is saved. m: {name, kind, processes, materials: [...]}. Returns {errors} or {row}.
function planMachine(m) {
  var kind = FAB_KINDS[m.kind] ? m.kind : 'other', errors = {};
  var name = String(m.name || '').trim().slice(0, 80);
  var process = kind === 'other' ? String(m.processes || '').trim().slice(0, 200) : FAB_KINDS[kind].process;
  var mats = (m.materials_text != null ? parseMaterialLines(m.materials_text) : m.materials || []).map(function (x) { return { name: String(x.name || '').trim().slice(0, 60), max: String(x.max || '').trim().slice(0, 20), signoff: !!x.signoff }; })
    .filter(function (x) { return x.name; });
  if (!name) errors.name = 'Name the machine.';
  if (!process) errors.processes = 'Say what it does.';
  var bad = fabIsLaser_(process) ? mats.filter(function (x) { return fabUnsafeForLaser_(x.name); }) : [];
  if (bad.length) errors.materials = bad.map(function (x) { return x.name; }).join(', ') + ' cannot go in a laser.';
  var thick = mats.filter(function (x) { return x.max && fabInches(x.max) == null; });
  if (thick.length) errors.materials = 'Write the thickness like 1/4 in, 0.25 in or 6 mm: ' + thick.map(function (x) { return x.name; }).join(', ') + '.';
  if (Object.keys(errors).length) return { errors: errors };
  var row = { name: name, kind: kind, processes: process, materials: JSON.stringify(mats), max_size: String(m.max_size || '').trim().slice(0, 80), notes: String(m.notes || '').trim().slice(0, 500) };
  return { row: row };
}

// '1/4 in', '1/4"', '0.25', '3/8 in', '6 mm', '1 1/2 in' -> inches, or null. Bare numbers are inches.
function fabInches(s) {
  var t = String(s == null ? '' : s).trim().toLowerCase().replace(/inches|inch|in\.?|"/g, ' in').replace(/\s+/g, ' ').trim();
  var m = /^(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(in|mm)?$/.exec(t);
  if (!t || !m || (!m[1] && !m[2])) return null;
  var whole = m[1] ? Number(m[1]) : 0, frac = m[2] ? Number(m[2]) / Number(m[3]) : 0;
  if (m[2] && !(Number(m[3]) > 0)) return null;
  if (m[1] && m[2] && m[1].indexOf('.') >= 0) return null;
  var v = whole + frac;
  return m[4] === 'mm' ? v / 25.4 : v;
}

// Materials as a person types them, one per line: "Aluminum, 1/4 in, sign-off". Order of the extras does not matter.
function parseMaterialLines(text) {
  return String(text || '').split(/\r?\n/).map(function (l) {
    var parts = l.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) return null;
    var out = { name: parts[0], max: '', signoff: false };
    parts.slice(1).forEach(function (x) {
      if (/sign/i.test(x)) out.signoff = true;
      else out.max = x.replace(/^(up to|max(imum)?)\s*/i, '');
    });
    return out;
  }).filter(Boolean);
}
function formatMaterialLines(list) {
  return (list || []).map(function (m) { return [m.name].concat(m.max ? [m.max] : [], m.signoff ? ['sign-off'] : []).join(', '); }).join('\n');
}

// The materials offered for a process: every machine of it, joined by name (case-insensitive). 3D printing adds Other.
function processMaterials(machines, process) {
  var seen = {}, out = [];
  machines.filter(function (m) { return fabLower_(fabList_(m.processes)).indexOf(String(process || '').toLowerCase()) >= 0; }).forEach(function (m) {
    machineMaterials(m).forEach(function (x) {
      var k = x.name.toLowerCase();
      if (!seen[k]) { seen[k] = { name: x.name, max: x.max, signoff: x.signoff }; out.push(seen[k]); }
      else { seen[k].signoff = seen[k].signoff || x.signoff; if (x.max && (!seen[k].max || fabInches(x.max) > fabInches(seen[k].max))) seen[k].max = x.max; }
    });
  });
  if (String(process).toLowerCase() === '3d print' && !seen[FAB_OTHER_FILAMENT.toLowerCase()]) out.push({ name: FAB_OTHER_FILAMENT, max: '', signoff: false });
  return out;
}

// Checks the part's settings against the shop. part: {process, machine_id, material, other_material, thickness, print_use}.
// machines: Machines rows. Returns {errors: {field: msg}, material (what to store), print_use, needs_signoff}.
function fabPartPlan(part, machines) {
  var errors = {}, process = String(part.process || '').trim(), printing = process.toLowerCase() === '3d print';
  var machine = part.machine_id ? machines.filter(function (m) { return m.machine_id === part.machine_id; })[0] : null;
  var pool = machine ? [machine] : machines;
  var mats = processMaterials(pool, process);
  var chosen = String(part.material || '').trim(), material = chosen, use = '';
  if (part.machine_id && !machine) errors.machine_id = 'Unknown machine.';
  else if (machine && fabLower_(fabList_(machine.processes)).indexOf(process.toLowerCase()) < 0) errors.machine_id = machine.name + ' does not do ' + process + '.';
  var hit = mats.filter(function (x) { return x.name.toLowerCase() === chosen.toLowerCase(); })[0];
  if (printing && chosen.toLowerCase() === FAB_OTHER_FILAMENT.toLowerCase()) {
    material = String(part.other_material || '').trim().slice(0, 60);
    if (!material) errors.material = 'Type the filament.';
  } else if (!chosen) errors.material = 'Pick a material.';
  else if (mats.length && !hit) errors.material = (machine ? machine.name : process) + ' does not take ' + chosen + '.';
  if (fabIsLaser_(process) && fabUnsafeForLaser_(material)) errors.material = material + ' cannot go in a laser.';
  if (printing) {
    use = String(part.print_use || '').trim();
    if (/tpu/i.test(material) && !use) use = 'flexible';
    if (!FAB_PRINT_USES.some(function (u) { return u[0] === use; })) errors.print_use = 'Say what the part is for.';
  }
  var thickness = String(part.thickness || '').trim();
  if (!printing && thickness) {
    var t = fabInches(thickness), max = hit && hit.max ? fabInches(hit.max) : null;
    if (t == null) errors.thickness = 'Write it like 1/4 in, 0.25 in or 6 mm.';
    else if (max != null && t > max + 1e-9) errors.thickness = 'Too thick: ' + hit.name + ' is cut up to ' + hit.max + '.';
  }
  return { errors: errors, material: material, print_use: use, thickness: printing ? '' : thickness, needs_signoff: !!(hit && hit.signoff) };
}

// Pasted rows (from a spreadsheet or an Onshape BOM) -> [{name, qty, part_number, link, material}].
// With a header row, columns are found by name; without, each line is: name, then a number for qty, then a link anywhere.
function fabParseRows(text) {
  var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  if (!lines.length) return [];
  var split = function (l) { return (l.indexOf('\t') >= 0 ? l.split('\t') : l.split(/\s*,\s*/)).map(function (c) { return c.trim().replace(/^"(.*)"$/, '$1'); }); };
  var head = split(lines[0]).map(function (h) { return h.toLowerCase(); });
  var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
  var cName = col(/^(part )?name$|^item$|^description$|^part$/), cQty = col(/^(qty|quantity|count|#)$/), cPn = col(/part ?(number|no|#)|^pn$/), cLink = col(/link|url|file/), cMat = col(/material/);
  var rows = [];
  if (cName >= 0 && (cQty >= 0 || cPn >= 0 || cLink >= 0)) {
    lines.slice(1).forEach(function (l) {
      var c = split(l), get = function (i) { return i >= 0 ? String(c[i] || '').trim() : ''; };
      if (!get(cName)) return;
      rows.push({ name: get(cName).slice(0, 120), qty: Math.max(1, Math.floor(Number(get(cQty)) || 1)), part_number: get(cPn).slice(0, 80), link: get(cLink), material: get(cMat) });
    });
    return rows;
  }
  lines.forEach(function (l) {
    var c = split(l), link = '', qty = 0, rest = [];
    if (c.length === 1) c = l.split(/\s+/);
    c.forEach(function (x) {
      if (/^https?:\/\//i.test(x)) link = link || x;
      else if (/^x?\d+x?$/i.test(x) && !qty) qty = Number(x.replace(/x/i, ''));
      else rest.push(x);
    });
    var name = rest.join(' ').trim();
    if (!name && link) name = 'Part ' + (rows.length + 1);
    if (name) rows.push({ name: name.slice(0, 120), qty: qty || 1, part_number: '', link: link, material: '' });
  });
  return rows;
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

// True while a job in a sign-off material (router aluminum) waits for a mentor.
function fabNeedsSignoff(job) { var v = job.needs_signoff; return (v === true || String(v).toUpperCase() === 'TRUE') && !job.signoff_by; }

// Status moves. ctx: {actorId, roles, trained (machine_ids the actor may run), machine (the job's or chosen machine), assigneeId, fields}.
// Returns {error} or {patch, reason}.
function planFabMove(action, job, ctx) {
  var lead = ctx.roles.some(function (r) { return FAB_LEAD_ROLES.indexOf(r) >= 0; });
  var f = ctx.fields || {};
  if (action === 'claim') {
    if (job.status !== 'backlog') return { error: 'Only backlog jobs can be claimed.' };
    if (fabNeedsSignoff(job)) return { error: 'A mentor needs to sign off on this ' + job.material + ' job first.' };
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
  if (action === 'progress') {
    if (job.status !== 'in_progress') return { error: 'Only jobs in progress take a count.' };
    if (job.assignee_id !== ctx.actorId && !lead) return { error: 'Only the person running it or a lead can update the count.' };
    var n = Math.floor(Number(f.qty_done));
    var qty = Number(job.qty) || 1;
    if (!(n >= 0) || n > qty) return { error: 'Enter how many are made, 0 to ' + qty + '.' };
    return { patch: { qty_done: n, status: job.status } };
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

if (typeof module !== 'undefined') module.exports = { FAB_STATUSES, FAB_LEAD_ROLES, FAB_MISC_PROJECT, FAB_KINDS, FAB_PRESETS, FAB_PRINT_USES, FAB_PRIORITIES, parseOnshapeUrl, releaseChecks, laserMaterialProblem,
  machineMaterials, planMachine, parseMaterialLines, formatMaterialLines, fabInches, processMaterials, fabPartPlan, fabParseRows, fabNeedsSignoff, machineTakes, machineQueue, planFabMove, fabNotice, fabMetrics };
