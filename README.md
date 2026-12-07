# 2714 Team Manager

Team management for FRC Team 2714 (BBQ Robotics) on Google Workspace plus a Discord bot: members, calendar and attendance, account setup, purchases, the fab queue and youth protection checks.

- Full build spec: `CLAUDE.md`
- Setup steps and who does each: `docs/setup.md`

## How it is built

- Google Sheets are the database. If the app breaks, a mentor can still work in the sheet.
- One Apps Script project (`src/`), pushed with clasp. Nothing to host.
- `src/domain/` holds every rule with a branch, as pure functions with tests.
- `src/server/` connects Google services and Discord to those rules.
- `src/client/` is the web app (HtmlService pages).

## Working on it

```
npm test          # run the domain tests (Node 20+)
clasp push        # upload src/ to Apps Script (manager@ login)
```

Apps Script puts every file in one global scope, so function names must be unique across files. Server files prefix their functions with the module name (`db_`, `cfg_`, `auth_`, `job_`). Names ending in `_` are private helpers and cannot be called from the web page.

Secrets live only in Script Properties. Never put them in the sheet, the code, commits, logs or chat.
