# Leaving the team and season rollover runbook

Page: **Season** (managers). Nothing here runs by itself except stamping dates and adding rows to the Accounts queue.

## Someone leaves
1. Click **Someone is leaving**, pick the person, and choose inactive or alumni. Their sign-in stops working right away.
2. That night the Accounts queue gets the group, Discord and GitHub changes to approve (`docs/provisioning.md`).
3. After `offboard_suspend_days` (30), the queue gets "move their Drive files". A super admin does that in Google Admin (Apps > Google Workspace > Drive > Transfer ownership, to manager@), then approves and runs the row to record it.
4. After that, the queue gets "suspend the account". Approving and running it suspends the team2714.com account. Nothing is deleted from it.

People with a mentor, manager or admin role are never queued for step 3 or 4. Remove the role on Team access first. If someone comes back, set them active and waiting rows are dropped. A suspended account must be turned back on in Google Admin.

**Needs:** the "Team Manager Automation" admin role must also allow **suspending users** (Google Admin > Admin roles > Privileges > Users > Update > Suspend users).

## Private records after 90 days
Medical, insurance and consent records of people who left more than 90 days ago are listed under **Private records to delete**. Managers get a Monday email while any are waiting. Clicking **Delete** removes the rows and the insurance card photos for good. A photo shared with a sibling still on the team is kept.

Saturday backups made before the deletion still hold the records for up to 12 more weeks, plus 30 days in the trash. To remove them sooner, delete those Restricted Sheet backups by hand.

## Rollover (once a year, from June 1)
Do it after the last event, with no one else working in the sheets. The steps run in order.
1. **Back up both sheets.**
2. **Move finished rows to a season file.** Attendance for past events, closed purchases, done fab jobs and their history, and old check-in posts move to "Team Manager archive, season N" in the Shared Drive. Open orders and unfinished parts stay. Each batch is checked in the new file before it is removed here. If it stops, click Run again.
3. **Graduates become alumni.** Everyone whose class year is this season. Check the names first: they lose student access.
4. **Start the new season.** `season` goes up by one. Registration, dues and the readiness board start empty, and families register again.

After the rollover:
- Youth protection will list every student as missing consent until their family registers.
- Update `dues_amount`, `registration_due`, the handbook version and budget allocations in Settings and Purchases.
- Attendance and hours from the old season are in the season file, not on Reports. Email yourself the season report **before** step 2.

Events and people are not moved. To undo a step, restore from the backup in step 1 (`docs/backups.md`).
