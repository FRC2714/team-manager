const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

test('formatId pads to 4 digits and grows past 9999', () => {
  assert.strictEqual(D.formatId('P', 42), 'P-0042');
  assert.strictEqual(D.formatId('J', 12345), 'J-12345');
  assert.throws(() => D.formatId('P', 0));
});

test('maxIdNumber ignores other prefixes and junk', () => {
  assert.strictEqual(D.maxIdNumber('P', ['P-0003', 'P-0010', 'PR-0099', '', null, 'x']), 10);
  assert.strictEqual(D.maxIdNumber('P', []), 0);
});
