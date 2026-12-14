const test = require('node:test');
const assert = require('node:assert');
const { renderEmail, emailEsc, emailDate } = require('../src/domain/emailTemplate.js');

test('dates read as words in email text', () => {
  assert.strictEqual(emailDate('2027-02-01'), 'Feb 1, 2027');
  assert.strictEqual(emailDate('Jan 15'), 'Jan 15');
  assert.strictEqual(emailDate(''), '');
});

const APP = 'https://script.google.com/a/macros/team2714.com/s/X/exec';

test('escapes everything a caller passes in', () => {
  const r = renderEmail({ title: '<b>Hi</b>', intro: 'a & b', blocks: [{ list: ['<script>x</script>'] }, { groups: [{ name: 'O\'Neil <3', items: [] }] }] });
  assert.ok(!/<script>|<b>Hi/.test(r.htmlBody));
  assert.match(r.htmlBody, /&lt;b&gt;Hi&lt;\/b&gt;/);
  assert.match(r.htmlBody, /a &amp; b/);
  assert.match(r.htmlBody, /O&#39;Neil &lt;3/);
  assert.strictEqual(emailEsc(null), '');
});

test('button joins the app URL and path, and is dropped without a URL', () => {
  const r = renderEmail({ button: { label: 'Open', path: '#profile' }, appUrl: APP });
  assert.match(r.htmlBody, new RegExp('href="' + APP.replace(/[.?]/g, '\\$&') + '#profile"'));
  assert.match(r.body, /Open: https:\/\/script.google.com.*#profile/);
  const none = renderEmail({ button: { label: 'Open', path: '#profile' }, appUrl: '' });
  assert.ok(!/Open/.test(none.htmlBody + none.body));
  const bad = renderEmail({ button: { label: 'Open', url: 'javascript:alert(1)' } });
  assert.ok(!/javascript:/.test(bad.htmlBody));
});

test('bare links in text become clickable, without the trailing period', () => {
  const r = renderEmail({ intro: 'See https://example.com/x.' });
  assert.match(r.htmlBody, /<a href="https:\/\/example.com\/x"/);
});

test('plain text keeps every block readable', () => {
  const r = renderEmail({
    audience: 'family', title: 'Still needed', intro: ['One.', 'Two.'],
    blocks: [
      { heading: 'Students', groups: [{ name: 'Maya', items: ['FIRST consent'] }, { name: 'Leo', items: [], done: 'Ready' }] },
      { rows: [['Item', 'Drill bits']] },
      { events: [{ when: 'Tue Dec 15, 6 PM', title: 'Build meeting', place: 'Shop', tag: 'Required' }] },
      { callout: 'Bring a water bottle.', tone: 'warn' }
    ]
  });
  assert.match(r.body, /^Still needed\n\nOne\.\n\nTwo\./);
  assert.match(r.body, /STUDENTS\nMaya:\n {2}- FIRST consent\nLeo: Ready/);
  assert.match(r.body, /Item: Drill bits/);
  assert.match(r.body, /- Tue Dec 15, 6 PM · Build meeting \(Required\) · Shop/);
  assert.match(r.body, />> Bring a water bottle\./);
  assert.match(r.body, /contact@team2714\.com/);
  assert.match(r.htmlBody, /BBQ Robotics/);
});

test('staff mail is labeled as Team Manager and has no family contact line', () => {
  const r = renderEmail({ audience: 'staff', title: 'Job failed' });
  assert.match(r.htmlBody, /Team Manager/);
  assert.ok(!/contact@team2714/.test(r.body));
});

test('empty pieces leave no empty markup', () => {
  const r = renderEmail({ title: 'T', blocks: [null, { list: [] }], intro: ['', ' '] });
  assert.ok(!/<ul/.test(r.htmlBody));
  assert.ok(!/<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#1c1917"><\/p>/.test(r.htmlBody));
});
