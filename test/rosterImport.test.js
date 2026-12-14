const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const H = ['Timestamp', 'Student First Name', 'Student Last Name', 'Discord Name', 'Team2714.com Email Address', 'Student Email Address',
  'Student Phone Number', 'Parent/Guardian 1 Name', 'Parent/Guardian 1 Email', 'Parent/Guardian 1 Phone Number',
  'Parent/Guardian 2 Name', 'Parent/Guardian 2 Email', 'Parent/Guardian 2 Phone Number', 'Dietary Restrictions/Preferences',
  'T-Shirt Size', 'School', 'School District', 'Current Grade'];
function rec(o) {
  const base = { first: 'Ann', last: 'Lee', discord: 'annl', team_email: 'ann@team2714.com', personal_email: 'ann@x.com', phone: '5125551234',
    g1_name: 'Pat Lee', g1_email: 'pat@gmail.com', g1_phone: '5125550000', g2_name: '', g2_email: '', g2_phone: '',
    dietary: 'None', shirt: 'M', school: 'Hill HS', grade: '10' };
  return Object.assign({ row: 2 }, base, o);
}
const CTX = { season: 2027, groups: { students: 'students@team2714.com', parents: 'parents@team2714.com' } };
const ins = (ops, tab) => ops.filter((o) => o.tab === tab && o.op === 'insert');

test('parseCsv handles quotes, commas, newlines and tabs', () => {
  assert.deepEqual(D.parseCsv('a,b\n"x, y","he said ""hi""\nok"\n'), [['a', 'b'], ['x, y', 'he said "hi"\nok']]);
  assert.deepEqual(D.parseCsv('a\tb\r\n1\t2'), [['a', 'b'], ['1', '2']]);
});

test('rosterRecords maps headers and requires the key columns', () => {
  const r = D.rosterRecords([H, ['t', 'Ann', 'Lee', '', '', '', '', 'Pat Lee', 'pat@gmail.com', '', '', '', '', '', 'M', 'S', 'D', '9']]);
  assert.equal(r[0].first, 'Ann'); assert.equal(r[0].g1_email, 'pat@gmail.com'); assert.equal(r[0].row, 2);
  assert.throws(() => D.rosterRecords([['Student First Name']]), /Missing column/);
});

test('normalizers', () => {
  assert.equal(D.rosterPhone('5125551234.0'), '(512) 555-1234');
  assert.equal(D.rosterPhone('+1 512-555-1234'), '(512) 555-1234');
  assert.equal(D.rosterPhone('555-12'), '555-12');
  assert.equal(D.rosterShirt('xxl'), '2XL');
  assert.equal(D.rosterDietary('N/A'), ''); assert.equal(D.rosterDietary('none.'), ''); assert.equal(D.rosterDietary('Peanut allergy'), 'Peanut allergy');
  assert.equal(D.rosterGradYear('12.0', 2027), 2027); assert.equal(D.rosterGradYear('9', 2027), 2030); assert.equal(D.rosterGradYear('', 2027), '');
  assert.deepEqual(D.rosterSplitName('Mary Ann Smith'), { first: 'Mary Ann', last: 'Smith' });
  assert.deepEqual(D.rosterSplitName('Pat'), { first: 'Pat', last: '' });
});

test('one student: household, guardian, student, accounts, emergency', () => {
  const plan = D.planRosterImport([rec({})], {}, CTX);
  assert.deepEqual(plan.counts, { households: 1, guardians: 1, students: 1, skipped: 0, updated: 0 });
  assert.equal(ins(plan.ops, 'Households')[0].row.signin_emails, 'pat@gmail.com');
  const stu = ins(plan.ops, 'People').find((o) => o.row.type === 'student');
  assert.equal(stu.row.grad_year, 2029); assert.equal(stu.row.team_email, 'ann@team2714.com'); assert.equal(stu.row.household_id, '$H0');
  assert.deepEqual(ins(plan.ops, 'Accounts').map((o) => [o.row.service, o.row.status]), [['workspace', 'active'], ['discord', 'requested']]);
  const em = ins(plan.ops, 'Emergency')[0].row;
  assert.equal(em.contact1_name, 'Pat Lee'); assert.equal(em.contact1_phone, '(512) 555-0000'); assert.equal(em.allergies, '');
  const prov = ins(plan.ops, 'Provisioning').map((o) => o.row.action + ':' + o.row.target);
  assert.deepEqual(prov.sort(), ['add_group:parents@team2714.com', 'add_group:students@team2714.com']);
  const upd = plan.ops.find((o) => o.tab === 'Households' && o.op === 'update');
  assert.equal(upd.patch.primary_guardian_id, '$G0_0');
});

test('student without team email gets a create_user request', () => {
  const plan = D.planRosterImport([rec({ team_email: '' })], {}, CTX);
  assert.ok(ins(plan.ops, 'Provisioning').some((o) => o.row.action === 'create_user'));
  assert.equal(ins(plan.ops, 'Accounts').filter((o) => o.row.service === 'workspace').length, 0);
});

