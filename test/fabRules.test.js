const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const DOC = 'a'.repeat(24), VER = 'b'.repeat(24), WS = 'c'.repeat(24), EL = 'd'.repeat(24);
const vUrl = `https://cad.onshape.com/documents/${DOC}/v/${VER}/e/${EL}`;
const wUrl = `https://cad.onshape.com/documents/${DOC}/w/${WS}/e/${EL}`;

test('parseOnshapeUrl: version, workspace, junk', () => {
  assert.deepEqual(D.parseOnshapeUrl(vUrl), { documentId: DOC, kind: 'v', wvmId: VER, elementId: EL });
  assert.equal(D.parseOnshapeUrl(wUrl).kind, 'w');
  assert.equal(D.parseOnshapeUrl('https://evil.com/documents/' + DOC + '/v/' + VER), null);
  assert.equal(D.parseOnshapeUrl(''), null);
});

test('releaseChecks: a file is required; workspace links and missing part numbers only warn', () => {
  const good = { onshape_url: vUrl, part_number: '2714-27-101', material: '6061 aluminum' };
  assert.equal(D.releaseChecks(good, []).blocked, false);
  const loose = D.releaseChecks({ onshape_url: wUrl, part_number: ' ', material: 'PLA+' }, []);
  assert.equal(loose.blocked, false);
  assert.deepEqual(loose.checks.filter((c) => !c.ok).map((c) => c.key), ['version', 'part_number']);
  assert.equal(D.releaseChecks({ file_folder: 'https://drive.google.com/x', material: 'PLA+' }, []).blocked, false, 'a plain file is enough');
  const none = D.releaseChecks({ material: 'TBD' }, []);
  assert.deepEqual(none.checks.filter((c) => !c.ok && c.level === 'block').map((c) => c.key), ['file', 'material']);
  assert.match(D.releaseChecks({ onshape_url: 'https://cad.onshape.com/nope', material: 'PLA+' }, []).checks[0].msg, /not an Onshape/);
  const dup = D.releaseChecks(good, [{ job_id: 'J-1', part_number: '2714-27-101 ', status: 'review' }]);
  assert.equal(dup.checks.find((c) => c.key === 'not_on_board').ok, false);
  assert.equal(D.releaseChecks(good, [{ job_id: 'J-1', part_number: '2714-27-101', status: 'done' }]).blocked, false);
});

test('laserMaterialProblem: approved list, PVC refused, non-laser ignored', () => {
  const ok = ['Plywood', 'acrylic', 'MDF', 'cardboard', 'paper'];
  assert.equal(D.laserMaterialProblem('Laser', '1/4 plywood', ok), '');
  assert.match(D.laserMaterialProblem('Laser', 'PVC sheet', ok), /not safe/);
  assert.match(D.laserMaterialProblem('laser', 'aluminum', ok), /approved material/);
  assert.equal(D.laserMaterialProblem('CNC router', 'PVC', ok), '');
});

const printer = { machine_id: 'M-1', name: 'Bambu 1', processes: '3D print', status: 'up' };
const job = (id, extra) => Object.assign({ job_id: id, status: 'backlog', process: '3D print', machine_id: '', _released: '2027-01-10T10:00:00Z' }, extra);

test('machineQueue: positioned, then assigned, then process queue; oldest then due', () => {
  const jobs = [
    job('J-1', {}),
    job('J-2', { machine_id: 'M-1' , _released: '2027-01-11T10:00:00Z' }),
    job('J-3', { machine_id: 'M-1', queue_position: 2 }),
    job('J-4', { machine_id: 'M-1', queue_position: 1, _released: '2027-01-12T10:00:00Z' }),
    job('J-5', { _released: '2027-01-09T10:00:00Z' }),
    job('J-6', { process: 'Laser' }),
    job('J-7', { machine_id: 'M-2' }),
    job('J-8', { status: 'in_progress', machine_id: 'M-1' }),
    job('J-9', { _released: '2027-01-10T10:00:00Z', due: '2027-01-12' })
  ];
  assert.deepEqual(D.machineQueue(jobs, printer).map((j) => j.job_id), ['J-4', 'J-3', 'J-2', 'J-5', 'J-9', 'J-1']);
  assert.deepEqual(D.machineQueue(jobs, Object.assign({}, printer, { status: 'maintenance' })), []);
});

const base = { actorId: 'P-1', roles: ['student'], trained: ['M-1'], machine: printer };

test('claim: trained operator on a machine that can run it; one claimant', () => {
  assert.deepEqual(D.planFabMove('claim', job('J-1'), base).patch, { status: 'in_progress', assignee_id: 'P-1', machine_id: 'M-1', queue_position: '' });
  assert.match(D.planFabMove('claim', job('J-1'), Object.assign({}, base, { trained: [] })).error, /not trained/);
  assert.match(D.planFabMove('claim', job('J-1', { assignee_id: 'P-2' }), base).error, /already claimed/);
  assert.match(D.planFabMove('claim', job('J-1', { status: 'review' }), base).error, /backlog/);
  assert.match(D.planFabMove('claim', job('J-1', { process: 'Laser' }), base).error, /cannot run/);
  assert.match(D.planFabMove('claim', job('J-1', { machine_id: 'M-2' }), base).error, /another machine/);
  const shared = Object.assign({}, base, { assigneeId: 'P-3', assigneeTrained: ['M-1'] });
  assert.equal(D.planFabMove('claim', job('J-1'), shared).patch.assignee_id, 'P-3');
  assert.match(D.planFabMove('claim', job('J-1'), Object.assign({}, shared, { assigneeTrained: [] })).error, /That person/);
});

