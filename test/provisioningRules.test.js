const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const NOW = new Date('2027-01-10T12:00:00Z');
const G = { students: 'students@t.com', parents: 'parents@t.com', mentors: 'mentors@t.com', alumni: 'alumni@t.com', alumniparents: 'alumniparents@t.com' };
const people = [
  { person_id: 'P-1', type: 'student', status: 'active', first: 'Ana', last: 'Lee', team_email: 'ana.lee@t.com', household_id: 'H-1', subteam: 'Business', discord_user_id: 'd1' },
  { person_id: 'P-2', type: 'student', status: 'active', first: 'Bo', last: 'Ng', team_email: '', household_id: 'H-2' },
  { person_id: 'P-3', type: 'student', status: 'alumni', first: 'Cy', last: 'Old', team_email: 'cy.old@t.com', household_id: 'H-3', discord_user_id: 'd3' },
  { person_id: 'P-4', type: 'parent', status: 'active', first: 'Di', last: 'Lee', personal_email: 'di@gmail.com', household_id: 'H-1', discord_user_id: 'd4' },
  { person_id: 'P-5', type: 'parent', status: 'active', first: 'Ed', last: 'Old', personal_email: 'ed@gmail.com', household_id: 'H-3' },
  { person_id: 'P-6', type: 'mentor', status: 'active', first: 'Fay', last: 'M', team_email: 'fay@t.com', screening_expires: '2027-06-01', discord_user_id: 'd6' },
  { person_id: 'P-7', type: 'mentor', status: 'active', first: 'Gus', last: 'X', team_email: 'gus@t.com', screening_expires: '2026-12-01', discord_user_id: 'd7' }
];
const households = [{ household_id: 'H-1', primary_guardian_id: 'P-4' }, { household_id: 'H-2' }, { household_id: 'H-3', primary_guardian_id: 'P-5' }];
const roles = [{ email: 'fay@t.com', person_id: 'P-6', roles: 'mentor, manager' }, { email: 'gus@t.com', person_id: 'P-7', roles: 'mentor' }];
const accounts = [{ person_id: 'P-1', service: 'github', handle: 'AnaCodes' }, { person_id: 'P-3', service: 'github', handle: 'cyold' }];
const ctx = { groups: G, subteamGroups: { Business: 'business@t.com' }, now: NOW };

test('desiredAccess: groups, Discord roles, GitHub and accounts to create', () => {
  const d = D.desiredAccess(people, households, roles, accounts, ctx);
  assert.deepEqual(d.groups['students@t.com'], { 'ana.lee@t.com': 'P-1' });
  assert.deepEqual(d.groups['business@t.com'], { 'ana.lee@t.com': 'P-1' });
  assert.deepEqual(d.groups['parents@t.com'], { 'di@gmail.com': 'P-4' });
  assert.deepEqual(d.groups['alumni@t.com'], { 'cy.old@t.com': 'P-3' });
  assert.deepEqual(d.groups['alumniparents@t.com'], { 'ed@gmail.com': 'P-5' });
  assert.deepEqual(d.groups['mentors@t.com'], { 'fay@t.com': 'P-6' }); // Gus's screening lapsed
  assert.deepEqual(d.createUsers, ['P-2']);
  assert.deepEqual(d.discord.d1.roles, ['Student']);
  assert.deepEqual(d.discord.d3.roles, ['Alumni']);
  assert.deepEqual(d.discord.d4.roles, ['Parent']);
  assert.deepEqual(d.discord.d6.roles, ['Mentor']);
  assert.deepEqual(d.discord.d7.roles, []);
  assert.deepEqual(Object.keys(d.github), ['anacodes']);
});

test('planReconcile: adds, removals, skips what is already queued, flags stale rows', () => {
  const d = D.desiredAccess(people, households, roles, accounts, ctx);
  const actual = {
    groups: { 'students@t.com': ['ANA.LEE@t.com', 'cy.old@t.com'], 'mentors@t.com': ['fay@t.com', 'gus@t.com'] },
    discord: { d1: ['Student', 'Lead'], d3: ['Student'], d7: ['Mentor'], d9: ['Student'] },
    github: { members: ['cyold'], invited: [], personOf: { cyold: 'P-3' } }
  };
  const open = [
    { prov_id: 'V-1', person_id: 'P-2', service: 'workspace', action: 'create_user', target: '', status: 'pending', reason: 'registration 2027' },
    { prov_id: 'V-2', person_id: 'P-9', service: 'discord', action: 'add_role', target: 'Student', status: 'pending', reason: 'Roster says Student' }
  ];
  const r = D.planReconcile(d, actual, open, { 'cy.old@t.com': 'P-3', 'gus@t.com': 'P-7' });
  const keys = r.add.map((x) => [x.service, x.action, x.target, x.person_id].join(' '));
  assert.deepEqual(keys.sort(), [
    'discord add_role Alumni P-3',
    'discord remove_role Mentor P-7',
    'discord remove_role Student P-3',
    'github invite AnaCodes P-1',
    'github remove cyold P-3',
    'workspace remove_group mentors@t.com|gus@t.com P-7',
    'workspace remove_group students@t.com|cy.old@t.com P-3'
  ].sort());
  assert.ok(r.add.every((x) => x.status === 'pending'));
  assert.deepEqual(r.stale, ['V-2']);
});

