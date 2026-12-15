// Loaded first on app.team2714.com. Stands in for Apps Script's google.script.run, url and history so the
// same client code runs outside Apps Script: each call is a POST to /api, which passes it to doPost.
(function () {
  function call(fn, args) {
    return fetch('/api', {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fn: fn, args: args })
    }).then(function (r) {
      return r.json().catch(function () { return { error: 'HTTP ' + r.status }; });
    }).then(function (j) {
      if (!j || j.error) throw new Error((j && j.error) || 'no answer');
      return j.result;
    });
  }

  // Same chaining as google.script.run: withSuccessHandler(f).withFailureHandler(g).api_name(args...)
  function runner(ok, fail) {
    return new Proxy({}, {
      get: function (_, key) {
        if (key === 'withSuccessHandler') return function (f) { return runner(f, fail); };
        if (key === 'withFailureHandler') return function (f) { return runner(ok, f); };
        if (key === 'withUserObject') return function () { return runner(ok, fail); };
        if (typeof key !== 'string') return undefined;
        return function () {
          call(key, Array.prototype.slice.call(arguments)).then(
            function (v) { if (ok) ok(v); },
            function (e) { if (fail) fail(e); else console.error(key + ': ' + e.message); });
        };
      }
    });
  }

  function params() {
    var one = {}, all = {};
    new URLSearchParams(location.search).forEach(function (v, k) { if (!(k in one)) one[k] = v; (all[k] = all[k] || []).push(v); });
    return { one: one, all: all };
  }

  window.google = {
    script: {
      get run() { return runner(null, null); },
      url: {
        getLocation: function (cb) { var p = params(); cb({ hash: location.hash.replace(/^#/, ''), parameter: p.one, parameters: p.all }); }
      },
      history: {
        replace: function (state, query, hash) { history.replaceState(state || null, '', location.pathname + (hash ? '#' + hash : '')); },
        push: function (state, query, hash) { history.pushState(state || null, '', location.pathname + (hash ? '#' + hash : '')); }
      }
    }
  };
})();
