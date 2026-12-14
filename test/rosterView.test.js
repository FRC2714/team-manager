const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

test('roster rows: active students with grade, years, handles and guardians', () => {
  const people = [
    { person_id: 'P-1', type: 'student', status: 'active', first: 'Ann', last: 'Lee', grad_year: 2029, first_season: 2026, shirt_size: 'M', household_id: 'H-1' },
    { person_id: 'P-2', type: 'parent', status: 'active', first: 'Pat', last: 'Lee', personal_email: 'pat@gmail.com', phone: '(512) 555-0000' },
    { person_id: 'P-3', type: 'student', status: 'alumni', first: 'Old', last: 'Grad' },
    { person_id: 'P-4', type: 'student', status: 'active', first: 'Bo', preferred_name: 'Bobby', last: 'Ax' }
  ];
  const rows = D.rosterRows(people, [{ person_id: 'P-1', service: 'discord', handle: 'annl', status: 'requested' },
    { person_id: 'P-1', service: 'github', handle: 'gone', status: 'removed' }], [{ household_id: 'H-1', primary_guardian_id: 'P-2' }], 2027);
  assert.deepEqual(rows.map((r) => r.name), ['Ann Lee', 'Bobby Ax'].sort());
  const ann = rows.find((r) => r.person_id === 'P-1');
  assert.equal(ann.grade, 10); assert.equal(ann.years_on_team, 2); assert.equal(ann.discord, 'annl'); assert.equal(ann.github, '');
  assert.deepEqual([ann.first, ann.last, ann.g1_first, ann.g1_last, ann.g1_email, ann.g1_phone, ann.g2_first, ann.g2_email],
    ['Ann', 'Lee', 'Pat', 'Lee', 'pat@gmail.com', '(512) 555-0000', '', '']);
  assert.ok(!('allergies' in ann));
});

test('shirt counts follow size order and count blanks', () => {
  assert.deepEqual(D.shirtCounts([{ shirt_size: 'L' }, { shirt_size: 'S' }, { shirt_size: 'L' }, {}], ['S', 'M', 'L']),
    [{ size: 'S', count: 1 }, { size: 'L', count: 2 }, { size: 'Not given', count: 1 }]);
});

test('name suffixes stay with the last name', () => {
  assert.deepEqual(D.rosterSplitName('Eric Miller II'), { first: 'Eric', last: 'Miller II' });
  assert.deepEqual(D.rosterSplitName('Sam Lee Jr.'), { first: 'Sam', last: 'Lee Jr.' });
});
