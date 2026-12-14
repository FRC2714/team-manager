# Members runbook

## Import the roster (managers)

Use this once a season for students who applied through the team application form, or any time new rows come in.

1. Open the application responses sheet. Select everything, including the header row, and copy it. A CSV export also works.
2. In the web app, open **Import roster**, paste, and click **Preview**. Preview writes nothing. It shows how many students, guardians and families will be added, plus row-numbered warnings.
3. Click **Import**.

What it does:
- Creates a family (Households) per student. Siblings are grouped when they share a guardian email. Guardian emails become the family's sign-in emails, so guardians can sign in with those Google accounts.
- Creates student and guardian rows in People. The grad year comes from the current grade and the season. A senior in season 2027 graduates in 2027.
- Records each team2714.com email as an active Workspace account, and each Discord name as a Discord handle to link.
- Queues Provisioning requests: `create_user` for students with no team email, plus group adds for `group_students` and `group_parents` when those `_config` keys are set. A manager approves these.
- Writes emergency contacts (guardian names and phones) and dietary notes to the Restricted Sheet Emergency tab. Dietary notes go in `allergies`, which only managers and active chaperones can see.
- Sends no email.

It is safe to re-run: students whose team or personal email is already in People are skipped. Families still need to complete registration (consent, medical, insurance, handbook) themselves. The readiness board shows what is missing.

Imported 2026-12-13: 32 students, 58 guardians, 32 families.

Known data quirk: if a guardian email is the student's own email, that guardian gets no login. They stay an emergency contact, and the preview shows a warning.
