# If the web app is down

The data is in Google Sheets, so the team can keep working. Managers: open the Shared Drive **Team Manager**.

## First checks
1. If https://app.team2714.com fails but the `/exec` address in `docs/setup.md` works, the problem is the Cloudflare side: see `docs/web-domain.md`. Otherwise try again in a private window.
2. Look at https://www.google.com/appsstatus for an Apps Script or Sheets outage.
3. Open the Master Sheet, **Jobs** tab (last rows). Are scheduled jobs still running? `error` says what failed.
4. As manager@, open the script editor > **Executions** to see the failing call.
5. "Tab missing" means a new version needs `setupSheets` run once in the editor.
6. If it broke right after an update, put the last good version back: `clasp list-versions`, then `clasp update-deployment <deployment id> -V <version>`. The ID is in `docs/setup.md`. Never make a new deployment.

## Doing the work by hand
Rules for editing the sheets: never change the header row, use the next free ID, and do not reuse or delete IDs.

| Need | Where |
| --- | --- |
| Emergency contact or medical details | Restricted Sheet > Emergency and Insurance (managers). Print cards before a trip. |
| Phone or email | People tab. Guardians share the student's `household_id`. |
| RSVP and attendance | Discord reactions keep working. If posts stop, make one by hand and write Attendance rows after. |
| Calendar | Google Calendar is the source. Keep editing it there. |
| Purchase request | Purchases tab: new row, `status` `submitted`. A manager sets `approved`. |
| Fab job | FabJobs tab: change `status` and `assignee_id`. |
| Dues | Dues tab: `amount_paid`, `balance`, `method`, `paid_date`. |
| Group, Discord or GitHub access | Google Admin, Discord or GitHub, then set the Provisioning row to `done`. |
| Who is allowed in | Roles tab, `roles` column. |

Each module's runbook in `docs/` ends with more detail.

When it is back, hand edits in the sheets show up in the app by themselves.

## Who can fix it
Any of the 4 managers can open the Shared Drive. Code changes need manager@ (backup codes: see `docs/setup.md` step 2). The code and its history are at https://github.com/FRC2714/team-manager.
