// Loads every src/domain/*.js file into the global scope with indirect eval, the way Apps Script
// shares one global scope across files, so domain files call each other without require().
// `module` is undefined at global scope, so each file skips its node export line, as in Apps Script.
// Same realm as the tests, so arrays and dates compare normally. Returns globalThis.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'src', 'domain');
let loaded = false;

module.exports = function loadDomain() {
  if (!loaded) {
    for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js')).sort()) {
      (0, eval)(fs.readFileSync(path.join(DIR, f), 'utf8') + '\n//# sourceURL=' + f);
    }
    loaded = true;
  }
  return globalThis;
};
