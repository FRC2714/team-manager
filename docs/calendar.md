# Calendar, RSVP and meals runbook

**Calendars:** three Google Calendars (Team Meetings, Informational, Mentor-only), shared with manager@team2714.com and picked on the Settings page. Changing a calendar there makes the next sync reload it from scratch.

**Sync (`calendarSync`, every 15 minutes):** reads only what changed since last time (Calendar API sync token). If Google expires the token it reloads everything from 14 days ago. Once a week it also does a full reload so far-off repeating events show up as they get closer (events more than about 13 months out are skipped).
- Each event becomes a row on the Events tab. `last_synced_snapshot` is what the code trusts; `start` and `end` are for people reading the sheet (all-day `end` shows the last day).
- Title tags: `[MEALS]` adds a meal slot, `[OPTIONAL]` makes a Team Meetings event not required. Tags are removed from the shown title.
- Team Meetings events that span several days get one row per day (`multi_day_child`). Days carry attendance; the parent row does not. A day whose attendance was already closed is never changed.
- Edits mark the row `edited`; deletions mark it `cancelled`. Rows are never deleted.
- To force a full reload of every calendar, run `calendarResync` in the editor.

**Hours:** timed events credit their length (to the quarter hour). All-day and multi-day days credit `all_day_hours` from `_config`.

**Calendar page (everyone):** the next 60 days plus a collapsed past week. Mentor-only events show only to mentors and managers.
- **RSVP:** students and mentors answer for themselves; parents answer for their active students. RSVP closes at the check-in cutoff (midnight after the event, or `cutoff_late_event_time` the next morning for events that end after midnight). Web and Discord answers merge: the most recent wins.
- **Meals:** a family clicks "We will bring it". The page shows the headcount from RSVPs and, if anyone coming has allergies on file, only "N with dietary needs, see lead mentor". Allergy details are never shown. Managers can withdraw any family's signup.

- **Other signups** (rides, chaperones, volunteers, shop supervision): see `docs/signups.md`.

**If the calendar looks stale:** check the Jobs tab for `calendarSync` rows and errors. Make sure the calendar is still shared with manager@.
