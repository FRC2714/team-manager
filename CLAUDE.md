# 2714 Team Manager

Team management system for FRC Team 2714 (BBQ Robotics), built entirely on the team's Google Workspace (team2714.com) plus a Discord bot. It replaces Notion and scattered spreadsheets for members, calendar and attendance, account setup, purchase requests, the fabrication queue and youth protection checks.

This file is the full build spec. Read it before writing code. When a decision here conflicts with a convenient shortcut, the decision wins; if something here looks wrong, ask before changing it.

Reference artifacts (owner: Greg Needel; may not be readable from this environment):
- Spec doc: https://claude.ai/artifact/DArY3gr8YXxAe2CH7enrZ3
- Clickable prototype of the UI: https://claude.ai/artifact/JMzQQCEjQSd5ZGnXvM11kp

---

## 1. Principles

1. **Sheets are the database, the web app is a view.** If the app breaks, the data is still a readable spreadsheet a mentor can work in directly.
2. **Collect once, reuse everywhere.** Registration collects everything; every other module reads from it.
3. **Least access by default.** Students see their own record and team-wide info, never other families' private data.
4. **Automate the boring, keep a human on the risky.** Invites, reminders and posts run on their own. Spending money, removing people and closing compliance findings need a click from an authorized adult.
5. **Nothing to host.** Everything runs in Apps Script on schedules. No servers, no Docker, no paid services.
6. **Built for the next maintainer.** Plain JavaScript, small files, a runbook per module in `docs/`.

Non-goals: replacing FIRST's own registration (FIRST dashboard stays the source for Youth Protection screening and FIRST consent), full accounting (QuickBooks stays the books), match scouting.

---

## 2. Decisions already made

| Topic | Decision |
| --- | --- |
| Organization | Independent nonprofit. No school district policy applies; the board owns the privacy and retention policy. |
| Workspace | Google Workspace for Nonprofits (free), domain team2714.com. |
| Owner account | `manager@team2714.com` owns the script, sheets, calendars, triggers and the Shared Drive. The plan was a custom admin role limited to user and group management; Greg made it a super admin instead (recorded 2026-12-15). Keep 2-Step Verification on and clasp access limited, since anyone who can edit the script acts as a super admin. |
| Students | Get team2714.com accounts, created by the system at registration. |
| Parents | Get no team account. They sign in with the personal Google account listed on their household record. |
| Admins | The `manager` role in Discord (4 people) and the matching Roles tab entries. They get the Admin role and Restricted Sheet access. |
| Purchases | Every purchase is approved individually by a manager against internal budget limits. Several people hold team cards; each order records which card holder placed it. |
| Money | Families pay dues by Zelle into the team bank account, or by PayPal when `paypal_email` is set (added 2026-12-16); books are in QuickBooks. This system tracks who owes and who paid. QuickBooks matching is a later phase. |
| Onshape | Education edition, minimal API access. Account access is a generated checklist for a mentor, not automation. Part-release checks via API key are tested in Phase 2 with a manual fallback. |
| Attendance rules | Travel and lettering thresholds come from the team handbook and are entered in `_config`. |
| Chat platform | Discord only (no Slack). The existing ChronicleBot is retired once our check-in posts are confirmed working. |
| Discord interactivity | No slash commands or buttons (they need an always-on HTTPS endpoint with Ed25519 verification that Apps Script cannot serve reliably). Bot posts link to web app pages instead. A small hosted helper can be added later if wanted. |
| Discord relay | Discord answers guild and channel calls from Google's servers with 403 40333, so every Discord call goes through a Cloudflare Worker (`relay/worker.mjs`, free plan, owned by manager@). It holds no secrets: Apps Script sends the token per request and the Worker only forwards our bot's calls to our guild. Decided 2026-12-13. Runbook: `docs/discord-relay.md`. |
| Discord photo archive | Photos, videos and sound files from every channel the bot can see are copied to the Shared Drive (managers only). Decided 2026-12-31 by Greg. Runbook: `docs/discord-media.md`. |
| Web address | The app lives at https://app.team2714.com: Cloudflare Pages (owned by manager@, built from `web/` on every push to main) serves the client pages, and a Pages Function forwards each server call to the Apps Script `doPost`. This replaced IONOS frame forwarding, which broke Google sign-in in browsers that block third-party cookies (400 errors). Because the calls now come from Cloudflare, the deployment's access is **"Anyone"** (no Google login gate); every endpoint still checks our own session and role. Decided 2026-12-14. Runbook: `docs/web-domain.md`. |
| Calendar sharing | Events reach people's own Google Calendars because each team calendar is shared with students@, parents@ and mentors@ (Mentor-only: mentors@), not by adding groups as guests. Google capped outside guests per account and new events lost their guests. Decided 2026-12-16 by Greg, who approved the one-time add-this-calendar email to families. |
| Youth protection | No bot can read Discord DMs. The adult-student messaging rule is policy (handbook and consent form); the system runs a nightly sweep of everything it can see. |

---

## 3. Architecture

```
Team portal (Google Site)   Web app (Apps Script)   Google Forms
          \                        |                    /
           +----------> Master Sheet (+ Restricted Sheet) <---------+
                         /         |          \                     |
              Shared Drive   Calendar + Groups   Scheduled jobs ----+--> Discord / GitHub / Onshape APIs
```

- **Shared Drive "Team Manager"**, owned by manager@, holds the Master Sheet, Restricted Sheet, uploads, receipts, fab files, backups and runbooks. Managers are Managers of the drive.
- **Master Sheet**: one tab per table (section 6). Protected ranges; a hidden `_config` tab.
- **Restricted Sheet**: medical, insurance and consent data only. Shared with managers only. Never copied into the Master Sheet, emails, Discord or exports.
- **Apps Script project** (this repo, deployed with clasp). One standalone project bound to nothing; it opens sheets by ID.
- **Web app**: `HtmlService`, single page with client-side routing. Role checked on every server call.
- **Google Forms** only where a plain form is enough (registration and annual renewal may be a Form or a web app page; choose the web app if prefill and multi-student households get awkward in Forms).
- **Google Site**: front door with calendar embed, handbook links, link to the web app.
- **Calendars**: three Google Calendars owned by manager@ (section 8).
- **Google Groups**: existing team2714.com groups, membership driven by the roster (section 7).

