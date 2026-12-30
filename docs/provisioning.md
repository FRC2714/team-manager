# Accounts queue (provisioning) runbook

Page: **Accounts queue** in the team app (managers). Data: Provisioning tab; account handles in Accounts; team emails in People.

## What it does
Every night at about 2:00 the `accountReconcile` job works out who should have what from the roster, compares it with what exists, and adds a Provisioning row for each difference. **Nothing changes until a manager approves the row and clicks Run approved.** Removals always need that approval.

| Source | Desired from the roster |
| --- | --- |
| students@ | Active students (team email) |
| parents@ | Guardians of active students (personal email) |
| mentors@ | People with the mentor or manager role and current screening |
| alumni@ | Students who graduated or left |
| alumniparents@ | Guardians of alumni with no active student |
| Subteam groups | `_config` `group_subteams`, JSON like `{"Design":"design@team2714.com"}`. Empty (`{}`) since 2026-12-15: there is no Business subteam, so business@ and awards@ are managed by hand. |
| Discord roles | Student, Mentor (screening current), Parent (guardian of an active student), Alumni. Only for people with a linked Discord account. Lead and manager are never touched. |
| GitHub org | Active students and mentors with a GitHub username. Needs `GITHUB_TOKEN`; skipped while it is missing. |
| GitHub teams | `_config` `github_teams`, JSON from role or subteam to team slug. Default `{"student":"students","mentor":"mentors","alumni":"alumni"}`; add subteams like `"Programming":"programming"`. Active students go on the student team and their subteam's team, mentors on the mentor team. Students who leave stay in the org and move to the alumni team (their other teams are removed); with no alumni team they are removed from the org. Team adds wait until the person has accepted the org invite. People in a team who are not on the roster are left alone. |
| New team accounts | Active students with no team email |

full-team@, leadership@, admin@, contact@ and classroom_teachers@ are not managed.

## Using the page
1. "Check now" runs the comparison immediately (it also runs nightly).
2. Tick rows, then **Approve ticked** or **Skip ticked**. The page asks again before approving removals.
3. **Run approved** carries them out (up to about 4 minutes per click; click again if some are left). Results show under Recent results; a failed row says why.

Rows queued by registration or the roster import show up here too. So do the Drive move and account suspension for people who left (`docs/season.md`). Suspending needs manager@ to be allowed to suspend users (it is, as a super admin).

## New student accounts
Address is first.last@team2714.com (preferred name if set, accents removed, a number added if taken), in the org unit `_config` `workspace_student_ou` (default `/`). The password is random and is never stored, logged or shown to anyone. The account's recovery email is the student's personal email, or the first active guardian's who has one (primary first), so the family sets the real password with "Forgot password" on the Google sign-in page. Tell families that is the first step. This only works if user password recovery is turned on in Google Admin (Security > Authentication > Password recovery; `docs/setup.md` step 18). If it is off, a manager resets the password in Google Admin and gives it to the family.

**The family is emailed automatically** when the account is created: To the student's personal address, with the guardians (primary, secondary and any other parent on the household) copied. Guardians marked inactive are never emailed or used for recovery. It gives the new team address, the Forgot password steps and the one address Google sends the code to, and never a password. If the student has no personal address, the guardians are the recipients. The new mailbox itself cannot be read until a password is set, so it is not used. The row's result says who was emailed; a failed email is noted there but does not undo the account, so tell that family by hand. Turn it off with `account_welcome_emails` = `off` on the Settings page (default on).

## Onshape checklist
Onshape Education has no usable API for this. The page lists active members with an Onshape email whose access is not confirmed. Add them in Onshape, then click "Added in Onshape".

## Needs
- manager@ must have admin rights over users and groups (it is a super admin since 2026-12-15). Without them the check reports "Could not read" for each group.
- `discord_role_ids` in `_config` (set) and the bot's role above Student, Mentor, Parent and Alumni (set).
- `GITHUB_TOKEN` in Script Properties for GitHub.

## If the app is down
Make the change by hand in Google Admin, Discord or GitHub, then set the row's `status` to `done` with a note in `result`.
