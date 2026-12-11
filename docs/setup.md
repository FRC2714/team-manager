# Setup checklist

Do these in order. Mark each done with the date and who did it. The full spec is in `CLAUDE.md` section 5.

| # | Who | Step | Done |
| --- | --- | --- | --- |
| 1 | Greg | Create the private GitHub repo under the team org (`gh repo create <org>/team-manager --private`), then `git remote add origin ...` and push. | 2026-12-11: https://github.com/FRC2714/team-manager (private) |
| 2 | Greg (super admin) | Google Admin: custom admin role "Team Manager Automation" (Users: read, create, update, rename; Groups: all). Assign to manager@. Turn on 2-Step Verification for manager@ and store backup codes where the 4 managers can reach them. | |
| 3 | manager@ | Turn on the Apps Script API at https://script.google.com/home/usersettings | 2026-12-07 |
| 4 | manager@ | Create the Shared Drive "Team Manager". Add the 4 managers as Managers. | Drive found by setupSheets 2026-12-07. Confirm the 4 managers are members. |
| 5 | Greg, in a terminal | `npm install -g @google/clasp`, then `clasp login` and approve as manager@. | 2026-12-07 (clasp 3.4.1, logged in as manager@) |
| 6 | Claude | `clasp create --type standalone --title "2714 Team Manager" --rootDir src`, then `clasp push`. Move the script file into the Shared Drive. Commit `.clasp.json`. | Created and pushed 2026-12-07. Moving into the Shared Drive still to do. |
| 7 | manager@ | In the Apps Script editor, run `setupSheets` once and approve the permissions. It finds the Shared Drive, creates the folders, the Master and Restricted Sheets with every tab, and seeds `_config`. Safe to run again. | 2026-12-07 (ran in about 2.5 min) |
| 8 | Greg or manager@ | Paste secrets in Project Settings > Script Properties (see below). Claude never sees the values. | |
| 9 | Claude | Create or adopt the three calendars (ask first) and record IDs on the Calendars tab. | |
| 10 | Claude | Discord smoke test: post "Team Manager is connected" to #attendance-report, then delete it. | |

## Script Properties

Set by `setupSheets` (not secret, but leave them alone): `SHARED_DRIVE_ID`, `MASTER_SHEET_ID`, `RESTRICTED_SHEET_ID`, `FOLDER_*`, and `seq_*` (ID counters; never edit or delete these, or IDs could be reused).

Pasted by a human:

| Key | Where it comes from |
| --- | --- |
| `GIS_CLIENT_ID` | Google Cloud console for the script's project: APIs and Services > Credentials > Create OAuth client ID > Web application. See "Sign-in origin" below. |
| `DISCORD_BOT_TOKEN` | Discord developer portal > 2714 Team Manager > Bot > Reset Token |
| `DISCORD_CLIENT_SECRET` | Discord developer portal > OAuth2 |
| `GITHUB_TOKEN` | Phase 2. Fine-grained token for the team org, Members read/write |
| `ONSHAPE_ACCESS_KEY`, `ONSHAPE_SECRET_KEY` | Phase 2, only if Education allows it |

## Sign-in origin (needs checking on first deploy)

Google sign-in only works from origins listed on the OAuth client. Apps Script serves the page from a `*-script.googleusercontent.com` origin that is specific to the deployment. After the first web app deploy, open it, read the origin from the browser console error, and add it under "Authorized JavaScript origins" on the OAuth client. This step has not been tested yet; update this section once it works.

## Web app deployment

Deploy > New deployment > Web app. Execute as: Me (manager@). Who has access: Anyone with a Google account.
The manifest sets both, so `clasp create-deployment` gives the same result.

Live deployment (version 1, 2026-12-11): https://script.google.com/macros/s/AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn/exec
To ship a new version to the same URL: push to GitHub, `clasp push`, then `clasp update-deployment AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn`.

## clasp notes

- clasp 3 uses `clasp create-script` (older docs say `clasp create`).
- Creating a project overwrites `src/appsscript.json` with Google's default. Restore it with `git checkout -- src/appsscript.json` before `clasp push`.
- Script ID is in `.clasp.json` (not a secret). Editor: https://script.google.com/d/1DtzQu4k-NOQ9Yjxw-MCvDMnJXJJ1XaBFy4vf8bhEVHjiIqXuSQOui8pQ/edit
