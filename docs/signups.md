# Signups runbook

Signups live on the **Help needed** page (`#help`), and also under each event on the Calendar and home pages. Data: Signups tab, one row per spot (a ride is one row per car). Meals are in `docs/calendar.md`.

## Help needed page
- **You signed up for:** everything you, or your students' seats, are down for, each with Withdraw (or Cancel my ride, or Give up the seat). Withdrawing asks first.
- **Still needs help:** upcoming events (next 120 days) with an open meal, chaperone, volunteer or shop supervision spot, with Sign up buttons. Filter by Meals, Chaperones, or Volunteers and supervision. Filled events are under **Covered**.
- `#help/E-0105` opens the page at one event. The calendar's "Help needed" links, Discord posts and emails use it.
- Home shows everyone a to-do with the number of open spots they could take in the next 2 weeks (meals only for families; chaperone and supervision only for screened adults).
- **Asking for help:** a mentor or manager opens the event on the Calendar and clicks **Ask for help**: volunteers, chaperones, shop supervision, or the team meals (one family per meal in `meal_slots`, by default a vegetarian and a meat meal for 20 each; `[MEALS]` events get them by themselves). The x next to a spot removes it.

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

**Reminders:** the day before, at about 8:00, drivers, riders' families, chaperones, volunteers, supervisors and meal families get one email each, linking to Help needed. Three days before, managers get a list of empty spots.

**Pulling out late:** when someone withdraws from a spot or a meal less than 3 days before the event, the managers get an email naming the event and what opened up.

**Discord ask:** about 2 days before an event (`_config` `help_post_days_before`) that still has open spots, the bot posts once to `discord_channel_help` (blank = the team meetings channel, #announcements; mentor-calendar events go to #mentors). It lists the open spots and links to the event on Help needed. No ping. It posts only between 8 am and 9 pm. As spots fill or reopen the same post is edited; once all are taken it says "Covered" and thanks people; a cancelled event's post is struck through. Runs every 15 minutes right after the check-in posts, only when `discord_posting` is on. The post is recorded in the Events tab's `help_post` column (JSON); clear that cell to let it post again. A failed post is tried 3 times, an hour apart.

## If the app is down
Edit the Signups tab: put a `person_id` on the row. For a chaperone, also set the window on their Roles row.
