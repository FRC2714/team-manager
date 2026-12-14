# Signups runbook

Signups are on the **Calendar** and home pages, under each event. Data: Signups tab, one row per spot (a ride is one row per car). Meals are in `docs/calendar.md`.

| Kind | Who adds it | Who can take it |
| --- | --- | --- |
| Volunteer | Mentors and managers ("Ask for help") | Anyone on the roster |
| Shop supervision | Same | Adults with current screening |
| Chaperone | Same | Adults with current screening. **A manager must confirm it.** |
| Ride | The driver ("Offer a ride") | Students, a family for its own students, or a manager |

- **Drivers** need a manager to confirm their license and insurance first (Records > Screening and drivers).
- **Riders:** one seat per student per event. Only staff and the driver see who is riding.
- **Chaperones:** signing up alone gives no access. Once a manager clicks Confirm, the person can open emergency cards from the start to the end of the event. Withdrawing takes that away at once. The home page shows managers how many are waiting.
- The card window is written to `chaperone_from` and `chaperone_to` on the Roles tab. It is refreshed every morning if the event moves. A window you type by hand for someone with no signups or trips is left alone.

**Reminders:** the day before, at about 8:00, drivers, riders' families, chaperones, volunteers, supervisors and meal families get one email each. Three days before, managers get a list of empty spots.

## If the app is down
Edit the Signups tab: put a `person_id` on the row. For a chaperone, also set the window on their Roles row.