test('unclaim, finish, accept and send back', () => {
  const ip = job('J-1', { status: 'in_progress', assignee_id: 'P-1' });
  assert.equal(D.planFabMove('unclaim', ip, base).patch.status, 'backlog');
  assert.match(D.planFabMove('unclaim', ip, Object.assign({}, base, { actorId: 'P-2' })).error, /Only the person/);
  assert.equal(D.planFabMove('finish', ip, base).patch.status, 'review');
  const rv = job('J-1', { status: 'review', assignee_id: 'P-1' });
  assert.match(D.planFabMove('accept', rv, Object.assign({}, base, { fields: { bin_location: 'B4' } })).error, /leads and mentors/);
  const lead = Object.assign({}, base, { roles: ['student', 'student_lead'] });
  assert.match(D.planFabMove('accept', rv, lead).error, /bin/);
  assert.deepEqual(D.planFabMove('accept', rv, Object.assign({}, lead, { fields: { bin_location: 'B4' } })).patch, { status: 'done', bin_location: 'B4', send_back_reason: '' });
  assert.match(D.planFabMove('send_back', rv, lead).error, /what needs fixing/);
  assert.equal(D.planFabMove('send_back', rv, Object.assign({}, lead, { fields: { reason: 'Holes too small' } })).patch.status, 'in_progress');
  assert.equal(D.planFabMove('send_back', job('J-2', { status: 'review' }), Object.assign({}, lead, { fields: { reason: 'x' } })).patch.status, 'backlog');
});

test('fabNotice and fabMetrics', () => {
  const j = { job_id: 'J-7', name: 'Intake plate', process: 'CNC router', qty: 2, bin_location: 'B4', _released: '2027-01-10T00:00:00Z' };
  assert.equal(D.fabNotice(j, 'review', 'done', '<@123>'), '**J-7 Intake plate** (CNC router, x2): Ready for review -> Done. <@123> Parts are in B4.');
  const m = D.fabMetrics([j], [
    { job_id: 'J-7', from_status: 'review', to_status: 'in_progress', at: '2027-01-10T12:00:00Z' },
    { job_id: 'J-7', from_status: 'review', to_status: 'done', at: '2027-01-11T00:00:00Z' }
  ]);
  assert.deepEqual(m.processes, [{ process: 'CNC router', done: 1, avgHoursToDone: 24, sendBackRate: 50 }]);
  assert.deepEqual(m.partsPerWeek, [{ week: '2027-W02', parts: 2 }]);
});

const router = { machine_id: 'M-4', name: 'CNC router', processes: 'CNC router', status: 'up', materials: JSON.stringify([{ name: 'Plywood' }, { name: 'Aluminum', signoff: true }]) };
const fiber = { machine_id: 'M-6', name: 'Fiber laser', processes: 'Fiber laser', status: 'up', materials: JSON.stringify([{ name: 'Aluminum', max: '1/4 in' }, { name: 'Steel', max: '3/8 in' }]) };
const x1c = { machine_id: 'M-1', name: 'X1C 1', processes: '3D print', status: 'up', materials: JSON.stringify([{ name: 'PLA+' }, { name: 'TPU' }]) };
const shop = [router, fiber, x1c];

test('thickness reads inches, fractions and millimeters', () => {
  assert.equal(D.fabInches('1/4 in'), 0.25);
  assert.equal(D.fabInches('3/8"'), 0.375);
  assert.equal(D.fabInches('1 1/2 inches'), 1.5);
  assert.equal(D.fabInches('0.25'), 0.25);
  assert.ok(Math.abs(D.fabInches('6 mm') - 0.2362) < 0.001);
  assert.equal(D.fabInches('thick'), null);
  assert.equal(D.fabInches(''), null);
});

test('machines: kind sets the process, materials come from lines, lasers refuse unsafe plastics', () => {
  const r = D.planMachine({ name: 'Fiber laser', kind: 'fiber', materials_text: 'Aluminum, 1/4 in\nSteel, up to 3/8 in' });
  assert.equal(r.row.processes, 'Fiber laser');
  assert.deepEqual(JSON.parse(r.row.materials), [{ name: 'Aluminum', max: '1/4 in', signoff: false }, { name: 'Steel', max: '3/8 in', signoff: false }]);
  assert.deepEqual(D.parseMaterialLines('Aluminum, sign-off'), [{ name: 'Aluminum', max: '', signoff: true }]);
  assert.equal(D.formatMaterialLines([{ name: 'Aluminum', max: '1/4 in', signoff: true }]), 'Aluminum, 1/4 in, sign-off');
  assert.match(D.planMachine({ name: 'CO2', kind: 'co2', materials_text: 'Plywood\nPVC' }).errors.materials, /PVC cannot go in a laser/);
  assert.match(D.planMachine({ name: 'CO2', kind: 'co2', materials_text: 'Plywood, thick' }).errors.materials, /thickness/);
  assert.equal(D.planMachine({ name: 'Lathe', kind: 'other', processes: 'Lathe' }).row.processes, 'Lathe');
  assert.ok(D.planMachine({ name: 'Mystery', kind: 'other' }).errors.processes);
  assert.ok(D.FAB_PRESETS.find((p) => p.key === 'router').materials.find((m) => m.name === 'Aluminum').signoff);
});

