# Records and reminders runbook

Page: **Records** (mentors and managers). Data: Dues, Forms, People and ScreeningHistory tabs.

## Dues and FIRST consent
- **Dues** opens one student's dues for the current season. Mentors record what was paid, how and when. Only managers change the amount owed or approve a scholarship.
- An approved scholarship settles the balance. Balance is always worked out by the app, so do not type it in the sheet.
- **FIRST consent:** check the FIRST dashboard, tick the students who are done, and click "Ticked: FIRST consent done". Managers only. For one student, open their profile and click **Mark done** next to FIRST consent in the season checklist (Clear undoes it). The dashboard stays the source; this only records what you saw there.
- **Ways to pay:** families are offered Zelle (`zelle_tag`) and PayPal (`paypal_email`) on Settings; a blank setting is not offered. PayPal payments are recorded here by hand with "Paid by: PayPal"; that choice is hidden while `paypal_email` is blank (unless a payment was already recorded as PayPal). The Pay with PayPal button opens PayPal's standard payment page, so PayPal's fee comes out of what the team receives; record what the family paid.
- To match bank deposits instead of typing payments, see `docs/reports.md`. Deposit matching only suggests Zelle; PayPal transfers to the bank arrive in lumps and are not matched.

## Screening and drivers (managers)
- **Screening:** enter the completed and end dates from the FIRST dashboard. Mentor access turns view-only by itself the day after it ends, and comes back when you enter the new date. Every change is kept in ScreeningHistory.
- **Driver:** after looking at a person's license and insurance, enter the earlier of the two end dates. They can offer rides for events up to that date. Leave it blank to take it away.

## Morning emails
Job `morningReminders`, daily around 8:00. Each part has its own row in the Jobs tab.

| Part | When | Who gets it |
| --- | --- | --- |
| signupReminders | Daily | Anyone signed up for something tomorrow. Managers hear about slots still empty 3 days out. See `docs/signups.md`. |
| readinessCheck | `readiness_check_time`, Monday 8:00 | Managers get the count of ready students and the most common gaps. Families get their own list of missing items **only when `readiness_emails` is `on`** (Settings; off to start). |
| screeningExpiry | Monday | Adults whose screening ends in the next 30 days, and managers get the full list. |

Emails say which item is missing, never what is in a record.

If a Monday run was missed, it catches up for 3 days.

## If the app is down
Work in the sheet. Dues: edit `amount_paid`, `method`, `paid_date` and `balance`. FIRST consent: add a Forms row with `form_type` `first_consent`, the season and `status` `received`. Screening: edit `screening_completed` and `screening_expires` in People.
