// Loads every src/domain/*.js file into one shared global scope, the way Apps Script does,
// so domain files can call each other without require(). Returns the context.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'src', 'domain');
let ctx;

module.exports = function loadDomain() {
  if (ctx) return ctx;
  ctx = vm.createContext({ Intl, console });
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f });
  return ctx;
};
