# 2714 Team Manager

The team management system for FRC Team 2714, BBQ Robotics. It runs the season in one place: members and registration, the calendar and attendance, purchase requests, the fab queue, travel and youth protection checks.

It is built entirely on the team's Google Workspace plus a Discord bot. There is no server to run and nothing to pay for. Google Sheets are the database, so if the app ever breaks, a mentor can still open the sheet and keep working.

**Live at https://app.team2714.com** (team members, parents and mentors sign in with Google).

![Home page for a manager](docs/screenshots/home.png)

*All screenshots use made-up sample data from the local preview.*

## What it does

| Area | What people get |
| --- | --- |
| **Home** | A personal to-do list (approvals waiting, gaps to fill) and the next events, sized to each person's role |
| **Calendar and attendance** | Syncs three Google Calendars. The Discord bot posts a check-in for each meeting; reactions become RSVPs, and attendance closes on its own at the cutoff with a report to managers. Parents RSVP on the web. |
| **Registration and readiness** | One registration per family per season, prefilled for returning families. The readiness board shows every student against every required form at a glance. |
| **Purchases** | Request, manager approval against the budget line, ordering day grouped by vendor, received, receipt. Live budget bars per line. |
| **Fab queue** | Parts released from Onshape, queued per machine or process, claimed by trained operators, reviewed before they are done. Machine status and send-back reasons included. |
| **Signups** | Meals, rides, chaperones, volunteers and shop supervision, built for parents who are not on Discord. |
| **Travel** | Trip rosters and emergency packets that are shared with chaperones only and expire after the trip. |
| **Accounts** | A nightly reconcile of Workspace, Google Groups, Discord roles and GitHub against the roster. A manager approves every change. |
| **Youth protection** | A nightly sweep for Discord channels without two screened adults, lapsed screening, missing consent and role conflicts. |
| **Records and reports** | Dues, FIRST consent, screening, inventory, pit and battery logs, sponsors, outreach hours and season reports. |

## Screenshots

| Calendar | Fab queue |
| --- | --- |
| ![Calendar list with RSVP buttons, meal and ride signups](docs/screenshots/calendar.png) | ![Fab queue board with backlog, in progress, review and done](docs/screenshots/fab.png) |
| **Purchases** | **Readiness** |
| ![Purchase requests with ordering day and budget](docs/screenshots/purchases.png) | ![Readiness board of students against required forms](docs/screenshots/readiness.png) |
| **Attendance** | **A parent on a phone** |
| ![Discord check-in posts and their cutoffs](docs/screenshots/attendance.png) | <img src="docs/screenshots/parent-phone.png" alt="Parent home page on a phone, RSVP for each child" width="300"> |

## How it is built

```
app.team2714.com (Cloudflare Pages)          Discord (via a small Cloudflare Worker relay)
             |                                         ^
             v                                         |
   Apps Script web app + scheduled jobs  ------>  Google Calendar, Groups, Admin, GitHub
             |
             v
   Master Sheet (team data)   Restricted Sheet (medical, insurance, consent: managers only)
```

- **Apps Script** (`src/`), pushed with clasp, runs the web app and about 20 scheduled jobs.
- **`src/domain/`** holds every rule with a branch (attendance status, cutoff times, queue order, compliance checks) as pure functions with tests.
- **`src/server/`** connects Google services and Discord to those rules. **`src/client/`** is the web app.
- **Cloudflare Pages** (`web/`) serves the pages at app.team2714.com and forwards each server call to Apps Script.
- **Privacy first.** Students see their own record and team-wide info only. Medical and insurance data lives in a separate sheet, is read only for managers and active chaperones, and every view is logged. Restricted data is deleted 90 days after a student leaves.

## Working on it

Needs Node 20 or later.

```
npm test          # run the tests
npm run preview   # open the app at http://localhost:2714 with made-up data
clasp push        # upload src/ to Apps Script (manager@ login)
```

The preview never touches the real sheets. Add `?as=` `manager`, `mentor`, `student`, `parent`, `new`, `expired` or `out` to see the app as that person. Its data lives in `scripts/preview-data.js`; when a page calls a new server function, add sample data for it there.

Shared page parts (icons, dialogs, toasts, tabs, empty states) are in `src/client/ui.html` and all styling is in `src/client/css.html`. Use those before adding new ones.

Apps Script puts every file in one global scope, so function names must be unique across files. Server files prefix their functions with the module name (`db_`, `cfg_`, `auth_`, `job_`). Names ending in `_` are private helpers and cannot be called from the web page.

Secrets live only in Script Properties. Never put them in the sheet, the code, commits, logs or chat.

## Documentation

- [`CLAUDE.md`](CLAUDE.md): the full build spec and every design decision
- [`docs/developing.md`](docs/developing.md): for developers: access needed, setup, making a change, deploying, working with others
- [`docs/setup.md`](docs/setup.md): setup steps and who does each
- [`docs/web-app-down.md`](docs/web-app-down.md): what to do if the app stops working
- [`docs/web-domain.md`](docs/web-domain.md): how app.team2714.com is served
- One runbook per module in [`docs/`](docs/): attendance, calendar, purchases, fab, compliance, trips, backups and more
