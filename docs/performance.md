# Page speed runbook

Opening a page used to read every sheet tab it needed, one after another (22 for a manager's Home page). Three things keep it quick now.

## 1. Cached copies of sheet tabs (`src/server/cache.js`)
- The first page to need a tab reads the sheet and keeps a copy in Apps Script's cache for up to 6 hours. Later pages fetch all the copies they need in one call.
- The sheet is still the database. Saves and scheduled jobs always read the sheet itself.
- Any save through the app retires that tab's copy at once.
- Hand edits in either sheet fire the `sheetChanged` trigger, which retires every copy. Expect a few seconds before the app shows the edit.
- Emergency, Insurance, Consent and AccessLog are never cached. Only a yes/no per person for the readiness board is. Audit and Jobs are skipped because of their size.

**The trigger has to be installed once:** as manager@, open the script editor and run `setupTriggers`. Until then copies last 60 seconds only, so the app is correct but often slow. If the trigger is ever deleted, run `setupTriggers` again, or delete the Script Property `sheet_watch` to go back to 60 seconds.

**The app shows old data after a sheet edit?** Run `sheetChanged` in the editor, then check that the `sheetChanged` triggers (one per sheet) are on the Triggers page.

## 2. No extra trip at sign-in
The page arrives already knowing who a team2714.com visitor is, and a reload remembers it. This only draws the menu. Every server call still checks the session and roles.

## 3. Pages you have already opened come back at once
Views marked `keep: true` show what you last saw, then update when the server answers. Emergency cards and forms are not kept. Signing out clears everything.

## Measuring
Open the browser console (F12). Each call logs a line like `api_home: 1400 ms, of which 500 ms on the server, 0 sheet tabs read`.
- Many tabs read every time: the cache is not being used. Check the trigger above.
- Little time on the server but a long total: that is Google starting the script, which we cannot change. Make fewer calls instead.

A new endpoint needs nothing special. Read with `db_all`, `db_where` and `db_get`, and write inside `db_withLock`. Never write to a tab except through `db.js`, or call `tcache_bump_(['Tab'])` afterwards.
