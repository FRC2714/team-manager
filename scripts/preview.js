// Local preview of the web app with made-up data: `npm run preview`, then open http://localhost:2714/?as=manager
// Roles: manager, mentor, student, parent, expired (session times out), out (signed out), new (parent not registered yet).
// Nothing here touches Google, the sheets or Discord. Saves change the sample data until the page is reloaded.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const ROOT_QR_ = path.join(__dirname, '..', 'src', 'domain'); // the poster's QR code is drawn in the page here

const SRC = path.join(__dirname, '..', 'src');
const PORT = Number(process.env.PORT) || 2714;
const read = (f) => fs.readFileSync(f, 'utf8');

function page(role) {
  const vars = { signInUrl: '#sign-in', autoSession: role === 'out' ? '' : 'preview', me: '', contactEmail: 'contact@team2714.com' };
  const mock = '<script>window.PREVIEW_ROLE=' + JSON.stringify(role) + ';sessionStorage.clear();\n' + read(path.join(ROOT_QR_, 'qrCode.js')) + '\n' + read(path.join(__dirname, 'preview-data.js')) + '</script>';
  return read(path.join(SRC, 'client', 'index.html'))
    .replace(/<\?!= include_\('([^']+)'\); \?>/g, (m, name) => read(path.join(SRC, name + '.html')))
    .replace(/<\?= (\w+) \?>/g, (m, name) => JSON.stringify(vars[name]))
    .replace('</head>', () => '<meta name="viewport" content="width=device-width, initial-scale=1">' + mock + '</head>');
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  const role = /^[a-z]+$/.test(url.searchParams.get('as') || '') ? url.searchParams.get('as') : 'manager';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(page(role));
}).listen(PORT, '127.0.0.1', () => console.log('Preview: http://localhost:' + PORT + '/?as=manager'));
