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

test('releaseChecks: a good release passes; each block and the warning fire', () => {
  const good = { onshape_url: vUrl, part_number: '2714-27-101', material: '6061 aluminum', designer_notes: 'Deburr' };
  const r = D.releaseChecks(good, []);
  assert.equal(r.blocked, false);
  const bad = D.releaseChecks({ onshape_url: wUrl, part_number: ' ', material: 'TBD', designer_notes: '' }, []);
  assert.equal(bad.blocked, true);
  const failed = bad.checks.filter((c) => !c.ok).map((c) => c.key);
  assert.deepEqual(failed, ['version', 'part_number', 'material', 'description']);
  const dup = D.releaseChecks(good, [{ job_id: 'J-1', part_number: '2714-27-101 ', status: 'review' }]);
  assert.equal(dup.checks.find((c) => c.key === 'not_on_board').ok, false);
  const doneDup = D.releaseChecks(good, [{ job_id: 'J-1', part_number: '2714-27-101', status: 'done' }]);
  assert.equal(doneDup.blocked, false);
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
