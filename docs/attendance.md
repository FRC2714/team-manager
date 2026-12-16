# Discord check-ins and attendance runbook

Nothing here posts to Discord until both are true: `DISCORD_BOT_TOKEN` is in Script Properties and `discord_posting` is `on` (Settings page). Turn it on the day ChronicleBot is switched off, so the server does not get two check-ins.

**Check-in posts (`checkinPosts`, every 15 minutes):** Team Meetings events only.
- Timed events post `checkin_hourly_hours_before` hours before the start. All-day events post at `checkin_all_day_time` the day before. Each day of a multi-day event posts at `checkin_all_day_time`, `checkin_multi_day_days_before` days before the first day.
- The post goes to the Team Meetings channel (Settings page; default #announcements) with @everyone, the details, a link to the calendar event, the legend, and a link to the web app for parents. The bot adds 👍 🕐 ❌.
- If the event is edited the post is rewritten with ✏️ and a thread reply says what changed. Reactions stay. If it is cancelled the details are struck through and the post is marked cancelled (no cutoff, no hours).

**Reactions (`lateNudge`, every 10 minutes):** reads reactions on open posts into Attendance. 👍 = attending (even with other reactions); anything else without 👍 = not attending; nothing = no response. A person's Discord answer only replaces a web answer when their reactions changed, so the latest answer wins. Anyone with a clock reaction and no 👍 gets one DM: "Coming late? Add 👍 too so you are counted."

**Cutoff (`attendanceCutoff`, hourly):** after the cutoff it reads reactions a last time, turns thread replies into notes, gives every active student and mentor a row (no response if nothing), credits hours to those attending, edits the post to "Attendance closed", and posts the report to #attendance-report (top line plus a table in the thread).
- If Discord fails, or someone who reacted is not linked to anyone on the roster, the post is marked **failed**, managers get a DM (or an email if none are linked), and nothing is finalized.
- Fix it on the **Attendance** page: link the person (see below) and click **Rerun**, or click **Close anyway** to finalize with the unknown reactors listed in the report.

**Linking Discord accounts:** each student, parent and mentor clicks **Connect Discord** on their profile (Discord OAuth, `identify` and `guilds.join`). If they are not on the server yet, it adds them with their role (Student, Parent or Alumni; mentors get Mentor from the nightly reconcile after the screening check) and posts a welcome in the channel set in `discord_channel_welcome` (blank = no post). Adding people needs the bot's **Create Invite** permission; without it the link still works and the page tells them to ask a manager for an invite. A username typed at registration cannot add anyone by itself: Discord only lets a person join through their own sign-in. Managers can also click **Link Discord accounts by username** on the Attendance page, which matches Discord members to the usernames families typed at registration. People not linked show as "(not linked)" in reports and their reactions cannot count.

**Weekly summaries (`weeklySummaries`, hourly, acts when due):**
- Team: `weekly_summary_time` (Sunday noon) to #announcements, covering the next 7 days. Informational events go in a thread reply. During the week the post is edited in place: changed events are struck through with the new line below "(updated: ...)", cancelled ones are marked, new ones are added with **New**. When `summary_email_parents` is on (off by default), the same summary is also emailed to `group_parents` when it is first posted.
- Mentor: `mentor_summary_time` to #mentors, 14 days, all three calendars. Not edited.
- A missed run catches up on the next hourly run that week.

**Setup check:** run `discordSmokeTest` in the editor after pasting the token.

## Shop check-in (kiosk)
- On the shop tablet, a mentor or manager signs in to the team app and opens **Shop check-in**. Leave it open.
- It shows the team meeting happening now (from 2 hours before it starts until 2 hours after it ends). Each student and mentor taps their name when they arrive and again when they leave. Typing in the box filters the names.
- At the cutoff a check-in wins over the RSVP: someone who reacted ❌ but checked in is counted as attended. If anyone used the kiosk for that meeting, the report notes "checked in" and flags "RSVP yes, never checked in".
- Only names are shown on the tablet. No contact details.

## No-response alert
- Hourly job `noResponseAlert`, acts once after `no_response_alert_time` (Monday 9:00). It posts to #mentors the students and mentors whose last `no_response_threshold` (3) closed team meetings were all "no response" (no reaction, no web RSVP, no kiosk check-in). People with fewer tracked meetings are skipped.
- It needs the trigger: rerun `setupTriggers` in the editor once after this was added (safe to rerun).
