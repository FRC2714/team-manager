const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

const plain = (x) => JSON.parse(JSON.stringify(x));
const NOW = new Date('2026-12-07T15:00:00Z');
const CTX = {
  season: 2027, now: NOW, actorEmail: 'Parent1@gmail.com', duesAmount: 750,
  versions: { registration: '2027.1', handbook: '2027', code_of_conduct: '2027', media_release: '2027' },
  groups: { students: 'students@team2714.com', parents: 'parents@team2714.com' },
};

function payload(over) {
  return Object.assign({
    household: { household_id: 'H-0001', address: '1 Main St', preferred_language: 'English' },
    guardians: [{ first: 'Alex', last: 'Lee', personal_email: 'Parent1@gmail.com', phone: '555-0100', can_drive: true }],
    payment_contact_index: 0,
    students: [{
      first: 'Sam', last: 'Lee', grad_year: 2029, school: 'Central HS', school_district: 'Central ISD', first_season: 2026, subteam: 'Mechanical', shirt_size: 'M',
      handles: { discord: 'sam_lee', github: 'samlee', onshape_email: 'sam@example.com' },
      emergency: { contact1_name: 'Alex Lee', contact1_relation: 'Parent', contact1_phone: '555-0100' },
      insurance: { carrier: 'Acme', policy_holder: 'Alex Lee', member_id: 'X1', card_front_link: 'https://drive/f' },
    }],
    media_release: true, handbook_ack: true, code_of_conduct_ack: true, medical_authorization: true,
    travel_consent: true, signature: 'Alex Lee', scholarship_request: false,
  }, over || {});
}

const invited = { household: { household_id: 'H-0001', signin_emails: 'parent1@gmail.com' }, people: [], accounts: [], forms: [], dues: [], provisioning: [], consent: [], restricted: {} };

test('valid payload has no errors', () => {
  assert.deepStrictEqual(plain(D.regValidate(payload(), CTX)), []);
});

test('validation names fields but never echoes values', () => {
  const p = payload({ handbook_ack: false, media_release: undefined, signature: '' });
  p.guardians[0].personal_email = 'not-an-email';
  p.students[0].grad_year = 2040;
  p.students[0].handles.github = 'bad name!';
  p.students[0].emergency = {};
  const errs = D.regValidate(p, CTX);
  const fields = errs.map((e) => e.field).sort();
  for (const f of ['handbook_ack', 'media_release', 'signature', 'guardians.0.personal_email', 'students.0.grad_year', 'students.0.handles.github', 'students.0.emergency.contact1_name']) {
    assert.ok(fields.includes(f), 'missing ' + f);
  }
  for (const e of errs) assert.ok(!/not-an-email|bad name|2040/.test(e.message), e.message);
});

test('unchanged emergency info needs something on file', () => {
  const p = payload();
  p.students[0].emergency_unchanged = true;
  p.students[0].has_emergency_on_file = false;
  assert.ok(D.regValidate(p, CTX).some((e) => e.field === 'students.0.emergency'));
  p.students[0].has_emergency_on_file = true;
  assert.deepStrictEqual(plain(D.regValidate(p, CTX)), []);
});

test('plan for an invited family: inserts people, links household, queues access', () => {
  const plan = D.regPlan(payload({ scholarship_request: true }), invited, CTX);
  const ops = plan.ops;
  const byTab = (t) => ops.filter((o) => o.tab === t);

  const g = byTab('People').find((o) => o.ref === '$G0');
  assert.strictEqual(g.row.type, 'parent');
  assert.strictEqual(g.row.personal_email, 'parent1@gmail.com');
  assert.strictEqual(g.row.household_id, 'H-0001');
  const s = byTab('People').find((o) => o.ref === '$S0');
  assert.strictEqual(s.row.type, 'student');
  assert.strictEqual(s.row.status, 'active');

  const link = byTab('Households').find((o) => o.patch && o.patch.primary_guardian_id);
  assert.deepStrictEqual(plain(link.patch), { primary_guardian_id: '$G0', secondary_guardian_id: '', payment_contact_id: '$G0' });
  // guardian rows come before the household link that refers to them
  assert.ok(ops.indexOf(g) < ops.indexOf(link));

  assert.deepStrictEqual(byTab('Accounts').map((o) => [o.row.service, o.row.status]).sort(), [['discord', 'requested'], ['first_dashboard', 'invited'], ['github', 'requested'], ['onshape', 'mentor_task'], ['workspace', 'requested']]);
  assert.deepStrictEqual(byTab('Forms').map((o) => o.row.form_type).sort(), ['code_of_conduct', 'handbook_ack', 'media_release', 'team_registration']);
  assert.strictEqual(byTab('Forms').find((o) => o.row.form_type === 'media_release').row.status, 'granted');
  const dues = byTab('Dues')[0].row;
  assert.deepStrictEqual([dues.amount_due, dues.balance, dues.scholarship, dues.season], [750, 750, 'requested', '2027']);
  assert.strictEqual(byTab('Emergency')[0].op, 'insert');
  assert.strictEqual(byTab('Insurance')[0].row.card_front_link, 'https://drive/f');
  const consent = byTab('Consent')[0].row;
  assert.strictEqual(consent.expires_on.toISOString(), '2027-12-07T15:00:00.000Z');
  assert.strictEqual(consent.guardian_email, 'parent1@gmail.com');

  const prov = byTab('Provisioning').map((o) => [o.row.person_id, o.row.action, o.row.target]);
  assert.deepStrictEqual(prov, [
    ['$G0', 'add_group', 'parents@team2714.com'],
    ['$S0', 'create_user', ''],
    ['$S0', 'add_group', 'students@team2714.com'],
  ]);
});