### Apps Script constraints to design around
- Executions time out at about 6 minutes. Batch jobs process in chunks, store a cursor in Script Properties or a `Jobs` row, and resume on the next trigger.
- Daily quotas apply to email and `UrlFetchApp`. Batch reminders; never send one email per event per person if a digest works.
- Use `LockService.getScriptLock()` around any read-modify-write of a sheet that a trigger and a user could hit at once.
- Read and write sheet ranges in bulk (`getValues` / `setValues`), never cell by cell in loops.
- Archive transactional tabs (Attendance, Purchases, FabJobs, StatusHistory, CheckinPosts) to a season file each June.

### Web app identity (important gotcha)
Deploy the web app to execute as **manager@** with access **"Anyone"** (since 2026-12-14, see "Web address" in section 2; it was "Anyone with a Google account"). People use https://app.team2714.com; the `/exec` URL still works. When executing as the owner, `Session.getActiveUser().getEmail()` is reliable for team2714.com users but returns an empty string for users outside the domain (parents). Therefore:
- **team2714.com visitors** on the `/exec` page were signed in by `doGet` from `Session.getActiveUser()` (trusted only for that domain). With "Anyone" access Google no longer says who is visiting, and app.team2714.com cannot know, so in practice everyone uses the sign-in link below.
- **Everyone else** clicks a "Sign in with Google" link: an OpenID Connect redirect (`response_type=id_token`, `scope=openid email`, a nonce issued by `doGet`) whose `redirect_uri` is the page's own address: `https://app.team2714.com/` (link from the `/signin` Pages Function, nonce from `api_signInUrl`) or the `/exec` URL. Both are registered on the OAuth client. The client reads the ID token from the top URL fragment with `google.script.url.getLocation`, then clears it.
- The Google Identity Services button is **not usable**: Google rejects `*.googleusercontent.com` (the Apps Script sandbox) as an authorized JavaScript origin. Decided 2026-12-13 after testing.
- Verify the token server-side (`https://oauth2.googleapis.com/tokeninfo?id_token=...`, check `aud` equals our OAuth client ID, `email_verified` is true, `exp` not passed, and the nonce is one we issued and has not been used). Cache verified sessions in `CacheService` for up to 1 hour keyed by a random session id, sent with each server call.
- Map the verified email to a person and role via the Roles and People tabs. Unknown emails see only a "not on the roster" page with a contact link.
- The OAuth client (Web application, no client secret used) lives in the Google Cloud project `team-manager-517700`; its ID is in Script Properties as `GIS_CLIENT_ID`. Its only authorized redirect URI is the production `/exec` URL, so the deployment ID must never change (ship with `clasp update-deployment`).

---

## 4. Repo layout and conventions

```
.
├── CLAUDE.md                  this file
├── README.md                  short human intro + setup steps
├── appsscript.json            manifest: scopes, advanced services, web app config, timeZone America/Chicago
├── .clasp.json                scriptId + rootDir "src" (commit it; it holds no secrets)
├── .claspignore
├── src/
│   ├── server/                Apps Script .js files (global scope, no modules)
│   │   ├── config.js          reads _config tab + Script Properties
│   │   ├── db.js              table access by header name, ID generation, audit logging
│   │   ├── cache.js           short-lived copies of sheet tabs so pages load fast (docs/performance.md)
│   │   ├── auth.js            ID token verification, roles, permission checks
│   │   ├── members.js
│   │   ├── calendar.js
│   │   ├── attendance.js
│   │   ├── discord.js         thin REST client with rate-limit handling
│   │   ├── provisioning.js
│   │   ├── purchases.js
│   │   ├── fab.js
│   │   ├── import.js          roster import from the application form (Import roster page)
│   │   ├── compliance.js
│   │   ├── records.js         dues, FIRST consent, screening, drivers, Monday emails (docs/records.md)
│   │   ├── signups.js         rides, chaperones, volunteers, shop supervision (docs/signups.md)
│   │   ├── help.js            Help needed: Discord ask before events with open spots, late-withdrawal email
│   │   ├── trips.js           travel rosters and emergency packets (docs/trips.md)
│   │   ├── offboarding.js     people leaving, 90-day deletion, June rollover (docs/season.md)
│   │   ├── inventory.js       stock, batteries, pit log (docs/inventory.md)
│   │   ├── partners.js        sponsors and outreach hours (docs/partners.md)
│   │   ├── reports.js         season report, exports, deposit matching (docs/reports.md)
│   │   ├── backup.js          Saturday copies of both sheets (docs/backups.md)
│   │   ├── jobs.js            trigger entry points, chunking, Jobs log
│   │   ├── home.js            home page: one call that gathers each module's summary
│   │   ├── activity.js        sign-in log and the managers' Activity log page (docs/activity.md)
│   │   ├── media.js           Discord photo archive (docs/discord-media.md)
│   │   └── webapp.js          doGet, server endpoints called via google.script.run
│   ├── domain/                PURE functions only: no Apps Script services, no I/O
│   │   ├── attendanceRules.js reaction -> status, hours, cutoff time, nudge rule
│   │   ├── calendarRules.js   meeting type, check-in post time, multi-day expansion, event diff
│   │   ├── summaryRules.js    weekly window, strike-through/new-tag rendering
│   │   ├── complianceRules.js finding kinds from roster + Discord snapshot
│   │   ├── provisioningRules.js desired vs actual access diff
│   │   ├── backupRules.js     which sheets need a copy, which old copies go
│   │   ├── fabRules.js        release checks, queue ordering, status transitions
│   │   ├── rosterImport.js    application form rows -> People, Households, Accounts, Emergency
│   │   ├── rosterView.js      roster table rows and shirt size counts
│   │   ├── helpRules.js       open spots, Discord help post timing and text, late withdrawal
│   │   ├── recordsRules.js, signupRules.js, tripRules.js, offboardRules.js, inventoryRules.js, reportRules.js
│   │   ├── homeView.js        home page to-dos, readiness summary, next events
│   │   ├── activityRules.js   activity log names, change sentences, filters, last sign-in
│   │   ├── mediaRules.js      Discord photo archive: which files, names, channels to read, errors
│   │   ├── qrCode.js          QR code SVG for the check-in poster
│   │   └── tableCache.js      packing sheet tabs for the cache
│   └── client/                HtmlService templates: index.html, css.html, js.html, ui.html (shared parts), per-view partials
├── test/                      node:test tests for src/domain, plus fakeAppsScript.js to run server code in memory (`npm test`)
├── scripts/                   local page preview with made-up data (npm run preview)
└── docs/                      runbooks: one per module + "if the web app is down"
```