test('part plan: materials must fit the machine, prints say what they are for, thickness has a limit', () => {
  const ok = D.fabPartPlan({ process: '3D print', material: 'PLA+', print_use: 'structural' }, shop);
  assert.deepEqual(ok.errors, {});
  assert.equal(D.fabPartPlan({ process: '3D print', material: 'PLA+' }, shop).errors.print_use, 'Say what the part is for.');
  assert.equal(D.fabPartPlan({ process: '3D print', material: 'TPU' }, shop).print_use, 'flexible', 'TPU means flexible');
  const other = D.fabPartPlan({ process: '3D print', material: 'Other', other_material: 'PETG-CF', print_use: 'prototype' }, shop);
  assert.deepEqual([other.material, Object.keys(other.errors).length], ['PETG-CF', 0]);
  assert.ok(D.fabPartPlan({ process: '3D print', material: 'Other', print_use: 'prototype' }, shop).errors.material);
  assert.match(D.fabPartPlan({ process: 'Fiber laser', machine_id: 'M-6', material: 'Plywood' }, shop).errors.material, /does not take Plywood/);
  assert.match(D.fabPartPlan({ process: 'Fiber laser', machine_id: 'M-6', material: 'Aluminum', thickness: '3/8 in' }, shop).errors.thickness, /up to 1\/4 in/);
  assert.deepEqual(D.fabPartPlan({ process: 'Fiber laser', machine_id: 'M-6', material: 'Steel', thickness: '3/8 in' }, shop).errors, {});
  assert.match(D.fabPartPlan({ process: '3D print', machine_id: 'M-4', material: 'PLA+', print_use: 'structural' }, shop).errors.machine_id, /does not do 3D print/);
  const al = D.fabPartPlan({ process: 'CNC router', machine_id: 'M-4', material: 'Aluminum', thickness: '1/4 in' }, shop);
  assert.deepEqual([al.needs_signoff, Object.keys(al.errors).length], [true, 0]);
  assert.equal(D.processMaterials(shop, '3D print').map((m) => m.name).join(), 'PLA+,TPU,Other');
});

test('router aluminum waits for a mentor before anyone can claim it', () => {
  const routerJob = job('J-20', { process: 'CNC router', material: 'Aluminum', needs_signoff: true });
  const ctx = { actorId: 'P-1', roles: ['student'], trained: ['M-4'], machine: router };
  assert.match(D.planFabMove('claim', routerJob, ctx).error, /mentor needs to sign off/);
  assert.equal(D.planFabMove('claim', Object.assign({}, routerJob, { signoff_by: 'P-9' }), ctx).patch.status, 'in_progress');
  assert.equal(D.fabNeedsSignoff({ needs_signoff: 'TRUE', signoff_by: '' }), true);
});

test('made counts: only while running, only the operator or a lead, never above the quantity', () => {
  const running = job('J-30', { status: 'in_progress', assignee_id: 'P-1', qty: 20 });
  assert.deepEqual(D.planFabMove('progress', running, Object.assign({}, base, { fields: { qty_done: 6 } })).patch, { qty_done: 6, status: 'in_progress' });
  assert.ok(D.planFabMove('progress', running, Object.assign({}, base, { fields: { qty_done: 21 } })).error);
  assert.ok(D.planFabMove('progress', running, Object.assign({}, base, { actorId: 'P-2', fields: { qty_done: 2 } })).error);
  assert.ok(D.planFabMove('progress', job('J-31'), Object.assign({}, base, { fields: { qty_done: 1 } })).error);
});

test('pasted parts: spreadsheet rows with a header, or one part per line', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(D.fabParseRows('Name\tQuantity\tPart number\tMaterial\nBracket\t4\t2714-1\tPLA+\nGusset\t\t\t'))), [
    { name: 'Bracket', qty: 4, part_number: '2714-1', link: '', material: 'PLA+' }, { name: 'Gusset', qty: 1, part_number: '', link: '', material: '' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(D.fabParseRows('Roller hub x6 https://cad.onshape.com/documents/a\nhttps://drive.google.com/b'))), [
    { name: 'Roller hub', qty: 6, part_number: '', link: 'https://cad.onshape.com/documents/a', material: '' }, { name: 'Part 2', qty: 1, part_number: '', link: 'https://drive.google.com/b', material: '' }]);
  assert.deepEqual(D.fabParseRows('  '), []);
});