test('signin emails keep the invited address and add guardians', () => {
  const p = payload();
  p.guardians.push({ first: 'Jo', last: 'Lee', personal_email: 'jo@gmail.com', phone: '555-0101' });
  const hh = D.regPlan(p, invited, CTX).ops.find((o) => o.tab === 'Households' && o.patch && o.patch.signin_emails);
  assert.strictEqual(hh.patch.signin_emails, 'parent1@gmail.com, jo@gmail.com');
});

test('returning family: updates in place, no duplicate access requests or dues', () => {
  const existing = {
    household: { household_id: 'H-0001', signin_emails: 'parent1@gmail.com', primary_guardian_id: 'P-0001' },
    people: [
      { person_id: 'P-0001', type: 'parent', household_id: 'H-0001', personal_email: 'parent1@gmail.com' },
      { person_id: 'P-0002', type: 'student', household_id: 'H-0001', team_email: 'sam@team2714.com', status: 'active' },
    ],
    accounts: [
      { account_id: 'AC-0001', person_id: 'P-0002', service: 'workspace', status: 'active' },
      { account_id: 'AC-0002', person_id: 'P-0002', service: 'github', handle: 'oldname', status: 'active' },
    ],
    forms: [{ person_id: 'P-0002', form_type: 'team_registration', season: 2027, status: 'received' }],
    dues: [{ dues_id: 'D-0001', person_id: 'P-0002', season: 2027, scholarship: '' }],
    provisioning: [{ person_id: 'P-0002', action: 'add_group', target: 'students@team2714.com', status: 'done' }],
    consent: [], restricted: { 'P-0002': { emergency: true, insurance: true } },
  };
  const p = payload();
  p.guardians[0].person_id = 'P-0001';
  p.students[0].person_id = 'P-0002';
  p.students[0].emergency_unchanged = true;
  p.students[0].has_emergency_on_file = true;
  const ops = D.regPlan(p, existing, CTX).ops;
  const tabs = (t, op) => ops.filter((o) => o.tab === t && o.op === op);

  assert.strictEqual(tabs('People', 'insert').length, 0);
  assert.strictEqual(tabs('Dues', 'insert').length, 0);
  assert.strictEqual(tabs('Emergency', 'insert').length + tabs('Emergency', 'update').length, 0, 'unchanged emergency is left alone');
  assert.strictEqual(tabs('Insurance', 'update').length, 1);
  assert.strictEqual(tabs('Forms', 'update').length, 1);
  assert.strictEqual(tabs('Forms', 'insert').length, 3);
  const gh = tabs('Accounts', 'update')[0];
  assert.deepStrictEqual(plain(gh), { tab: 'Accounts', op: 'update', match: { account_id: 'AC-0002' }, patch: { handle: 'samlee', status: 'requested', external_id: '' } });
  assert.strictEqual(ops.filter((o) => o.tab === 'Provisioning').length, 1, 'only the parents@ add; student already has an account and group');
});

test('a person id from another household is rejected', () => {
  const p = payload();
  p.students[0].person_id = 'P-0999';
  assert.throws(() => D.regPlan(p, invited, CTX), /UNKNOWN_PERSON/);
});

test('refs resolve everywhere, dates survive', () => {
  const d = new Date('2027-01-01T00:00:00Z');
  const out = D.regResolveRefs({ a: '$S0', b: ['$H', 'x'], c: { d: '$G0' }, when: d }, { $S0: 'P-0005', $H: 'H-0002', $G0: 'P-0004' });
  assert.deepStrictEqual([out.a, out.b[0], out.b[1], out.c.d], ['P-0005', 'H-0002', 'x', 'P-0004']);
  assert.strictEqual(out.when, d);
});

test('prefill sends presence flags, never restricted values', () => {
  const existing = {
    household: { household_id: 'H-0001', address: '1 Main St', primary_guardian_id: 'P-0001', payment_contact_id: 'P-0001' },
    people: [
      { person_id: 'P-0001', type: 'parent', first: 'Alex', personal_email: 'parent1@gmail.com', status: 'active' },
      { person_id: 'P-0002', type: 'student', first: 'Sam', status: 'active' },
      { person_id: 'P-0003', type: 'student', first: 'Old', status: 'alumni' },
    ],
    accounts: [{ person_id: 'P-0002', service: 'github', handle: 'samlee' }],
    restricted: { 'P-0002': { emergency: true, insurance: false } },
  };
  const pre = plain(D.regPrefill(existing));
  assert.strictEqual(pre.guardians.length, 1);
  assert.deepStrictEqual(pre.students.map((s) => s.person_id), ['P-0002']);
  assert.strictEqual(pre.students[0].has_emergency_on_file, true);
  assert.strictEqual(pre.students[0].has_insurance_on_file, false);
  assert.strictEqual(pre.students[0].handles.github, 'samlee');
  assert.ok(!('emergency' in pre.students[0]) && !('insurance' in pre.students[0]));
});

