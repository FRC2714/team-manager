# Youth protection runbook

Page: **Youth protection** (managers). Data: Findings tab. Job: `complianceSweep`, nightly around 4:00. "Check now" runs it right away.

The sweep **only reports**. It never removes anyone or changes a role or channel. The one automatic effect is that lapsed screening makes mentor access in this app view-only. The Discord Mentor role then shows up as a removal to approve in the Accounts queue.

| Finding | What to do |
| --- | --- |
| Discord account not on the roster | Link the person (Attendance page), or remove them from the server if you do not know them. |
| No medical consent this season | The family finishes registration. |
| Medical consent expired or not authorized | The family renews it in registration. |
| Adult without a current screening | They renew it with FIRST, then you enter the date on Records. |
| Channel without enough screened adults | Give a second screened adult access, or hide the channel from students. |
| Unsafe Discord admin rights | Fewer than 2 screened adults have Administrator, or a student has Administrator or Manage Roles. Fix it in Discord server settings. |
| Discord role does not match the roster | Approve the change in the Accounts queue, or fix the roster. |

Discord cannot show direct messages to anyone, so this does not check them. The rule about adult and student messages is policy, in the handbook.

## Posts and emails
- New findings post once to #compliance-alerts, grouped by kind, and managers get one email. Later nights do not repeat them.
- When the condition is gone the finding closes itself and the post is edited to say so.
- Posts need `discord_posting` on. The page and emails work either way.

## Closing by hand
A reason is always required.
- **Resolved:** you fixed it. If the next sweep still sees it, a new finding opens.
- **Acknowledged:** you know and accept it. It stays quiet while it lasts and closes itself when it clears.

## Expect a lot at first
The first sweep lists every unlinked Discord account and every student without this season's consent. The same happens right after the June rollover, until families register again.

## If it fails
Admins get an email. If Discord could not be read, the roster checks still ran and Discord findings were left as they were. Check `discord_role_ids`, the bot token, and the relay (`docs/discord-relay.md`).
