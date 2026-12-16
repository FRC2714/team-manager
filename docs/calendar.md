# Calendar, RSVP and meals runbook

**Calendars:** three Google Calendars (Team Meetings, Informational, Mentor-only), shared with manager@team2714.com and picked on the Settings page. Changing a calendar there makes the next sync reload it from scratch.

**Sync (`calendarSync`, every 15 minutes):** reads only what changed since last time (Calendar API sync token). If Google expires the token it reloads everything from 14 days ago. Once a week it also does a full reload so far-off repeating events show up as they get closer (events more than about 13 months out are skipped).
- Each event becomes a row on the Events tab. `last_synced_snapshot` is what the code trusts; `start` and `end` are for people reading the sheet (all-day `end` shows the last day).
- Title tags: `[MEALS]` adds a meal slot, `[OPTIONAL]` makes a Team Meetings event not required. Tags are removed from the shown title.
- Team Meetings events that span several days get one row per day (`multi_day_child`). Days carry attendance; the parent row does not. A day whose attendance was already closed is never changed.
- Edits mark the row `edited`; deletions mark it `cancelled`. Rows are never deleted.
- To force a full reload of every calendar, run `calendarResync` in the editor.

**New event (managers and admins, Calendar page):** pick who it is for, fill in the title, date and time (or All day, with an optional Last day for events spanning several days), and save.
- Audience picks the calendar: Whole team (attendance is taken) goes on Team Meetings, Whole team for information goes on Informational, Mentors only goes on Mentor-only. Only audiences with a calendar picked on the Settings page are offered.
- **How events reach people's calendars:** each team calendar is shared with the groups (Team Meetings and Informational with students@, parents@ and mentors@; Mentor-only with mentors@), "see all event details". Settings > Calendars > **Share calendars with the groups** does it, and is safe to run again: only groups without access are added. Google emails each group member an "add this calendar" link the first time. New events no longer add the groups as guests: Google caps how many outside guests (most parents use Gmail) one account can add, and events hit that cap on 2026-12-16.
- "Attendance is optional" and "Families bring a meal" add the `[OPTIONAL]` and `[MEALS]` tags; they only apply to whole-team events.
- The event is written to Google Calendar as manager@, then that calendar is synced right away so it shows on the page. Who made it is kept in the Audit tab and in the event's hidden properties, not in the description.
- "Announce it in Discord now" posts an embed to that calendar's channel (#announcements, or #mentors for mentor events). "Ping @everyone" is off by default. This is a manual post, so it goes out even when `discord_posting` is off. Team events still get the usual check-in post before they start.

**Who is it for:** tick Students, Student leaders, Mentors, Parents and any subteams. Mentor-only events are always just for mentors.
- If Google answers "Calendar usage limits exceeded", it has paused new events from manager@; it usually clears within a few hours. (Group guests are no longer added, so the outside-guest cap that caused this on 2026-12-16 no longer applies.)
- Student leaders means captains and subteam leads: everyone with the `student_lead` role on the Team access page. They see the event in the app and count for attendance; on Google Calendar they see it through the shared team calendar like everyone else.
- No groups are added as guests. The team calendar is shared with the groups instead (see above), so everyone who added it sees every event on it in Google Calendar, whoever it is for. The app is where Who is it for matters: attendance, check-in posts and what each person sees.
- The choice is stored on the Google event (`team_manager_for`) and copied to the Events tab's `audience` column on sync. Events added straight in Google Calendar have no audience and work as before: everyone who can see that calendar, and all active students and mentors on the attendance roster.
- Attendance counts only the students and mentors the event is for. An event for parents only takes no attendance and gets no check-in post.
- In the app, students see events for students or their subteam; guardians see parent events and events their students are on the roster for; mentors and managers see everything.
- Events made before 2026-12-16 may still have group guests, so some people see those twice in Google Calendar.

**Repeats:** Every week or Every other week, on chosen weekdays (blank = the date's weekday), until a last date up to a year out. Multi-day events cannot repeat. It is one repeating event in Google Calendar; the app stores each meeting as its own event, so each has its own RSVPs, check-in post and attendance. The announcement says how it repeats.

**Cancel event (managers and admins, Calendar page):** "Cancel event" under an upcoming event. Give an optional reason and choose whether to post it in Discord.
- The event is deleted from its Google Calendar as manager@ (a single occurrence for a repeating event; the whole span for a multi-day event), and the calendar is synced right away so the page shows it cancelled. No attendance is taken.
- An open check-in post for it (or for any of its days) is struck through right away instead of on the next 15-minute run.
- "Post the cancellation in Discord" posts a notice with the struck-through time and place and the reason to that calendar's channel. "Ping @everyone" is off by default. Like new-event posts, it goes out even when `discord_posting` is off.
- Not allowed once attendance is closed for the event or after it ends. The Audit tab records who cancelled it and the reason.
- For a repeating event, "Which ones?" offers Only this one, or This one and every later one. The second ends the series in Google Calendar the day before (or deletes it if this is the first meeting) and marks every later meeting cancelled; their open check-in posts are struck through, and the Discord notice says how many were cancelled.
- No guest emails are sent when an event is cancelled.
- "Post the cancellation in Discord" starts ticked only for events in the next 14 days, so clearing far-off meetings (say, repeats that land on competition days) does not fill #announcements.
- To undo, add the event again (New event, or in Google Calendar).
- manager@ needs "Make changes to events" on each calendar. If it only has view access, saving says so.
- To edit or cancel an event, change it in Google Calendar; the sync picks it up and updates any Discord posts as usual.

**Hours:** timed events credit their length (to the quarter hour). All-day and multi-day days credit `all_day_hours` from `_config`.

**Calendar page (everyone):** the next 60 days plus a collapsed past week. "Show later events" adds 60 days at a time, and stepping the month view ahead loads that month, up to 400 days out (as far as the sync keeps events). Mentor-only events show only to mentors and managers. The filter buttons show All events, Hide cancelled, or Needs help (events with an open meal, chaperone, volunteer or supervision spot); the choice is remembered on that device. Events with open spots carry a "Help needed" link to the Help needed page, and in the month view they have an amber edge.
- **RSVP:** students and mentors answer for themselves; parents answer for their active students. RSVP closes at the check-in cutoff (midnight after the event, or `cutoff_late_event_time` the next morning for events that end after midnight). Web and Discord answers merge: the most recent wins.
- **Meals:** each meal day asks for one family per meal in the `meal_slots` setting, by default `Vegetarian meal: 20, Meat meal: 20` (name: how many people it feeds). Each shows as its own row, and a family clicks "We will bring it" on one. The page shows the headcount from RSVPs and, if anyone coming has allergies on file, only "N with dietary needs, see lead mentor". Allergy details are never shown. Managers can withdraw any family's signup. Calendar sync adds missing meals to upcoming `[MEALS]` days; an older single "Team meal" nobody took becomes the first meal, and one a family took stays as it is, with the other meal added next to it.

- **Other signups** (rides, chaperones, volunteers, shop supervision): see `docs/signups.md`.

**If the calendar looks stale:** check the Jobs tab for `calendarSync` rows and errors. Make sure the calendar is still shared with manager@.
