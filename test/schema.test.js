const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();

test('every table has unique columns and trailing audit columns', () => {
  for (const tab of Object.keys(D.SCHEMA_TABLES)) {
    const t = D.SCHEMA_TABLES[tab];
    const h = D.schemaHeaders(tab);
    assert.strictEqual(new Set(h).size, h.length, tab + ' has duplicate columns');
    if (!t.log) assert.deepStrictEqual(Array.from(h.slice(-3)), ['created_at', 'updated_at', 'updated_by'], tab);
  }
});

test('id prefixes are unique', () => {
  const prefixes = Object.values(D.SCHEMA_TABLES).map((t) => t.idPrefix).filter(Boolean);
  assert.strictEqual(new Set(prefixes).size, prefixes.length);
});

test('restricted tabs are split from master tabs', () => {
  assert.deepStrictEqual(Array.from(D.schemaTabs(true)).sort(), ['AccessLog', 'Consent', 'Emergency', 'Insurance']);
  assert.ok(!D.schemaTabs(false).includes('Emergency'));
});

test('missing columns are appended, never reordered', () => {
  assert.deepStrictEqual(Array.from(D.schemaMissingColumns('_config', ['key'])), ['value', 'created_at', 'updated_at', 'updated_by']);
});