test('guardian Discord usernames and the FIRST dashboard check', () => {
  const pl = payload({ first_registered: true });
  pl.guardians[0].discord = '@Parent.One';
  assert.deepStrictEqual(D.regValidate(pl, CTX).length, 0);
  const acc = D.regPlan(pl, invited, CTX).ops.filter((o) => o.tab === 'Accounts' && o.op === 'insert').map((o) => [o.row.person_id, o.row.service, o.row.handle, o.row.status]);
  assert.ok(acc.some((a) => a.join() === '$G0,discord,parent.one,requested'));
  assert.ok(acc.some((a) => a.join() === '$S0,first_dashboard,family confirmed,active'));
  const bad = payload(); bad.guardians[0].discord = 'no spaces allowed';
  assert.ok(D.regValidate(bad, CTX).some((e) => e.field === 'guardians.0.discord'));
  // a later registration that confirms FIRST updates the invited row; an unchecked one leaves it
  const existing = Object.assign({}, invited, { accounts: [{ account_id: 'A-1', person_id: '$S0', service: 'first_dashboard', status: 'invited' }] });
  const up = D.regPlan(pl, existing, CTX).ops.filter((o) => o.tab === 'Accounts' && o.op === 'update');
  assert.deepStrictEqual(plain(up.map((o) => o.patch)), [{ status: 'active', handle: 'family confirmed' }]);
});

test('Discord role given when Connect Discord adds someone to the server', () => {
  assert.deepStrictEqual(plain(D.provJoinRoles({ type: 'student', status: 'active' }, true)), ['Student']);
  assert.deepStrictEqual(plain(D.provJoinRoles({ type: 'student', status: 'alumni' }, false)), ['Alumni']);
  assert.deepStrictEqual(plain(D.provJoinRoles({ type: 'parent', status: 'active' }, true)), ['Parent']);
  assert.deepStrictEqual(plain(D.provJoinRoles({ type: 'parent', status: 'active' }, false)), []);
  assert.deepStrictEqual(plain(D.provJoinRoles({ type: 'mentor', status: 'active' }, false)), []);
});

test('guardian employer: saved, prefilled, and only known answers allowed', () => {
  const pl = payload();
  Object.assign(pl.guardians[0], { employer: 'Acme Robotics', employer_gives: 'match' });
  assert.strictEqual(D.regValidate(pl, CTX).length, 0);
  const g = D.regPlan(pl, invited, CTX).ops.find((o) => o.tab === 'People' && o.ref === '$G0').row;
  assert.deepStrictEqual([g.employer, g.employer_gives], ['Acme Robotics', 'match']);
  pl.guardians[0].employer_gives = 'lots';
  assert.ok(D.regValidate(pl, CTX).some((e) => e.field === 'guardians.0.employer_gives'));
  const pre = D.regPrefill({ household: { household_id: 'H-1', primary_guardian_id: 'P-1' }, people: [{ person_id: 'P-1', type: 'parent', first: 'A', last: 'B', employer: 'Acme', employer_gives: 'grant' }], accounts: [] });
  assert.deepStrictEqual([pre.guardians[0].employer, pre.guardians[0].employer_gives], ['Acme', 'grant']);
});

test('dues: ways to pay come from the settings; PayPal gets a prefilled link', () => {
  const D2 = require('./loadDomain')();
  assert.deepStrictEqual(D2.duesPayWays({ zelle: '', paypal: '' }), []);
  assert.deepStrictEqual(D2.duesPayWays({ paypal: 'not an email' }), []);
  const w = D2.duesPayWays({ zelle: 'pay@team.org', paypal: 'Dues@Team.org', amount: 350, note: 'Team 2714 dues 2027: Kai Lee' });
  assert.deepStrictEqual(w.map((x) => [x.method, x.to]), [['zelle', 'pay@team.org'], ['paypal', 'Dues@Team.org']]);
  const u = new URL(w[1].link);
  assert.strictEqual(u.origin + u.pathname, 'https://www.paypal.com/cgi-bin/webscr');
  assert.deepStrictEqual([u.searchParams.get('business'), u.searchParams.get('amount'), u.searchParams.get('item_name')], ['Dues@Team.org', '350.00', 'Team 2714 dues 2027: Kai Lee']);
  assert.strictEqual(new URL(D2.paypalLink('a@b.co', 0, '')).searchParams.get('amount'), null);
  assert.strictEqual(D2.duesPayText(w), "Pay dues by Zelle to pay@team.org or PayPal to Dues@Team.org (put your student's name in the note)");
  assert.strictEqual(D2.duesPatch({ amount_due: 350, amount_paid: 350, method: 'paypal', paid_date: '2027-01-05', scholarship: '' }).errors.method, undefined);
});