Conventions:
- **Plain JavaScript (ES2020, V8 runtime).** No TypeScript, no bundler. Domain files end with `if (typeof module !== 'undefined') module.exports = { ... };` so node can test them while Apps Script ignores it.
- **Every rule with a branch lives in `src/domain/` and has tests.** Server files glue services to domain functions.
- **Tables are accessed by header name**, never column position. `db.js` maps headers once per execution.
- **IDs**: prefix + zero-padded counter, e.g. `P-0042` (person), `H-0012` (household), `E-0105` (event), `R-0031` (purchase request), `J-0207` (fab job), `F-0009` (finding). Never reuse IDs. Tables link by ID, never by name.
- **Every table has** `created_at`, `updated_at`, `updated_by`. Every write appends to the Audit tab (timestamp, user, tab, row id, field, old, new).
- **Secrets only in Script Properties.** Never in the sheet, code, commits, logs or chat.
- **Timezone**: America/Chicago everywhere (`appsscript.json` timeZone and all date math).
- **User-facing text**: plain, short, no em dashes. Write "REV" in all caps when referring to the vendor.
- **Commits**: small and descriptive. Push to GitHub before `clasp push` to production deployments.

### Working as a team (more than one developer, added 2026-12-16)
Several people (and their Claude Code sessions) change this app. `docs/developing.md` is the developer guide: access needed, setup, making a change, deploying. These rules apply to every person and every agent:
- **GitHub issues are the to-do list.** Every open piece of work lives in an issue on FRC2714/team-manager: bugs, requests, follow-ups, ideas, decisions waiting on a manager. Not chat, Discord or memory.
  - Before starting, check the open issues (`gh issue list`) for the same work.
  - Assign the issue to the person doing it.
  - Label it `bug` or `enhancement`, `phase N`, and `needs decision` when a manager must choose.
- **Agents keep issues up to date as they work:**
  - Open an issue for any request or follow-up that is not finished in the same session, including work deferred, blocked or waiting on a decision.
  - Comment with findings and blockers, and link the pull request (`Closes #N` in its body).
  - Close the issue once the change is deployed, with the version number (for example @41).
  - If work stops partway, comment where it stands and what is left.
- **Docs change with the code**, in the same pull request: the module runbook in `docs/`, and this file when a table, column, setting, job or decision changes. A doc that no longer matches the app is a bug.
- **Branch, pull request, merge.** Branch from an up-to-date `main`; never commit straight to `main`. Small pull requests, merged often.
- **Deploy only from an up-to-date `main`:** `git checkout main && git pull`, `npm test`, `clasp push -f`, then `clasp update-deployment <the one deployment id>`. `clasp push` uploads the whole working folder, so pushing a branch or a stale checkout silently removes other people's merged work from the live app. Never create a new deployment.
- **Each person uses their own login** (their own team2714.com account for clasp, their own GitHub account). Nobody signs in as manager@ to develop. Apps Script Editor access acts as manager@, a super admin, so only managers grant it and they remove it when someone stops working on the app.

---

## 5. Setup checklist (do in order)

Some steps are for Greg (needs super admin or a human sign-in). Mark them done in `docs/setup.md`.

1. [Greg] Create the private GitHub repo under the team's GitHub org, e.g. `gh repo create <org>/team-manager --private`. Made public 2026-12-15 so other teams can learn from it, then deleted and recreated the same day with cleaned history (issues copied, old pull requests gone). Because it is public: no secrets, no real names, emails or phone numbers of members or families, and no sheet, Drive or calendar IDs in the repo; sample data stays made up.
2. [Greg] In Google Admin as super admin: give manager@ user and group admin rights (planned as a custom role "Team Manager Automation"; manager@ is a super admin instead, as of 2026-12-15). Turn on 2-Step Verification for manager@ and store backup codes where the 4 managers can reach them.
3. [manager@] Turn on the Apps Script API at https://script.google.com/home/usersettings.
4. [manager@] Create the Shared Drive "Team Manager"; add the 4 managers as Managers.
5. [Greg, in a terminal] `npm install -g @google/clasp`, then `clasp login` and approve as manager@. Claude Code never handles the password. After development, revoke clasp access in manager@'s Google Account security settings if it is no longer needed.
6. [Claude] `clasp create --type standalone --title "2714 Team Manager" --rootDir src`, move the script file into the Shared Drive, commit `.clasp.json`.
7. [Claude] Run `scripts/` helpers to create the Master Sheet and Restricted Sheet with all tabs and headers (section 6) inside the Shared Drive; record their IDs.
8. [Greg or manager@] Paste secrets into Project Settings > Script Properties (section 12). Claude never sees the values.
9. [Claude] Create the three calendars (or adopt existing team calendars; ask first) and record IDs in `_config`.
10. [Claude] First Discord smoke test: post "Team Manager is connected" to #attendance-report, then delete it.

---

## 6. Data model

All tabs: column A is the ID; header row 1; `created_at`, `updated_at`, `updated_by` at the end.

### Master Sheet

