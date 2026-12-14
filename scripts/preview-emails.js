// Renders the system's emails with made-up data so you can look at them in a browser.
//   node scripts/preview-emails.js [outDir]
// Runs the real server code against the in-memory stand-in from test/fakeAppsScript.js, collects what it
// would have sent, and writes one HTML file per email plus index.html. Nothing is sent.
const fs = require('node:fs');
const path = require('node:path');
const fake = require('../test/fakeAppsScript');

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'email-preview'));
const MGR = 'dana@team2714.com', MENTOR = 'raj@team2714.com', MOM = 'elena@example.com';

const e = fake('2027-01-11T08:10:00-06:00');
e.seed('_config', [['season', '2027'], ['readiness_emails', 'on'], ['registration_due', 'Jan 15'], ['summary_email_parents', 'on'], ['group_parents', 'parents@team2714.com']].map(([key, value]) => ({ key, value })));
e.seed('Households', [{ household_id: 'H-0001', signin_emails: MOM }]);
e.seed('People', [
  { person_id: 'P-0001', type: 'student', first: 'Maya', last: 'Rodriguez', status: 'active', team_email: 'maya@team2714.com', household_id: 'H-0001', grad_year: 2027 },
  { person_id: 'P-0002', type: 'student', first: 'Leo', last: 'Rodriguez', status: 'active', team_email: 'leo@team2714.com', household_id: 'H-0001', grad_year: 2029 },
  { person_id: 'P-0010', type: 'mentor', first: 'Dana', last: 'Kessler', status: 'active', team_email: MGR, screening_expires: '2028-08-01' },
  { person_id: 'P-0011', type: 'mentor', first: 'Raj', last: 'Pillai', status: 'active', team_email: MENTOR, screening_expires: '2027-02-01' },
  { person_id: 'P-0012', type: 'mentor', first: 'Lou', last: 'Chen', status: 'active', team_email: 'lou@team2714.com', screening_expires: '2026-12-01' }
]);
e.seed('Roles', [{ email: MGR, person_id: 'P-0010', roles: 'mentor, manager, admin' }, { email: MENTOR, person_id: 'P-0011', roles: 'mentor' }]);
e.seed('Purchases', [{ req_id: 'R-0031', requester_id: 'P-0001', item: 'NEO Vortex', vendor: 'REV', qty: 4, unit_price: 49.99, total: 199.96, status: 'submitted', budget_line: 'Robot', created_at: '2027-01-05' }]);
e.signIn(MGR);

const g = e.g;
const run = (label, fn) => { try { fn(); } catch (err) { console.warn(label + ': ' + err.message); } };
run('morning', () => e.job('morningReminders'));
run('purchases', () => e.job('purchaseFollowUp'));
run('invite', () => e.call(MGR, 'api_inviteFamily', 'newfamily@example.com'));
run('notify', () => g.pur_notifyRequester_(g.db_get('Purchases', 'R-0031'), 'approve', 'Ordering Thursday with the rest of the REV cart.'));
run('job', () => g.job_alertAdmins_('calendarSync', 'Calendar API: rate limit exceeded'));
run('summary', () => g.sum_email_('**This week on the team calendar** (Jan 11 to Jan 17)',
  [{ when: 'Tue Jan 12, 6 to 9 PM', title: '2714 BBQ Team Meeting', location: 'REV Robotics, Carrollton' }, { when: 'Sat Jan 16, 9 AM to 5 PM', title: 'Build day [MEALS]', location: 'Shop' }], []));

fs.mkdirSync(out, { recursive: true });
const links = e.mail.map((m, i) => {
  const file = String(i + 1).padStart(2, '0') + '.html';
  fs.writeFileSync(path.join(out, file), m.htmlBody || '<pre>' + m.body + '</pre>');
  return '<li><a href="' + file + '">' + m.subject.replace(/</g, '&lt;') + '</a> <small>to ' + m.to + '</small></li>';
});
fs.writeFileSync(path.join(out, 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><title>Email previews</title><body style="font-family:sans-serif"><h1>Email previews</h1><ul>' + links.join('') + '</ul>');
console.log(e.mail.length + ' emails written to ' + out);
