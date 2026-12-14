const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const fab = (isLead) => ({ isLead, machines: [{ status: 'maintenance' }, { status: 'up' }], jobs: [
  { status: 'review' }, { status: 'in_progress', mine: true, send_back_reason: 'holes small' },
  { status: 'review', mine: true, send_back_reason: 'old' }, { status: 'done', mine: true, send_back_reason: 'old' }] });

test('home todos: urgent first, zero counts and missing modules left out', () => {
  const t = D.homeTodos({
    posts: { posts: [{ status: 'failed' }, { status: 'open' }] },
    purchases: { requests: [{ actions: ['approve', 'reject'] }, { actions: [] }] },
    fab: fab(true),
    provisioning: { open: [{ status: 'pending' }, { status: 'pending' }, { status: 'approved' }], onshape: [] }
  });
  assert.deepEqual(t.map((x) => [x.key, x.count]), [['posts', 1], ['approve', 1], ['review', 2], ['sent_back', 1], ['down', 1], ['access', 2], ['access_run', 1]]);
  assert.deepEqual(D.homeTodos({}), []);
});

test('home todos: a student sees only their own sent-back parts', () => {
  assert.deepEqual(D.homeTodos({ purchases: { requests: [{ actions: ['cancel'] }] }, fab: fab(false) }).map((x) => x.key), ['sent_back']);
});

test('home readiness: ready count and the most common gaps first', () => {
  const i = (label, ok) => ({ label, ok });
  assert.deepEqual(D.homeReadiness([{ items: [i('Dues', false), i('Consent', false)] }, { items: [i('Dues', false), i('Consent', true)] }, { items: [i('Dues', true)] }]),
    { total: 3, ready: 1, gaps: [{ label: 'Dues', count: 2 }, { label: 'Consent', count: 1 }] });
  assert.deepEqual(D.homeReadiness([]), { total: 0, ready: 0, gaps: [] });
});

test('home upcoming: skips ended and cancelled, keeps one underway, respects the limit', () => {
  const e = (id, end, status) => ({ id, end, status: status || 'active' });
  const now = Date.parse('2026-12-13T12:00:00Z');
  const list = [e(1, '2026-12-13T11:00:00Z'), e(2, '2026-12-13T13:00:00Z'), e(3, '2026-12-14T13:00:00Z', 'cancelled'), e(4, '2026-12-15T13:00:00Z'), e(5, '2026-12-16T13:00:00Z')];
  assert.deepEqual(D.homeUpcoming(list, now, 2).map((x) => x.id), [2, 4]);
});