| Tab | One row per | Columns |
| --- | --- | --- |
| People | Person | person_id, type (student, parent, mentor, alumni, sponsor_contact), first, last, preferred_name, pronouns, team_email, personal_email, phone, grad_year, school, subteam, status (active, inactive, alumni), household_id, photo_url, shirt_size, can_drive, screening_completed, screening_expires, discord_user_id, trained_machines (comma list of machine_ids), left_date, driver_verified_until, employer, employer_gives (match, grant, both, no, unsure; guardians answer at registration) |
| Households | Family | household_id, address, primary_guardian_id, secondary_guardian_id, preferred_language, payment_contact_id, signin_emails (comma list of guardian Google accounts) |
| Accounts | Person x service | account_id, person_id, service (workspace, discord, github, onshape, first_dashboard), handle, external_id, status (requested, invited, active, removed, mentor_task), last_checked, last_error |
| Forms | Person x document x season | form_id, person_id, form_type (team_registration, first_consent, media_release, handbook_ack, code_of_conduct), season, status, file_link, received_date, expires, form_version |
| Dues | Person x season | dues_id, person_id, season, amount_due, amount_paid, method (zelle, paypal, check, other), paid_date, scholarship, balance |
| Calendars | Google Calendar | calendar_key, calendar_id, role (team_meeting, informational, mentor), discord_channel_id |
| Events | Calendar event | event_id, calendar_role, gcal_event_id, gcal_link, title, description, location, start, end, meeting_type (hourly, all_day, multi_day, multi_day_child), parent_event_id, hours, required, meals, status (active, edited, cancelled), last_synced_snapshot (JSON), audience (comma list: students, leads (student_lead role), mentors, parents, sub:<Subteam>; blank = everyone), help_post (JSON of the Help needed post in Discord) |
| CheckinPosts | Event x Discord post | post_id, event_id, channel_id, message_id, posted_at, cutoff_at, status (open, closed, failed, cancelled), last_error, shown_snapshot (JSON of the event as the post shows it) |
| Attendance | Person x event | attendance_id, event_id, person_id, rsvp (attending, not_attending, no_response), rsvp_source (discord, web), rsvp_at, reactions (raw list), has_clock, note, checked_in_at, checked_out_at, hours_credited, nudged_at, checkin_via (kiosk, phone), checkin_place (shop, away, unknown; blank = not checked) |
| Signups | Slot | slot_id, event_id, slot_type (meal, ride, chaperone, volunteer, shop_supervision), label, person_id, household_id, notes, status (pending, confirmed), seats, riders (comma list of person_ids) |
| WeeklySummaries | Posted summary | summary_id, kind (team, mentor), channel_id, message_id, window_start, window_end, shown_snapshot (JSON of events as first shown), thread_message_id |
| Purchases | Purchase request | req_id, requester_id, item, vendor, part_number, link, qty, unit_price, shipping, total, budget_line, priority (blocking, this_week, nice_to_have), need_by, why, subteam, status (submitted, lead_review, approved, in_cart, ordered, received, closed, rejected, cancelled), approver_id, approved_at, card_holder_id, order_number, order_date, tracking, received_date, receipt_link, comments (JSON), group_id (first req_id of the lines submitted together) |
| Budget | Line x season | budget_id, line, season, allocated, committed, spent, owner_id |
| Reimbursements | Reimbursement | reimb_id, person_id, req_id, amount, receipt_link, paid_date |
| Projects | Fab project | project_id, name, archived (Miscellaneous is built in and cannot be removed) |
| Machines | Machine | machine_id, name, processes (comma list), location, status (up, in_use, maintenance), maintenance_note, reported_by, reported_at, last_service, howto_link, photo_url, owner_id, kind (printer, router, fiber, co2, other; sets processes), materials (JSON list of {name, max thickness, signoff}), max_size, notes |
| FabJobs | Fab job | job_id, requester_id, project_id, name, process, machine_id (blank = process queue), qty, material, color, due, priority, designer_notes, file_folder, onshape_url, onshape_document_id, onshape_version_id, onshape_element_id, onshape_part_id, part_number, release_checks (JSON), status (backlog, in_progress, review, done), queue_position, assignee_id, bin_location, send_back_reason, batch_id (first job of a many-part release), batch_name, print_use (structural, low_force, prototype, flexible), thickness, qty_done, needs_signoff, signoff_by |
| StatusHistory | Fab status change | history_id, job_id, from_status, to_status, actor_id, reason, at |
| Inventory | Stock item | item_id, name, vendor, part_number, bin, qty, reorder_point, cost |
| Sponsors | Sponsor | sponsor_id, org, contact_person_id, tier, amount, in_kind, thank_you_sent, logo_link, renewal_date, contact_name, contact_email, notes |
| Outreach | Activity x person | outreach_id, event_id, person_id, hours, description, date |
| Trips | Trip | trip_id, event_id, name, start_date, end_date, notes, status (planned, cancelled), packet_file_id, packet_link, packet_built_at, packet_roster, packet_error |
| TripPeople | Person x trip | trip_person_id, trip_id, person_id, role (student, chaperone), note |
| Batteries | Battery | battery_id, label, year, status (good, practice, retired), notes |
| BatteryLog | Battery use | log_id, battery_id, at, action, match, voltage, resistance, note, person_id |
| PitLog | Robot issue | pit_id, at, event_id, match, issue, fix, status, person_id, fixed_by, fixed_at |
| Deposits | Bank deposit | deposit_id, date, amount, description, source_key, status (new, matched, ignored), dues_id, matched_by |
| Incidents | Incident | incident_id, date, event_id, people, type, description, action_taken, guardian_notified, reported_by |
| Findings | Compliance finding | finding_id, kind, subject_key, subject_label, details, first_seen, last_seen, status (open, acknowledged, resolved, auto_closed), closed_by, close_reason, discord_message_id |
| ScreeningHistory | Screening change | screening_id, person_id, type, completed, expires, recorded_by |
| RoleChanges | Role change | change_id, person_id, system (discord, groups, roles_tab), from, to, actor, at |
| Provisioning | Pending access job | prov_id, person_id, service, action (invite, add_role, remove_role, remove, create_user, add_group, remove_group), target, reason, status (pending, approved, done, failed, skipped), approved_by, result |
| Roles | Email | email, person_id, roles (comma list: student, student_lead, parent, mentor, manager, admin), chaperone_from, chaperone_to |
| Jobs | Job run | run_id, job, started, finished, rows_processed, cursor, status, error |
| Audit | Write | timestamp, user, tab, row_id, field, old, new |
| SignIns | Sign-in, sign-out or refused sign-in | timestamp, email, person_id, roles, event (sign_in, sign_out, refused), method (google, team_account), detail (refusal reason). Shown with Audit and AccessLog on the managers' Activity log page (docs/activity.md) |
| MediaChannels | Discord channel or thread | channel_id, channel, thread, last_message_id, latest_message_id, saved, not_saved, status (waiting, done, no_access) |
| DiscordMedia | Photo, video or sound file from Discord | attachment_id, posted_at, channel, thread, author, person_id, file_name, type, size_mb, status (saved, too_large, missing, failed), file_link, message_link, message_text, archived_at |
| _config | Setting | key, value (see section 12) |

