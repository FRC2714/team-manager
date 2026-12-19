# Setup checklist

Do these in order. Mark each done with the date and who did it. The full spec is in `CLAUDE.md` section 5.

Steps that say to run `setupSheets` or `setupTriggers` in the editor can also be done from the web app: **Settings > System check > Repair** (admins). The same card lists missing triggers, which Script Properties are set (names only) and each job's last run.

| # | Who | Step | Done |
| --- | --- | --- | --- |
| 1 | Greg | Create the private GitHub repo under the team org (`gh repo create <org>/team-manager --private`), then `git remote add origin ...` and push. | 2026-12-11: https://github.com/FRC2714/team-manager (private) |
| 2 | Greg (super admin) | Give manager@ admin rights over users and groups. The plan was a custom role "Team Manager Automation" (Users: read, create, update, rename, suspend; Groups: all); instead manager@ was made a super admin, which covers it. Turn on 2-Step Verification for manager@ and store backup codes where the 4 managers can reach them. | 2026-12-15: manager@ is a super admin. 2-Step Verification and backup codes: confirm. |
| 3 | manager@ | Turn on the Apps Script API at https://script.google.com/home/usersettings | 2026-12-07 |
| 4 | manager@ | Create the Shared Drive "Team Manager". Add the 4 managers as Managers. | Drive found by setupSheets 2026-12-07. Confirm the 4 managers are members. |
| 5 | Greg, in a terminal | `npm install -g @google/clasp`, then `clasp login` and approve as manager@. | 2026-12-07 (clasp 3.4.1, logged in as manager@) |
| 6 | Claude | `clasp create --type standalone --title "2714 Team Manager" --rootDir src`, then `clasp push`. Move the script file into the Shared Drive. Commit `.clasp.json`. | Created and pushed 2026-12-07. Moving into the Shared Drive still to do. |
| 7 | manager@ | In the Apps Script editor, run `setupSheets` once and approve the permissions. It finds the Shared Drive, creates the folders, the Master and Restricted Sheets with every tab, and seeds `_config`. Safe to run again. | 2026-12-07 (ran in about 2.5 min). Re-run 2026-12-11. |
| 8 | Greg or manager@ | Paste secrets in Project Settings > Script Properties (see below). Claude never sees the values. | `GIS_CLIENT_ID` set 2026-12-13 (not a secret). Discord and GitHub still to do. |
| 9 | Claude | The old team calendars were gone, so `setupCalendars` created three new ones owned by manager@: "BBQ Robotics: Team Meetings", "Informational" and "Mentor-only". Managers on the Roles tab can edit all three; everyone in team2714.com can see Team Meetings and Informational. They are on the Calendars tab and sync every 15 minutes. | 2026-12-13 |
| 10 | Claude | Discord smoke test: run `discordSmokeTest` in the editor. It posts "Team Manager is connected" to #attendance-report, deletes it, and logs the role ids for `discord_role_ids`. Discord blocks Apps Script's servers, so all Discord calls go through the relay (see `docs/discord-relay.md`). | 2026-12-13: token saved, relay deployed, test post OK, role ids recorded |
| 11 | manager@ | Run `setupTriggers` in the editor once (installs calendarSync, checkinPosts, lateNudge, attendanceCutoff, weeklySummaries). Safe to rerun. | 2026-12-13 |
| 12 | Greg | Discord developer portal > OAuth2 > Redirects: add the web app `/exec` URL (see below) so "Connect Discord" works. Then paste `DISCORD_CLIENT_SECRET`. | Redirect saved 2026-12-13. Secret still to do. |
| 13 | Managers | When ready to retire ChronicleBot: set `discord_posting` to `on` on the Settings page. Until then no check-ins, reports or summaries are posted. The bot must be a member of every private channel it posts to (#mentors, #attendance-report, #compliance-alerts). | 2026-12-13: ChronicleBot retired, posting on, bot added to #mentors. `summary_email_parents` left off. |
| 14 | manager@ | Run `setupTriggers` again after the page speed update is live. It installs the `sheetChanged` triggers that let pages load from cached copies (see `docs/performance.md`). | 2026-12-15 via Settings > System check > Repair: all triggers installed. |
| 15 | manager@ | Season modules update: after `clasp push` and **before** `clasp update-deployment`, run `setupSheets` in the editor (adds the new tabs, columns and settings), then `setupTriggers` (adds morningReminders, tripPacket, complianceSweep, offboarding). | 2026-12-15 via Repair (also added `github_teams` and the Events `audience` column). Every job has run without errors. |
| 16 | Greg (super admin) | Suspending users is covered by manager@ being a super admin (step 2). Check that the Shared Drive allows sharing with people outside team2714.com, or parent chaperones cannot open trip packets. Keep external sharing blocked on the Restricted Sheet. | |
| 17 | Managers | On Settings, fill in `travel_attendance_threshold` and `lettering_rules` from the handbook. Turn `readiness_emails` on when families should get the Monday email. Enter screening dates on Records. | |
| 18 | Greg (super admin) | Before the first new student account: in Google Admin > Security > Authentication > Password recovery, turn on user password recovery for students (it is off by default for non-admin users). Without it, "Forgot password" sends nothing to the family's recovery email and a manager has to reset each new student's password by hand. Optional: make a Students org unit and put its path in `workspace_student_ou` on Settings. | |

## Script Properties

Set by `setupSheets` (not secret, but leave them alone): `SHARED_DRIVE_ID`, `MASTER_SHEET_ID`, `RESTRICTED_SHEET_ID`, `FOLDER_*`, and `seq_*` (ID counters; never edit or delete these, or IDs could be reused).

Pasted by a human:

| Key | Where it comes from |
| --- | --- |
| `GIS_CLIENT_ID` | Set 2026-12-13. OAuth client "Team Manager web app" in Cloud project `team-manager-517700`. See "Google sign-in" below. |
| `DISCORD_BOT_TOKEN` | Discord developer portal > 2714 Team Manager > Bot > Reset Token |
| `DISCORD_CLIENT_SECRET` | Discord developer portal > OAuth2 |
| `GITHUB_TOKEN` | Phase 2. Fine-grained token for the team org, Members read/write |
| `ONSHAPE_ACCESS_KEY`, `ONSHAPE_SECRET_KEY` | Phase 2, only if Education allows it |

## Google sign-in (done 2026-12-13)

- Cloud project `team-manager-517700` ("2714 Team Manager", org team2714.com), owned by manager@. It is used only for sign-in.
- Google Auth Platform: app name "2714 Team Manager", audience External (parents use personal Gmail), support and contact email manager@.
- OAuth client "Team Manager web app" (Web application). No JavaScript origins. Authorized redirect URIs: the production `/exec` URL below, and `https://app.team2714.com/` (docs/web-domain.md). The client secret is not used anywhere and was not saved.
- team2714.com accounts sign in automatically. Other accounts use the redirect.
- **Published (In production) 2026-12-13**, so any Google account, including personal Gmail, can use the redirect sign-in. No Google review was needed: no logo and only the `openid email` scopes. Adding a logo or more scopes later would require verification. The test user list no longer matters.
- Branding: homepage https://www.team2714.com, privacy policy https://frc2714.github.io/privacy/ (public repo FRC2714/privacy, GitHub Pages; source text in docs/privacy-policy.html). Authorized domains: team2714.com, frc2714.github.io. Moving the policy to team2714.com/privacy is tracked in an issue; update the Branding page when it moves.
- First admin: run `setupBootstrapAdmin` (server/setup.gs) from the editor as manager@. It adds manager@ to the Roles tab as manager and admin. Done 2026-12-13.
- Everyone else gets roles on the web app's **Team access** page (managers and admins). Only admins can give or take away admin, and the last admin cannot be removed. Each change is logged to RoleChanges and Audit.
- **Adults need a roster record.** Giving the mentor role to someone not in People asks for their first and last name and adds them to People (type mentor). Managers and admins can be added the same way. Without a People row there is nowhere to record screening, and an unscreened mentor is view-only. Rows marked "Not on the roster" on Team access can be fixed with Edit.
- **View-only never blocks manager tools.** A manager or admin who also has the mentor role but no current screening keeps Team access, Settings, Import roster and the other manager pages; only mentor actions are view-only until a manager records their screening on Records, Adults. (Added 2026-12-19 after a manager locked themselves out by adding the mentor role.) The four managers were added 2026-12-13 as manager and admin. Who they are is on the Team access page, not in this repo.

## Web app deployment

Deploy > New deployment > Web app. Execute as: Me (manager@). Who has access: Anyone (changed from "Anyone with a Google account" on 2026-12-14 for app.team2714.com; set by `webapp.access` in `src/appsscript.json`, see docs/web-domain.md).
The manifest sets both, so `clasp create-deployment` gives the same result.

Live deployment (created 2026-12-11, version 3 on 2026-12-13): https://script.google.com/macros/s/AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn/exec
To ship a new version to the same URL (never create a new deployment: the URL is the sign-in redirect URI): push to GitHub, `clasp push`, then `clasp update-deployment AKfycbxBZjCCT5_VzbywosSNUY7vXAwqPmQ4wORRWaGGrv1ur5ZGam4i5ralrn3RfdA4U2vn`.

## clasp notes

- `clasp run` does not work for this project (no API executable deployment). Use Settings > System check instead of running setup functions remotely.

- Google asks manager@ to re-verify clasp every so often (`invalid_grant` / `invalid_rapt`). Run `clasp login` again and approve as manager@.
- clasp 3 uses `clasp create-script` (older docs say `clasp create`).
- Creating a project overwrites `src/appsscript.json` with Google's default. Restore it with `git checkout -- src/appsscript.json` before `clasp push`.
- Script ID is in `.clasp.json` (not a secret). Editor: https://script.google.com/d/1DtzQu4k-NOQ9Yjxw-MCvDMnJXJJ1XaBFy4vf8bhEVHjiIqXuSQOui8pQ/edit