test('siblings sharing a guardian email share one household', () => {
  const a = rec({});
  const b = rec({ row: 3, first: 'Bo', team_email: '', personal_email: 'bo@x.com', g1_name: 'Sam Lee', g1_email: 'sam@gmail.com', g2_name: 'Pat Lee', g2_email: 'PAT@gmail.com' });
  const plan = D.planRosterImport([a, b], {}, CTX);
  assert.deepEqual(plan.counts, { households: 1, guardians: 2, students: 2, skipped: 0, updated: 0 });
  assert.equal(ins(plan.ops, 'Households')[0].row.signin_emails, 'pat@gmail.com, sam@gmail.com');
  const em = ins(plan.ops, 'Emergency').map((o) => [o.row.contact1_name, o.row.contact2_name]);
  assert.deepEqual(em, [['Pat Lee', ''], ['Sam Lee', 'Pat Lee']]);
});

test('re-run skips students already on file and reuses existing households and guardians', () => {
  const existing = {
    people: [{ person_id: 'P-0001', team_email: 'ann@team2714.com' }, { person_id: 'P-0002', personal_email: 'pat@gmail.com' }],
    households: [{ household_id: 'H-0001', signin_emails: 'pat@gmail.com' }]
  };
  const b = rec({ row: 3, first: 'Bo', team_email: '', personal_email: 'bo@x.com' });
  const plan = D.planRosterImport([rec({}), b], existing, CTX);
  assert.deepEqual(plan.counts, { households: 0, guardians: 0, students: 1, skipped: 1, updated: 1 });
  assert.equal(ins(plan.ops, 'People')[0].row.household_id, 'H-0001');
  assert.equal(plan.ops.find((o) => o.tab === 'Households' && o.patch && o.patch.primary_guardian_id).patch.primary_guardian_id, 'P-0002');
});

test('bad rows are skipped with a warning that names only the row', () => {
  const plan = D.planRosterImport([rec({ first: '' }), rec({ row: 3, g1_email: 'nope' })], {}, CTX);
  assert.equal(plan.counts.students, 0);
  assert.deepEqual(plan.warnings, ['Row 2: no student name, skipped.', 'Row 3: no valid Parent/Guardian 1 email, skipped.']);
});

test('a guardian email that is the student\'s own email gets no login but stays an emergency contact', () => {
  const plan = D.planRosterImport([rec({ team_email: '', g2_name: 'Kim Lee', g2_email: 'ANN@x.com', g2_phone: '5125559999' })], {}, CTX);
  assert.equal(plan.counts.guardians, 1);
  assert.equal(ins(plan.ops, 'Households')[0].row.signin_emails, 'pat@gmail.com');
  assert.equal(ins(plan.ops, 'Emergency')[0].row.contact2_name, 'Kim Lee');
  assert.match(plan.warnings[0], /^Row 2: Parent\/Guardian 2 email is the student's own email/);
});

test('application answers land on the student row', () => {
  const plan = D.planRosterImport([rec({ district: 'Hill ISD', prior: 'No', leadership: 'Team Captain, Design Lead',
    pref_design: 'Some Preference', pref_programming: 'Strong Preference', pref_strategy: 'No Interest' })], {}, CTX);
  const stu = ins(plan.ops, 'People').find((o) => o.row.type === 'student').row;
  assert.equal(stu.school_district, 'Hill ISD');
  assert.equal(stu.subteam_interest, 'Programming (strong), Design (some)');
  assert.equal(stu.leadership_interest, 'Team Captain, Design Lead');
  assert.equal(stu.prior_robotics, '');
});

test('students already on file get blank fields filled, never overwritten', () => {
  const existing = { people: [{ person_id: 'P-0001', team_email: 'ann@team2714.com', school_district: 'Old ISD', subteam_interest: '' }] };
  const plan = D.planRosterImport([rec({ district: 'Hill ISD', pref_design: 'Strong Preference', prior: 'FTC 123' })], existing, CTX);
  assert.deepEqual(plan.counts, { households: 0, guardians: 0, students: 0, skipped: 1, updated: 1 });
  assert.deepEqual(plan.ops, [{ tab: 'People', op: 'update', match: { person_id: 'P-0001' },
    patch: { subteam_interest: 'Design (strong)', prior_robotics: 'FTC 123', grad_year: 2029 } }]);
});

test('grade and years on team', () => {
  assert.equal(D.gradeFor(2029, 2027), 10); assert.equal(D.gradeFor('', 2027), '');
  assert.equal(D.gradYearForGrade(12, 2027), 2027);
  assert.equal(D.yearsOnTeam(2027, 2027), 1); assert.equal(D.yearsOnTeam(2024, 2027), 4); assert.equal(D.yearsOnTeam('', 2027), '');
  assert.deepEqual(D.gradeOptions(2027)[3], { value: 2030, label: '9th grade (class of 2030)' });
  assert.deepEqual(D.firstSeasonOptions(2027).slice(0, 3).map((o) => o.label), ['First season on the team', '2nd season (joined 2026)', '3rd season (joined 2025)']);
});