### Restricted Sheet

| Tab | One row per | Columns |
| --- | --- | --- |
| Emergency | Person | person_id, contact1_name, contact1_relation, contact1_phone, contact2_name, contact2_relation, contact2_phone, allergies, medications, conditions, physician, preferred_hospital |
| Insurance | Person | person_id, carrier, policy_holder, member_id, group_number, card_front_link, card_back_link |
| Consent | Person x season | person_id, season, guardian_name, guardian_email, medical_authorization, photo_release, travel_consent, signed_on, form_version, document_link, expires_on (default signed_on + 1 year), recorded_by |
| AccessLog | Card view or export | timestamp, viewer_email, person_id, action |

---

## 7. Roles, permissions and Google Groups

| Role | Who | Sees | Can do |
| --- | --- | --- | --- |
| student | Rostered students | Own record, calendar, roster names and handles, request queues, inventory | RSVP, sign up, submit purchase and fab requests, update own handles and contact info |
| student_lead | Captains, subteam leads | Student view plus their subteam's requests and attendance | Triage and comment on requests, run fab queue, mark fab review |
| parent | Listed guardians | Own children's records, calendar, signups, payment status | RSVP for their students, meal and ride signups, update family info, upload forms |
| mentor | Screened adults | All non-restricted member data, all queues, attendance | Approve fab jobs, mark payments |
| manager | The 4 managers | Everything including the Restricted Sheet | Approve purchases, approve provisioning and removals, edit roles, close findings |
| admin | manager@ plus managers | Everything | Change config, deploy, manage secrets |

Rules:
- Students never see other families' phone numbers, addresses or payment status.
- The mentor role requires current Youth Protection screening; it downgrades to view-only automatically when `screening_expires` passes (or none is recorded). View-only covers mentor actions only: a manager or admin keeps manager tools. Giving the mentor role on Team access adds the person to People if they are not there yet, so screening can be recorded.
- Emergency cards are visible to managers always, and to chaperones only between `chaperone_from` and `chaperone_to`. Every view writes an AccessLog row.

Existing Google Groups (team2714.com). The system keeps membership correct; the nightly reconcile reports manual edits that disagree with the roster before changing them.

| Group | Members come from | Managed |
| --- | --- | --- |
| students@ | People: type student, status active | Automatic |
| parents@ | Guardians of active students | Automatic |
| mentors@ | Roles: mentor or manager, screening current | Automatic |
| business@, awards@ | `group_subteams` maps a subteam to a group. There is no Business subteam (2026-12-15), so both are manual for now | Manual |
| alumni@ | Students who graduated or left | Automatic |
| alumniparents@ | Guardians of alumni with no active student on the team | Automatic |
| full-team@ | Nested groups: students@, parents@, mentors@ (no direct members) | Set once |
| leadership@ | The 5-person leadership group; grants Admin role | Manual, leadership only |
| admin@ | Admin role | Manual |
| contact@ | Public inbox | Manual |
| classroom_teachers@ | Teacher contacts at member schools | Manual |

---

## 8. Calendar, attendance and signups (Phase 1 and 2)

### Calendars
| Calendar | Holds | Attendance |
| --- | --- | --- |
| Team Meetings | Build meetings, open shop, competitions, outreach the team attends | Yes, hours = event length |
| Informational | School closures, deadlines, kickoff stream | No |
| Mentor-only | Adult availability, leadership meetings | No |

