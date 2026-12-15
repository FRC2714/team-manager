# app.team2714.com

The team app's address. Google does not let an Apps Script web app run on a custom domain, so the app is split:

- **Cloudflare Pages** (project `team2714-app`, owned by manager@) serves the pages. They are the same client files as
  the Apps Script page (`src/client`), built into `web/dist` by `scripts/build-web.js`, with `web/shim.js` standing in
  for `google.script.run`.
- **Pages Functions** (`web/functions`) forward each server call to Apps Script:
  - `POST /api` with `{fn, args}` goes to the web app's `doPost`, which runs that `api_` endpoint. Only `api_` names
    get through, at both ends. Each endpoint still checks the session and role, exactly as before.
  - `GET /signin` asks Apps Script for a fresh Google sign-in link and goes there. Google sends the person back to
    `https://app.team2714.com/` with the ID token in the address, the page signs in with it and clears it.
- **Apps Script** keeps everything else: sheets, rules, jobs, Discord, email.

Nothing secret is stored at Cloudflare. The session id travels inside each call, as it did with google.script.run.

The old `/exec` address keeps working (people with old bookmarks, the Discord account link). Since the deployment's
access is "Anyone", Google no longer signs team2714.com accounts in by itself there: everyone clicks "Sign in with Google".

## Why

IONOS used to show the `/exec` page inside a frame at app.team2714.com. Browsers that block third-party cookies
(Safari, every iPhone and iPad browser, Firefox, Brave, Chrome incognito) did not send the Google sign-in cookie into
that frame, so Google answered with "400. The server cannot process the request because it is malformed."

## One-time setup (manager@ or Greg)

1. **Cloudflare** (dashboard, signed in as manager@): Workers & Pages > Create > Pages > Connect to Git.
   Install the Cloudflare app on GitHub for this repository only. Then:
   - Project name: `team2714-app`. Production branch: `main`.
   - Framework preset: None. Root directory: `web`. Build command: `node ../scripts/build-web.js`. Build output: `dist`.
   - Save and deploy. Open the `team2714-app.pages.dev` address it gives: you should see the sign-in page.
   - If the GitHub repo is ever deleted and recreated, the project stays tied to the old repo and stops building
     (Cloudflare cannot switch repos). Remove the custom domain, delete the project, and repeat these steps with the
     same name so the IONOS record still fits. Done 2026-12-15 when the repo was recreated.
2. **Custom domain**: in the Pages project, Custom domains > Set up a custom domain > `app.team2714.com`.
   Cloudflare shows a CNAME target (`team2714-app.pages.dev`).
3. **IONOS** (Domains & SSL > team2714.com > app): remove the frame forwarding, then add a DNS record
   `CNAME app -> team2714-app.pages.dev`. Wait for Cloudflare to show the domain as Active (minutes to an hour).
4. **Google Cloud** (project `team-manager-517700`) > APIs & Services > Credentials > OAuth client
   "Team Manager web app" > Authorized redirect URIs: add `https://app.team2714.com/` (with the slash). Keep the `/exec` one.
5. Open https://app.team2714.com, sign in, click around.
6. In the app: Settings > `app_url` = `https://app.team2714.com/`. From then on emails, Discord posts and the
   Discord-link page point there. Blank means the `/exec` address.

## Changing it

- Client pages: edit `src/client` as usual. A push to main rebuilds the Cloudflare site on its own; `clasp push`
  and `clasp update-deployment` update the `/exec` page and the server.
- Ship the server first when a change adds or renames an endpoint: the new pages call it as soon as they go live.
- Try the build locally: `npm run serve:web`, then open http://localhost:2715/#id_token=test (made-up data from
  `scripts/preview-data.js`, through the real `/api` handler). `ROLE=parent npm run serve:web` for another role.
- Tests: `test/webDomain.test.js`.

## When it breaks

- **Pages load but every action says "Could not reach the server"**: open `https://app.team2714.com/api` in a
  browser; "method_not_allowed" means the Function runs. Then check the Apps Script deployment is live and its access is
  "Anyone" (`webapp.access` in `src/appsscript.json` is `ANYONE_ANONYMOUS`). Cloudflare > the project > Functions >
  Real-time logs shows errors such as "Apps Script answered 403".
- **"Sign-in is not available"**: `GIS_CLIENT_ID` is missing in Script Properties, or Apps Script is down.
- **Google says redirect_uri_mismatch**: step 4 is missing or has no trailing slash.
- **Cloudflare is down**: use the `/exec` address. It is the same app (docs/web-app-down.md).
