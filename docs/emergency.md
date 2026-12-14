# Emergency cards runbook

**Who can see them:** managers always. A chaperone can see them only between `chaperone_from` and `chaperone_to` on their Roles row (set that in Team access or the Roles tab). Nobody else, including the student's own family in the app (families correct their data through registration).

**Where:** **Emergency cards** in the menu, or the Emergency card button on a student's profile.
- One card: name, tap-to-call numbers (emergency contacts plus any guardian not already listed), allergies, medications, conditions, physician, preferred hospital, insurance and this season's medical consent. Gaps show as warnings at the top.
- **Print all cards** prints one card per page for every active student.

**Logging:** every card view writes an AccessLog row in the Restricted Sheet (timestamp, viewer, student, `view` or `print`). Printing all cards writes one `print` row per student. Card data is never written to logs, email or Discord.

**Printed copies:** treat as confidential. Collect and shred after the event. The automatic trip packet (built 3 days before travel, expires 48 hours after) is Phase 3.

**If something is wrong on a card:** the family fixes it in registration ("Update family registration" on their profile), or a manager edits the Emergency, Insurance or Consent tab in the Restricted Sheet.