- Sync every 15 minutes with the Advanced Calendar service using `syncToken` incremental sync per calendar. On a 410 response, do a full resync.
- Meeting type from shape: hourly (timed, one day), all_day (date-only, one day; Google's end date is exclusive), multi_day (date-only spanning days). A Team Meetings multi_day event generates one `multi_day_child` all-day event per day; children carry attendance, the parent does not. If the span changes, add or cancel children; never alter a finalized child.
- Title tag `[MEALS]` creates meal slots. `required` = true for Team Meetings unless the title has `[OPTIONAL]`.

### Discord check-in post (team_meeting events only)
- Post time: hourly = 4 hours before start; all_day = 4 pm the day before; multi_day children = all posted together 2 days before the first day at 4 pm. All configurable in `_config`.
- Post to #announcements with `@everyone` (send `allowed_mentions: {parse: ["everyone"]}`), an embed with title, time, location, description and a link to the calendar event, and the legend: react 👍 coming, 🕐 late or leaving early, ❌ can't make it, closes at the cutoff.
- The bot adds 👍, 🕐 and ❌ itself so people can click.
- Status rule (pure, tested): 👍 (any skin tone) present = attending, regardless of other reactions; any other reaction without 👍 = not_attending; nothing = no_response. Clock category = any clock face, alarm clock, stopwatch or timer emoji.
- Late nudge (every 10 min): a person with a clock reaction and no 👍, not yet nudged, gets one DM: "Coming late? Add 👍 too so you are counted." with a link to the post.
- Parents RSVP in the web app. Web and Discord RSVPs merge; most recent wins.
- Cutoff: midnight after the event, or 10 am next day if the event ends at or after midnight. At cutoff: re-read all reactions (paginate `GET .../reactions/{emoji}?limit=100&after=`), read thread replies as notes, write Attendance rows, edit the post header to "Attendance closed: <title>", remove `@everyone` and the legend, keep the details. If any Discord call fails or a reacting user has no attendance row, do NOT finalize: mark the post `failed`, DM managers, and wait for a manual rerun from the web app.
- Roster for an event: active students and mentors (from People) the event is for (its `audience`; blank = all of them) plus anyone who reacted 👍. People without a linked `discord_user_id` are listed as "not linked" in reports.
- Report to #attendance-report after a successful cutoff: top line "<title>: N attended (H hrs each) · N didn't attend · N no response", then a thread reply with a monospace table (Name, Status, Reactions, Note).
- The shop tablet check-in (web app kiosk view) records actual check-in and check-out. When it disagrees with RSVP, check-in wins; "RSVP yes, never checked in" is flagged in the report.
- Phone check-in (decided 2026-12-19): a QR code by the shop door opens the Check in page; people tap "I'm here" once on their own phone. Check-in only: it counts for the whole scheduled meeting. At the shop the phone's position is compared with `shop_location` and only `shop`, `away` or `unknown` is saved (never the position); away and unknown are flagged in the report, not refused. The tablet stays as a backup. Runbook: `docs/attendance.md`.

### Calendar changes after a post exists
- Edited: rewrite the post with ✏️ and the changed fields, plus a thread reply naming what changed. Reactions carry over.
- Cancelled: strike through the details (line by line), add a cancellation notice on top, drop the legend, mark the post cancelled. No cutoff, no hours.

### Weekly summaries
- Team summary: Sunday 12:00 to #announcements, covering the 7 days starting the next day (rolling window). One line per event; multi_day parents listed once with the date range; children never listed. Informational events go in a thread reply (only if there are any). Edited in place all week: changed events struck through with the new line below and "(updated: fields)", cancelled marked, new events appended with "New". Compare against the event as first shown in that summary. Never delete old summaries. Also email the same content to parents@.
- Mentor summary: Sunday 12:00 to #mentors, 14-day window, includes events already underway. No in-place edits.

### Follow-up
- No-response alert: Monday 9:00 to #mentors. Anyone whose last N (default 3) tracked team meetings were all no_response, split into students and mentors. Skip people with fewer than N tracked meetings.
- Self-serve: anyone sees their own season attendance and hours in the web app. Full-team CSV is manager-only and delivered by email to the requester, never posted.
- Season = July 1 to June 30.

### Signups (web app, because parents are not on Discord)
All of these are on the Help needed page (`#help`) with sign up and withdraw; withdrawing less than 3 days out emails the managers, and Discord gets a post 2 days before an event with open spots. Meal (one family per meal in `meal_slots`, by default a vegetarian and a meat meal for 20 each; auto for `[MEALS]` or added by staff, headcount from RSVPs, dietary counts with allergies shown only as "see lead mentor"), ride (drivers with confirmed license and insurance), chaperone (screened adults; grants emergency card access for those dates), volunteer, shop supervision (warn if unfilled). Reminders by email.

---

## 9. Members, registration and account provisioning (Phase 1, automation in Phase 2)

### Registration
One flow per household per season. Returning families get it prefilled. Collect: household and guardians; each student (name, preferred name, pronouns optional, grad year, school, subteam, shirt size, photo); emergency contacts, allergies, medications, conditions, physician, hospital; insurance with card photos; account handles (Discord via "Connect Discord", GitHub username, Onshape email); media release; handbook and code of conduct acknowledgment with document version; dues and scholarship request. On submit: write People, Households, Accounts, Forms, Dues and Restricted Sheet rows; queue provisioning; email a confirmation with the family's checklist. Managers also get "Save changes only" on an existing family: names, emails, phones and student details without the required fields, agreements or email (added 2026-12-16 to fix guardian Google emails).

### Profile and roster views
- Profile: checklist with due dates, accounts with status, attendance this season, requests, guardians, Emergency card button (managers and active chaperones).
- Readiness board: students x required items, red/green; filters All, Has gaps, Ready. This is the main pre-kickoff and pre-competition screen.
- Contact export (managers), alumni list.

### Emergency card
One page per student from the Restricted Sheet with tap-to-call numbers. Trip packet: 3 days before a travel event, build one PDF for the travel roster, share it to that trip's chaperones only, expire access 48 hours after the event. Every view logged.

### Provisioning
- Nightly reconcile compares desired access (rules in `_config` mapping role and subteam to access) with actual access and writes Provisioning rows. A manager clicks "Run approved" in the web app. Removals always need explicit approval.
- Workspace: create user (AdminDirectory.Users.insert), set org unit, add to groups (AdminDirectory.Members.insert/remove).
- Discord: link via OAuth (`identify` scope, plus `guilds.join` if we add members directly); add and remove roles with `PUT/DELETE /guilds/{guild}/members/{user}/roles/{role}`; list members with `GET /guilds/{guild}/members?limit=1000&after=`. The bot's role sits above Student, Mentor, Parent and Alumni, so it can manage only those.
- GitHub: fine-grained token scoped to the team org with Members read/write. Invite with `POST /orgs/{org}/invitations` (invitee_id, role direct_member, team_ids); team membership with `PUT /orgs/{org}/teams/{team_slug}/memberships/{username}`; remove with `DELETE /orgs/{org}/memberships/{username}`.
- Onshape: generate a mentor checklist (email, which team and class) and mark done when confirmed.
- Offboarding (status to inactive or alumni): students@ to alumni@, guardians parents@ to alumniparents@ once no sibling is active, Discord Student role swapped for Alumni, GitHub write teams removed, Workspace account suspended after a grace period, Drive files transferred to the Shared Drive, restricted data deleted 90 days after leaving.

---

## 10. Purchases and fab queue (Phase 2)

### Purchase requests
One request is a list of lines with one "why". Each line needs a link or an item name and a qty; unit price, part number and need-by are optional. Vendor (REV, AndyMark, WCP, McMaster-Carr, DigiKey, Amazon, Other) is read from the link's domain and can be changed. Subteam defaults from the requester, budget line (Robot, Spares, Tools, Outreach, Travel, Shop) from the subteam, priority to this_week. A paste box takes links one per line or rows copied from a spreadsheet. Each line is its own Purchases row; lines submitted together share `group_id`. Warn inline on duplicate open part numbers. Managers approve, reject, order and receive many lines at once; one order's actual total is split across its lines by estimated cost.

Flow: submitted, lead_review (optional), approved (by a manager, per purchase, checked against the budget line), in_cart (grouped by vendor for a weekly ordering day), ordered (order number, actual total, tracking, card holder), received (marked from the shop tablet; optional add to Inventory), closed (receipt uploaded to Drive; required). Budget view per line with allocated, committed, spent, remaining and an 80 percent warning. Reimbursement queue. Season CSV and PDF export for the treasurer.

### Fab queue
Board: backlog, in_progress, review, done.
- New parts (one or many, pasted from a spreadsheet or BOM; two or more become a batch): 3D print or Cut. Required: name, quantity, and an Onshape link or a files link. Release checks (pure, tested): a file (blocks); material from the machine catalog, not a placeholder (blocks); not already on the board (blocks); workspace instead of saved version (warning); no part number (warning). Prints say what they are for (structural, low force, fit check, flexible); cut parts have a thickness checked against the material's max. Changed 2026-12-16 at Greg's request (was: saved version and part number blocked).
- Machine catalog: each machine has a kind, materials with optional max thickness and a mentor sign-off flag (router aluminum), biggest part size and notes. Jobs in a sign-off material cannot be claimed until a mentor signs off.
- Bulk: tick cards (or a whole batch) to claim on one machine, send to review, accept with one bin, or send back with one reason. Operators record how many of a quantity are made.
- Every job has a project (Miscellaneous built in), a process, and either a machine or the process queue ("any 3D printer").
- Machine queue order: mentor-positioned jobs first in their order, then unpositioned assigned jobs, then process-queue jobs, each oldest release first then due date. A machine in maintenance or lacking the process cannot take a job.
- Claim moves a job to in_progress with the claimer (or another member at a shared station) as assignee; one claimant per job; claiming someone else's job fails. Unclaim returns to backlog.
- Review: accept to done with bin location; send back requires a reason the designer sees and returns to in_progress (or backlog if no assignee).
- Only operators whose `trained_machines` include the machine can claim its jobs. Lasers never take PVC, vinyl or polycarbonate (refused in the catalog and at release).
- Every move writes StatusHistory. Status changes post to #fab mentioning the designer's Discord user.
- Station view for the shop tablet: one machine's next job with material, qty, notes, how-to link, Claim and Done.
- Metrics: release-to-done time, parts done per week, send-back rate by process. No per-student rankings.

---

## 11. Youth protection and compliance (Phase 3)

Policy (goes in the handbook and consent form): adults and students talk in server channels; no one-on-one adult-student DMs; group DMs with a student need two screened adults. Families are told what the system monitors (server membership, roles, channel access, audit log) and that DMs are not monitored.

Nightly sweep findings:
| Check | Finding kind |
| --- | --- |
| Discord member with no matching person | unknown_account |
| Student without current consent | consent_missing or consent_expired |
| Adult with lapsed screening | screening_expired (also downgrade the mentor role) |
| Channel visible to the Student role with fewer than 2 screened adults able to see it (compute from role and member permission overwrites) | channel_coverage |
| Fewer than 2 screened adults with Administrator, or any student with Administrator or Manage Roles | admin_safety |
| Member with both Student and Mentor roles, or a Discord role the roster does not support | role_conflict |

Findings post once to #compliance-alerts and email the managers; later sweeps update `last_seen` but do not repost; a finding auto-closes when the condition clears (edit the Discord message to say so). A person closes one by hand in the web app as resolved or acknowledged with a required written reason. The sweep never fixes anything except the screening downgrade.

---

## 12. Configuration

### Script Properties (secrets; pasted by a human, never committed or logged)
| Key | Value |
| --- | --- |
| DISCORD_BOT_TOKEN | Bot token from the Discord developer portal (Bot > Reset Token) |
| DISCORD_CLIENT_SECRET | For "Connect Discord" OAuth |
| GITHUB_TOKEN | Fine-grained token for the team org |
| ONSHAPE_ACCESS_KEY / ONSHAPE_SECRET_KEY | Phase 2, only if the Education API allows part metadata reads |
| GIS_CLIENT_ID | OAuth client ID used for sign-in (not secret; kept here with the other settings) |
| MASTER_SHEET_ID / RESTRICTED_SHEET_ID / SHARED_DRIVE_ID | Set by the setup scripts |

### `_config` tab (not secret)
| Key | Value |
| --- | --- |
| season | 2027 |
| timezone | America/Chicago |
| discord_guild_id | (real Discord ids are on the Settings page, kept out of this public repo) |
| discord_app_id | (app id) |
| discord_channel_announcements | (announcements channel id) |
| discord_channel_mentors | (mentors channel id) |
| discord_channel_attendance_report | (attendance-report channel id) |
| discord_channel_compliance_alerts | (compliance-alerts channel id) |
| zelle_tag / paypal_email | Where families send dues. Each is offered only when set (PayPal added 2026-12-16 at Greg's request) |
| summary_email_parents | on or off (default off). When on, the team weekly summary is also emailed to parents@ |
| discord_relay_url | https://team2714-discord-relay.manager-33d.workers.dev (blank = call Discord directly) |
| discord_posting | on or off. Scheduled Discord posts (check-ins, summaries, reports) run only when on, so ChronicleBot can be switched over on a chosen day |
| discord_channel_help | Channel for Help needed posts (blank = the team meetings channel) |
| help_post_days_before | 2 |
| meal_slots | Vegetarian meal: 20, Meat meal: 20 (one family per meal; name: people it feeds) |
| discord_channel_fab | (create #fab or pick an existing channel; ask) |
| discord_role_ids | (read from `GET /guilds/{guild}/roles` at setup: manager, Lead, Student, Mentor, Parent, Alumni) |
| github_org | (team org name) |
| github_teams | JSON from role (student, mentor, alumni) or subteam to GitHub team slug |
| group_leads | Retired 2026-12-16: events no longer add groups as guests (calendars are shared instead) |
| readiness_emails | on or off (default off). When on, families get the Monday email of missing items |
| readiness_check_time | MON 08:00 |
| account_welcome_emails | on or off (default on). When a team account is created from the Accounts queue, email the student's personal address (guardians copied) how to set the password |
| offboard_suspend_days | 30. Days after leaving before the Accounts queue suggests suspending the account |
| checkin_hourly_hours_before | 4 |
| checkin_all_day_time | 16:00 |
| checkin_multi_day_days_before | 2 |
| cutoff_late_event_time | 10:00 |
| no_response_threshold | 3 |
| shop_location / shop_radius_m / shop_place_names | Phone check-in: the shop's "lat, lng" (set from Shop check-in; blank = no location check), how many meters still count (150), and words in an event's location that mean the shop (shop; a blank location counts too) |
| weekly_summary_time | SUN 12:00 |
| mentor_summary_time | SUN 12:00 |
| no_response_alert_time | MON 09:00 |
| travel_attendance_threshold / lettering_rules | From the team handbook (ask Greg). Written like `70%` and `attendance 75, hours 100, outreach 10` |
| laser_approved_materials | Retired 2026-12-16: each machine lists its own materials on the Machines page |
| purchase_vendors / budget_lines | As in section 10 |

### Discord bot facts (set up Dec 7, 2026)
- Application "2714 Team Manager", private (only the owner can install), Server Members and Message Content intents on.
- Installed in BBQ Robotics with 9 permissions: View Channels, Send Messages, Send Messages in Threads, Manage Messages, Read Message History, Add Reactions, Embed Links, Mention Everyone, Manage Roles. No Administrator.
- Role order: manager, Lead, 2714 Team Manager, Student, Mentor, Parent, Alumni, ...
- #attendance-report and #compliance-alerts are private to the manager role and the bot. Adult-only posts go to the existing private #mentors.
- REST base `https://discord.com/api/v10`, header `Authorization: Bot <token>`. Handle 429 by sleeping `retry_after` seconds and retrying once; respect `X-RateLimit-Remaining`. URL-encode emoji in reaction paths. A thread started from a message has the same id as that message.

---

## 13. Scheduled jobs

| Job | Trigger | Does |
| --- | --- | --- |
| registrationIntake | Form submit or web app submit | Validate, write rows, checklist, queue provisioning, confirmation email |
| calendarSync | Every 15 min | Incremental sync of 3 calendars; detect edits and cancellations; update posts and summaries |
| checkinPosts | Every 15 min | Post check-ins whose post time has arrived; then helpPosts: the Help needed post 2 days before events with open spots, edited as they fill |
| lateNudge | Every 10 min | DM clock-without-👍 reactors once |
| attendanceCutoff | Hourly | Finalize events past cutoff, lock posts, write Attendance, post reports |
| weeklySummaries | Hourly, acts when due | Team summary and mentor summary; catch up if a run was missed |
| noResponseAlert | Hourly, acts when due | Monday list to #mentors |
| signupReminders | Daily 8:00 (trigger `morningReminders`, also runs readinessCheck and screeningExpiry) | Meal, ride, chaperone, volunteer reminders; unfilled slot alerts 3 days out |
| accountReconcile | Nightly | Desired vs actual for Workspace, Groups, Discord, GitHub; Onshape checklist |
| complianceSweep | Nightly | Section 11 checks; raise and auto-close findings |
| readinessCheck | Monday | Per-family gap emails; summary to managers |
| purchaseFollowUp | Daily | Nudge approvers after 2 days; flag shipped-not-received after 10 days |
| fabNotifications | Every 15 min | Post status changes to #fab; machine-down alerts |
| discordMedia | Every 30 min, once a manager starts it | Copy photos and videos from Discord to the Shared Drive; once caught up, only looks again each night |
| tripPacket | Hourly, acts 3 days before travel | Build and share the emergency PDF; schedule expiry |
| screeningExpiry | Weekly | Warn 30 days before expiry |
| offboarding | Nightly | Stamp leave dates; queue the Drive move and account suspension; Monday email when private records are past 90 days |
| backup | Saturday | Dated copies of both sheets into Backups; keep 12 weeks |
| seasonRollover | Manual steps on the Season page, from June 1 | Back up, archive, graduates to alumni, next season. Retention deletes are a separate button |

Every job: take the script lock if it writes shared tabs, log a Jobs row, email admins only on failure, stop before 5 minutes and save a cursor.

---

## 14. Build phases and acceptance criteria

### Phase 1: Foundation (before kickoff, early January 2027)
1. Repo, clasp, manifest, Shared Drive, Master and Restricted Sheets with all tabs.
2. `db.js`, `config.js`, Audit logging, ID generation; domain test harness with `npm test`.
3. Web app shell: Google sign-in, role lookup, navigation, "not on roster" page.
4. Registration flow with prefill; profile page; readiness board.
5. Emergency card view and printable PDF, with AccessLog.
6. Calendar sync of the three calendars; web calendar view; web RSVP for parents; meal signups.
7. Discord check-in posts, reaction RSVP, late nudge, cutoff and attendance report (this replaces ChronicleBot).
8. Weekly summaries (team and mentor).
9. Capture all account handles (Discord OAuth link, GitHub username, Onshape email).

Gate: every student registered with emergency card complete; one real week of meetings run through check-in posts with correct attendance; ChronicleBot can be retired.

### Phase 2: Build season (January to February)
Purchase requests and budget; fab queue with projects, machines, claim, review, send back, station view, #fab notifications; Onshape release checks (or manual fallback); kiosk check-in; account provisioning queue for Workspace, Groups, Discord roles and GitHub; Onshape checklist; no-response alert.

Gate: all orders and fab jobs go through the app for two weeks.

### Phase 3: Competition season (March to April)
Travel rosters and trip packets; youth protection sweep and findings; inventory, pit and battery log; signups for rides and chaperones polished.

Gate: one event (Fort Worth, Week 3, March 18 to 20, 2027) run fully from the app.

### Phase 4: Off-season (May to August)
Sponsors and outreach hours; lettering and season reports; QuickBooks deposit matching for dues; season rollover; retention cleanup.

Definition of done for any feature: domain rules tested, runbook updated in `docs/`, works for each role it touches (student, parent, mentor, manager), and nothing restricted leaks into the Master Sheet, emails or Discord.

---

## 15. Privacy and security rules (never break these)

- Restricted data stays in the Restricted Sheet and is read server-side only for managers and active chaperones. Never log it, never put it in Discord, never put it in emails beyond the trip packet share.
- Allergies appear on meal signups only as a count and "see lead mentor".
- 2-Step Verification on all adult accounts and manager@. External sharing blocked on the Restricted Sheet.
- Retention: restricted data deleted 90 days after a student leaves or graduates; trip packets expire 48 hours after the trip.
- Families can view and correct their own data from the profile page.
- Compliance findings and attendance reports go only to private channels limited to the manager role.
- Secrets live only in Script Properties and are rotated when an admin leaves.
