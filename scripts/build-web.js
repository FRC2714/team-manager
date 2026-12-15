// Builds the static pages for app.team2714.com into web/dist (docs/web-domain.md).
// Same client files as the Apps Script page, with web/shim.js standing in for google.script.
// Cloudflare Pages runs this on every push to main: root directory "web", build command "node ../scripts/build-web.js".
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'web', 'dist');
const read = (f) => fs.readFileSync(f, 'utf8');

function page() {
  // The page cannot be filled in per visitor like the Apps Script one: sign-in goes through /signin,
  // and there is no automatic team2714.com sign-in (Google does not tell this site who is visiting).
  const vars = { signInUrl: '/signin', autoSession: '', me: '', contactEmail: 'contact@team2714.com' };
  const head = '<meta name="viewport" content="width=device-width, initial-scale=1"><title>2714 Team Manager</title>' +
    '<link rel="icon" href="data:,"><script>' + read(path.join(ROOT, 'web', 'shim.js')) + '</script>';
  return read(path.join(SRC, 'client', 'index.html'))
    .replace(/<\?!= include_\('([^']+)'\); \?>/g, (m, name) => read(path.join(SRC, name + '.html')))
    .replace(/<\?= (\w+) \?>/g, (m, name) => {
      if (!(name in vars)) throw new Error('No value for template variable ' + name);
      return JSON.stringify(vars[name]);
    })
    .replace('<head>', () => '<head>' + head);
}

function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const html = page();
  if (/<\?/.test(html)) throw new Error('A template tag was left in the page');
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  fs.copyFileSync(path.join(ROOT, 'web', '_headers'), path.join(OUT, '_headers'));
  return html;
}

if (require.main === module) {
  const html = build();
  console.log('Built web/dist/index.html (' + Math.round(html.length / 1024) + ' KB)');
}
module.exports = { build, page };
