# Backups runbook

Every Saturday around 3 am the `backup` job copies the Master Sheet and the Restricted Sheet into the **Backups** folder of the Team Manager Shared Drive, named like `Team Manager Master 2026-12-19`.

- The job wakes up daily. If Saturday was missed or a copy failed, it tries again each day until both sheets have a copy. Admins get an email for each failed run.
- Copies older than 12 weeks go to the Shared Drive trash, where Google deletes them after 30 days. This happens only when no copy failed. The newest copy of each sheet always stays.
- Only files with the exact backup name are ever removed. **To keep a copy longer, rename it**, for example add `before rollover` to the end.
- Uploaded files (receipts, insurance cards, photos) and the script are not copied. The sheets hold links to the uploads; the script is in GitHub.
- The restricted copies hold medical and insurance details. Never share them or move them out of the Shared Drive.

**Start it:** as manager@, run `setupTriggers` in the script editor once. Then run `backupNow` and check that two dated files appear in Backups.

**Extra copy before a big change:** run `backupNow` in the editor.

**Is it working?** The Jobs tab has a `backup` row for each day. `rows_processed` is the number of files copied or removed, so it is 0 on most days and 2 or more after a good Saturday.

## Restoring

**A few rows or one tab:** try File > Version history in the live sheet first. Otherwise open the backup and copy the cells back. Keep the same IDs, and do not change the header row.

**The whole sheet is lost or ruined:**
1. If it was only deleted, restore it from the Shared Drive trash and stop here.
2. In Backups, make a copy of the newest good backup. Move the copy to the top of the Shared Drive and name it `Team Manager Master` or `Team Manager Restricted`.
3. As manager@, in Project Settings > Script Properties, set `MASTER_SHEET_ID` or `RESTRICTED_SHEET_ID` to the copy's ID (the long part of its web address).
4. Leave the `seq_*` properties alone. They make sure IDs used after the backup are not handed out again.
5. Run `setupSheets`, then `setupTriggers`.
6. Anything entered since the backup is gone. Have managers check recent purchases, RSVPs and registrations.

Restoring a Restricted Sheet can bring back people whose data was deleted since that backup. Delete those rows again.