test('planReconcile: a group-only row from registration counts as already queued', () => {
  const d = D.desiredAccess(people, households, roles, accounts, ctx);
  const r = D.planReconcile(d, { groups: { 'parents@t.com': [] } }, [{ prov_id: 'V-3', person_id: 'P-4', service: 'workspace', action: 'add_group', target: 'parents@t.com', status: 'pending', reason: 'registration 2027' }], {});
  assert.deepEqual(r.add.filter((x) => x.action === 'add_group'), []);
});

test('teamEmailFor: preferred name, accents stripped, unique', () => {
  assert.equal(D.teamEmailFor({ first: 'José', last: "O'Neil" }, 't.com', []), 'jose.oneil@t.com');
  assert.equal(D.teamEmailFor({ first: 'Robert', preferred_name: 'Bob', last: 'Smith' }, 't.com', ['bob.smith@t.com']), 'bob.smith2@t.com');
});

test('GitHub teams: students and mentors on their teams, people who left move to alumni', () => {
  const tctx = Object.assign({}, ctx, { githubTeams: { student: 'Students', mentor: 'mentors', alumni: 'alumni', Business: 'business' } });
  const acc = accounts.concat([{ person_id: 'P-6', service: 'github', handle: 'fayM' }, { person_id: 'P-4', service: 'github', handle: 'diparent' }]);
  const d = D.desiredAccess(people, households, roles, acc, tctx);
  assert.deepEqual(d.github.anacodes.teams, ['students', 'business']);
  assert.deepEqual(d.github.cyold.teams, ['alumni']);
  assert.equal(d.github.cyold.invite, false);
  assert.deepEqual(d.github.faym.teams, ['mentors']);
  assert.equal(d.github.diparent, undefined); // parents are not GitHub members

  const actual = {
    groups: {}, discord: null,
    github: {
      members: ['AnaCodes', 'cyold', 'fayM', 'stranger'], invited: [],
      personOf: { anacodes: 'P-1', cyold: 'P-3', faym: 'P-6' },
      teams: { students: ['cyold', 'stranger'], mentors: ['fayM'], alumni: [] } // business team not readable
    }
  };
  const r = D.planReconcile(d, actual, [], {});
  const keys = r.add.filter((x) => x.service === 'github').map((x) => [x.service, x.action, x.target, x.person_id].join(' ')).sort();
  assert.deepEqual(keys, [
    'github add_team alumni|cyold P-3',
    'github add_team students|AnaCodes P-1',
    'github remove_team students|cyold P-3'
  ]);
});

test('GitHub: with no alumni team, people who left are removed from the org and never invited', () => {
  const d = D.desiredAccess(people, households, roles, accounts, ctx);
  assert.equal(d.github.cyold, undefined);
  const r = D.planReconcile(d, { groups: {}, discord: null, github: { members: [], invited: [], personOf: {} } }, [], {});
  assert.deepEqual(r.add.filter((x) => x.service === 'github').map((x) => x.action + ' ' + x.target), ['invite AnaCodes']);
});

test('newAccountEmail: student personal address in To, guardians copied, duplicates dropped', () => {
  const kid = { first: 'Maya', last: 'Example', personal_email: 'Maya.Kid@gmail.com' };
  const guards = [{ personal_email: 'mom@gmail.com' }, { personal_email: 'maya.kid@gmail.com' }, { personal_email: 'dad@gmail.com' }, { personal_email: 'mom@gmail.com' }, { personal_email: '' }];
  const m = D.newAccountEmail(kid, 'maya.example@team2714.com', guards, 'Maya.Kid@gmail.com');
  assert.deepEqual(m.to, ['Maya.Kid@gmail.com']);
  assert.deepEqual(m.cc, ['mom@gmail.com', 'dad@gmail.com']);
  assert.match(m.subject, /Maya's team account is ready/);
  assert.ok(JSON.stringify(m.spec).includes('maya.example@team2714.com'));
  assert.ok(!/password:/i.test(JSON.stringify(m.spec)), 'never carries a password');
});

test('newAccountEmail: with no student address the guardians are the recipients; nobody at all gives null', () => {
  const kid = { first: 'Maya', last: 'Example' };
  const m = D.newAccountEmail(kid, 'm@team2714.com', [{ personal_email: 'mom@gmail.com' }, { personal_email: 'dad@gmail.com' }], 'mom@gmail.com');
  assert.deepEqual(m.to, ['mom@gmail.com', 'dad@gmail.com']);
  assert.deepEqual(m.cc, []);
  assert.equal(D.newAccountEmail(kid, 'm@team2714.com', []), null);
});
