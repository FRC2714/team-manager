// Fab queue through the real server code: machine catalog, bulk release, batches, sign-off, bulk moves.
const test = require('node:test');
const assert = require('node:assert');
const fake = require('./fakeAppsScript');

const MENTOR = 'dana@team2714.com', KID = 'maya@team2714.com';

function shop() {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.seed('_config', [{ key: 'season', value: '2027' }]);
  e.seed('People', [
    { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'R', status: 'active', team_email: KID },
    { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'K', status: 'active', team_email: MENTOR, screening_expires: '2028-08-01' }
  ]);
  e.seed('Roles', [{ email: MENTOR, person_id: 'P-0010', roles: 'mentor' }, { email: KID, person_id: 'P-0001', roles: 'student' }]);
  [MENTOR, KID].forEach(e.signIn);
  const preset = (key) => e.ok(MENTOR, 'api_fab').presets.find((p) => p.key === key);
  const lines = (p) => p.materials.map((m) => [m.name].concat(m.max ? [m.max] : [], m.signoff ? ['sign-off'] : []).join(', ')).join('\n');
  for (const [key, count] of [['x1c', 2], ['router', 1], ['fiber', 1]]) {
    const p = preset(key);
    e.ok(MENTOR, 'api_fabMachineSave', { name: p.label, kind: p.kind, max_size: p.max_size, notes: p.notes || '', materials_text: lines(p), count });
  }
  const ids = e.rows('Machines').map((m) => m.machine_id);
  e.ok(MENTOR, 'api_fabTrain', ids[0], 'P-0001', true);
  e.ok(MENTOR, 'api_fabTrain', ids[2], 'P-0001', true);
  return e;
}
const machine = (e, name) => e.rows('Machines').find((m) => m.name === name);

test('machines from presets: numbered printers, kinds set the process, lasers refuse PVC', () => {
  const e = shop();
  assert.deepStrictEqual(e.rows('Machines').map((m) => m.name), ['Bambu X1 Carbon 1', 'Bambu X1 Carbon 2', 'CNC router', 'Fiber laser']);
  assert.strictEqual(machine(e, 'Fiber laser').processes, 'Fiber laser');
  assert.strictEqual(machine(e, 'Fiber laser').max_size, '24 in x 24 in');
  const d = e.ok(KID, 'api_fab');
  assert.deepStrictEqual(d.materials['3D print'].map((m) => m.name), ['PLA+', 'TPU', 'Other']);
  assert.ok(d.materials['CNC router'].find((m) => m.name === 'Aluminum').signoff);
  assert.match(e.call(MENTOR, 'api_fabMachineSave', { name: 'CO2 laser', kind: 'co2', materials_text: 'Plywood\nPVC' }).error, /PVC cannot go in a laser/);
  assert.strictEqual(e.call(KID, 'api_fabMachineSave', { name: 'X', kind: 'printer' }).error, 'FORBIDDEN');
});

test('many parts release as one batch; a bad row stops the whole list', () => {
  const e = shop();
  const shared = { process: '3D print', material: 'PLA+', print_use: 'structural', batch_name: 'Intake v2' };
  const bad = e.ok(KID, 'api_fabReleaseMany', shared, [{ name: 'Hub', qty: 6, link: 'https://drive.google.com/a' }, { name: 'Guard', qty: 2 }]);
  assert.ok(bad.checks && bad.checks[1].some((c) => c.key === 'file' && !c.ok));
  assert.strictEqual(e.rows('FabJobs').length, 0, 'nothing saved');
  const r = e.ok(KID, 'api_fabReleaseMany', shared, [{ name: 'Hub', qty: 6, link: 'https://drive.google.com/a' }, { name: 'Guard', qty: 2, link: 'https://cad.onshape.com/documents/' + 'a'.repeat(24) + '/w/' + 'b'.repeat(24) }]);
  assert.strictEqual(r.job_ids.length, 2);
  assert.ok(r.warnings[1], 'workspace link and no part number warn');
  const jobs = e.rows('FabJobs');
  assert.ok(jobs.every((j) => j.batch_id === r.job_ids[0] && j.batch_name === 'Intake v2' && j.print_use === 'structural' && j.project_id));
  assert.strictEqual(jobs[1].onshape_url.includes('/w/'), true);
  const missing = e.ok(KID, 'api_fabReleaseMany', { process: '3D print', material: 'PLA+' }, [{ name: 'Clip', link: 'https://drive.google.com/c' }]);
  assert.strictEqual(missing.errors[0].print_use, 'Say what the part is for.');
  const thick = e.ok(KID, 'api_fabReleaseMany', { process: 'Fiber laser', machine_id: machine(e, 'Fiber laser').machine_id, material: 'Aluminum', thickness: '1/2 in' }, [{ name: 'Plate', link: 'https://drive.google.com/d' }]);
  assert.match(thick.errors[0].thickness, /up to 1\/4 in/);
});

test('router aluminum waits for a mentor; then a trained student claims it', () => {
  const e = shop();
  const router = machine(e, 'CNC router').machine_id;
  const id = e.ok(KID, 'api_fabReleaseMany', { process: 'CNC router', machine_id: router, material: 'Aluminum', thickness: '1/4 in' }, [{ name: 'Side plate', link: 'https://drive.google.com/e' }]).job_ids[0];
  assert.match(e.call(KID, 'api_fabMove', id, 'claim', { machine_id: router }).error, /mentor needs to sign off/);
  assert.ok(e.ok(KID, 'api_fab').jobs[0].needs_signoff);
  assert.strictEqual(e.call(KID, 'api_fabSignoff', id).error, 'FORBIDDEN');
  e.ok(MENTOR, 'api_fabSignoff', id);
  assert.strictEqual(e.ok(KID, 'api_fabMove', id, 'claim', { machine_id: router }).status, 'in_progress');
  assert.strictEqual(e.ok(KID, 'api_fab').jobs[0].signed_off_by, 'Dana K');
});

test('bulk moves: claim a plate of prints, count progress, and skip what cannot move', () => {
  const e = shop();
  const printer = machine(e, 'Bambu X1 Carbon 1').machine_id;
  const ids = e.ok(KID, 'api_fabReleaseMany', { process: '3D print', material: 'PLA+', print_use: 'prototype' }, [1, 2, 3].map((n) => ({ name: 'Clip ' + n, qty: 4, link: 'https://drive.google.com/' + n }))).job_ids;
  const r = e.ok(KID, 'api_fabMoveMany', ids, 'claim', { machine_id: printer });
  assert.deepStrictEqual([r.done, r.errors.length], [3, 0]);
  e.ok(KID, 'api_fabMove', ids[0], 'progress', { qty_done: 3 });
  assert.strictEqual(e.ok(KID, 'api_fab').jobs.find((j) => j.job_id === ids[0]).qty_done, 3);
  assert.strictEqual(e.rows('StatusHistory').filter((h) => h.job_id === ids[0]).length, 2, 'a count is not a status change');
  e.ok(KID, 'api_fabMove', ids[0], 'finish', {});
  const again = e.ok(KID, 'api_fabMoveMany', ids, 'finish', {});
  assert.deepStrictEqual([again.done, again.errors.length], [2, 1]);
});
