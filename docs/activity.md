# Activity log

Managers and admins see it at **Manage > Activity log** (`#activity`). It answers "who signed in, and when" and "who changed this, and when".

## What it shows

| Tab | Comes from | Shows |
| --- | --- | --- |
| Sign-ins | `SignIns` tab (Master Sheet) | Every sign-in, sign-out and refused sign-in, with the email used |
| Changes | `Audit` tab (Master Sheet) | Every field changed, row added or row deleted through the app, with who did it. Scheduled jobs show as "Automatic (job name)" |
| Emergency cards | `AccessLog` tab (Restricted Sheet) | Who opened or printed whose emergency card. Only names, never the card's contents |
| Last sign-in | `SignIns` tab | Each active student, mentor and parent with their last sign-in, never-signed-in first |

Search matches names, emails and the text of each line. The time picker and the tab picker (on Changes) narrow it down. The page reads the newest 5,000 entries of each log; older ones stay in the sheet and can be searched there.

## What is recorded

- **Sign-ins** (`SignIns`: timestamp, email, person_id, roles, event, method, detail)
  - `event`: `sign_in`, `sign_out` or `refused`.
  - `method`: `google` (the Sign in with Google link) or `team_account` (a team2714.com visitor opening the `/exec` page).
  - `detail`: why a sign-in was refused, for example `not_on_roster` or `stale_nonce` (an old or reused sign-in link).
  - Parents who sign in with a Google account listed only on their household have no `person_id`; the page names them through the household as "(family account)".
  - Sessions last an hour, so someone who keeps the app open signs in again each hour and appears again.
  - Writing the log never blocks a sign-in. If the write fails, the sign-in still works and a warning goes to the Apps Script log.
- **Changes**: written by `db.js` on every insert, update and delete. Restricted tabs record that a field changed but not its values (`[restricted]`).
- **Not recorded**: edits typed straight into the sheets (use the sheet's own version history for those), and page views.

## Privacy

- The page is managers and admins only; every call checks the role on the server.
- The log holds emails of people who tried to sign in, including people not on the roster. Treat it like the roster.
- Nothing from the Restricted Sheet's contents appears here.

## Size

All three logs only grow. A busy season is tens of thousands of rows, well within a sheet's limits. If one gets slow, copy old rows to an archive file and delete them from the tab; the page only needs recent rows.

## Code

- `src/server/activity.js`: `act_logSignIn_` (called from `auth.js`), `api_activity`.
- `src/domain/activityRules.js`: naming people, the change sentences, filtering and the last sign-in list. Tests in `test/activity.test.js`.
- `src/client/view-activity.html`: the page.
