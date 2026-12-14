# 2714 Team Manager

Team management for FRC Team 2714 (BBQ Robotics) on Google Workspace plus a Discord bot: members, calendar and attendance, account setup, purchases, the fab queue and youth protection checks.

- Full build spec: `CLAUDE.md`
- Setup steps and who does each: `docs/setup.md`
- If the app stops working: `docs/web-app-down.md`

## How it is built

- Google Sheets are the database. If the app breaks, a mentor can still work in the sheet.
- One Apps Script project (`src/`), pushed with clasp. Nothing to host.
- `src/domain/` holds every rule with a branch, as pure functions with tests.
- `src/server/` connects Google services and Discord to those rules.
- `src/client/` is the web app (HtmlService pages).

## Working on it

```
npm test          # run the tests (Node 20+)
npm run preview   # open the pages at http://localhost:2714 with made-up data
clasp push        # upload src/ to Apps Script (manager@ login)
```

The preview never touches the real sheets. Add `?as=` `manager`, `mentor`, `student`, `parent`, `new`, `expired` or `out` to see the app as that person. Its data lives in `scripts/preview-data.js`; when a page calls a new server function, add sample data for it there.

Shared page parts (icons, dialogs, toasts, tabs, empty states) are in `src/client/ui.html` and all styling is in `src/client/css.html`. Use those before adding new ones.

Apps Script puts every file in one global scope, so function names must be unique across files. Server files prefix their functions with the module name (`db_`, `cfg_`, `auth_`, `job_`). Names ending in `_` are private helpers and cannot be called from the web page.

Secrets live only in Script Properties. Never put them in the sheet, the code, commits, logs or chat.
