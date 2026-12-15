// Local test of the app.team2714.com build: `npm run serve:web`, then open http://localhost:2715/
// Serves web/dist like Cloudflare Pages and runs the real /api and /signin handlers (web/lib/proxy.js), but
// answers server calls from the made-up data in scripts/preview-data.js instead of Apps Script.
// Sign in by opening http://localhost:2715/#id_token=test (ROLE=manager|mentor|student|parent, default manager).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('./build-web');

const PORT = Number(process.env.PORT) || 2715;
const ROLE = process.env.ROLE || 'manager';

// The preview data's google.script.run stand-in, run here in a sandbox.
const box = { window: { PREVIEW_ROLE: ROLE }, setTimeout, console, Date, JSON, Math, Proxy };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'preview-data.js'), 'utf8'), box);
const mock = box.window.google.script.run;

function upstream(fn, args) {
  if (fn === 'api_signInUrl') return Promise.resolve({ result: '' }); // no Google here: /signin shows its error page
  if (fn === 'api_signIn') {
    return new Promise((resolve) => mock.withSuccessHandler((r) => resolve({ result: { ok: true, sessionId: 'local', me: r.data } })).api_me('local'));
  }
  if (fn === 'api_signOut') return Promise.resolve({ result: { ok: true } });
  return new Promise((resolve) => mock.withSuccessHandler((r) => resolve({ result: r }))[fn].apply(null, args));
}

(async () => {
  const { handleApi, handleSignIn } = await import('../web/lib/proxy.js');
  build();
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost:' + PORT);
    let response;
    if (url.pathname === '/api' || url.pathname === '/signin') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined });
      response = url.pathname === '/api' ? await handleApi(request, upstream) : await handleSignIn(request, upstream);
    } else if (url.pathname === '/') {
      response = new Response(fs.readFileSync(path.join(__dirname, '..', 'web', 'dist', 'index.html')), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    } else {
      response = new Response('Not found', { status: 404 });
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(PORT, '127.0.0.1', () => console.log('app.team2714.com build: http://localhost:' + PORT + '/  (sign in: /#id_token=test)'));
})();
