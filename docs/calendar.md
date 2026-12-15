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
- "Attendance is optional" and "Families bring a meal" add the `[OPTIONAL]` and `[MEALS]` tags; they only apply to whole-team events.
- The event is written to Google Calendar as manager@, then that calendar is synced right away so it shows on the page. Who made it is kept in the Audit tab and in the event's hidden properties, not in the description.
- "Announce it in Discord now" posts an embed to that calendar's channel (#announcements, or #mentors for mentor events). "Ping @everyone" is off by default. This is a manual post, so it goes out even when `discord_posting` is off. Team events still get the usual check-in post before they start.

**Cancel event (managers and admins, Calendar page):** "Cancel event" under an upcoming event. Give an optional reason and choose whether to post it in Discord.
- The event is deleted from its Google Calendar as manager@ (a single occurrence for a repeating event; the whole span for a multi-day event), and the calendar is synced right away so the page shows it cancelled. No attendance is taken.
- An open check-in post for it (or for any of its days) is struck through right away instead of on the next 15-minute run.
- "Post the cancellation in Discord" posts a notice with the struck-through time and place and the reason to that calendar's channel. "Ping @everyone" is off by default. Like new-event posts, it goes out even when `discord_posting` is off.
- Not allowed once attendance is closed for the event or after it ends. The Audit tab records who cancelled it and the reason.
- To undo, add the event again (New event, or in Google Calendar).
- manager@ needs "Make changes to events" on each calendar. If it only has view access, saving says so.
- To edit or cancel an event, change it in Google Calendar; the sync picks it up and updates any Discord posts as usual.

**Hours:** timed events credit their length (to the quarter hour). All-day and multi-day days credit `all_day_hours` from `_config`.

**Calendar page (everyone):** the next 60 days plus a collapsed past week. Mentor-only events show only to mentors and managers.
- **RSVP:** students and mentors answer for themselves; parents answer for their active students. RSVP closes at the check-in cutoff (midnight after the event, or `cutoff_late_event_time` the next morning for events that end after midnight). Web and Discord answers merge: the most recent wins.
- **Meals:** a family clicks "We will bring it". The page shows the headcount from RSVPs and, if anyone coming has allergies on file, only "N with dietary needs, see lead mentor". Allergy details are never shown. Managers can withdraw any family's signup.

- **Other signups** (rides, chaperones, volunteers, shop supervision): see `docs/signups.md`.

**If the calendar looks stale:** check the Jobs tab for `calendarSync` rows and errors. Make sure the calendar is still shared with manager@.
