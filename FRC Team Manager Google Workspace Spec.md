# FRC Team Manager: Google Workspace Spec

Dec 6, 2026 · @Greg

## Overview

The Team Manager is one Google Workspace system (a Shared Drive, a master Google Sheet, an Apps Script web app and a few Forms) that replaces Notion, scattered spreadsheets and paper forms for everything the team tracks about people, time, money and parts. It runs on the team's existing Workspace account, costs nothing beyond that account, and is designed so a mentor who did not build it can run it during build season.

### Goals

1. **One record per person.** Every student, parent and mentor exists once, with contacts, emergency info, forms, dues and account handles attached.
2. **One calendar people actually use.** Meetings, events and signups (attendance, meals, rides, volunteer slots) in one place, with RSVP from a phone in two taps.
3. **Onboarding in one click.** Knowing each member's Discord, GitHub and Onshape handles lets the system invite, assign roles and remove access automatically.
4. **Requests with a queue.** Purchase requests and fabrication requests (3D print, laser, CNC) go into tracked queues with status, approver and history.
5. **Emergency-ready.** Any authorized adult can pull a student's emergency card, medical notes and insurance from a phone in under 30 seconds, including at an event with bad Wi-Fi.
6. **Low overhead.** Nothing to host, patch or pay for. Data lives in Sheets so anyone can read it without the app.

### Design principles

- **Sheets are the database, the app is a view.** If the web app breaks, the data is still a readable spreadsheet.
- **Collect once, reuse everywhere.** Registration collects everything; every other module reads from it.
- **Least access by default.** Students see their own record and team-wide info, never other families' private data.
- **Automate the boring, keep a human on the risky.** Invites and reminders run on their own; spending money and removing people need a click from a mentor.
- **Documented for the next person.** Every module has a one-page runbook in the Shared Drive.

### Non-goals

- Not a replacement for FIRST's own registration (the FIRST dashboard stays the source for team roster, Youth Protection screening and consent forms).
- Not a full accounting system. If the team runs through a school or a 501(c)(3), that entity's books remain the record; this tracks requests and budget lines.
- Not a scouting app. Match scouting stays in its own tool.

## Architecture

The system is a master Google Sheet behind a single Apps Script web app, fronted by a Google Site, with Forms for intake and scheduled scripts for automation. Everything lives in one Shared Drive owned by the team, not by any one person.

&#91;embedded content: system architecture · 3 front doors, 1 database, 3 automation layers\]

People come in through the portal, the web app or a Form; all three write to the Master Sheet, and every automation reads from it.

### Components

- **Shared Drive "Team Manager"**: owns the Sheet, the script project, Forms, uploaded documents and runbooks. Shared Drive ownership means nothing breaks or disappears when a mentor or student leaves.
- **Master Sheet**: one tab per table (see Data model). Protected ranges and a hidden `_config` tab hold settings. A separate **Restricted Sheet** holds medical and insurance data so it can be shared with fewer people.
- **Apps Script web app**: deployed "execute as the service account, accessible to anyone in the domain." It checks the signed-in user's email against the Roles tab and shows only what that role allows. Parents without team accounts sign in with a personal Google account that is listed in their family record.
- **Google Forms**: used where a plain form is enough (registration, annual renewal, purchase request, fab request). Form submit triggers validate and copy rows into the master tables.
- **Google Site**: the front door. One URL with the calendar embed, handbook, contact list, links to the web app and Forms. Public and members-only pages.
- **Google Calendar and Groups**: a team calendar owned by the service account; the existing team2714.com Groups become roster-driven: the system adds and removes members from the People and Roles tabs, so email lists stay in sync automatically (mapping under Roles and permissions).
- **Service account**: a dedicated Workspace user (for example manager@team2714.com) that owns the script, the calendar and all triggers. At least two mentors know its credentials and recovery options.

### Technical constraints to design around

- Apps Script executions time out after about 6 minutes, so batch jobs (bulk invites, nightly checks) process in chunks and resume.
- Daily quotas apply to email and URL fetches; the weekly digest and reminders are batched rather than sent per event.
- Sheets is comfortable up to tens of thousands of rows; archive each season's transactional tabs (attendance, orders, fab jobs) to a season file in June.
- Secrets (Discord bot token, GitHub token, Onshape API keys) live in Script Properties, never in the Sheet.

## Roles and permissions

Access is set by one Roles tab (email to role), checked by the web app on every page load, and mirrored in Google Groups so Drive and Calendar sharing follow the same rules. A person can hold more than one role (a mentor who is also a parent).

| Role | Who | Sees | Can do |
| --- | --- | --- | --- |
| Student | Rostered students | Own record, team calendar, roster names and handles, request queues, inventory | RSVP, sign up, submit purchase and fab requests, update own handles and contact info |
| Student lead | Captains, subteam leads | Student view plus their subteam's requests and attendance | Triage and comment on requests, run fab queue, take attendance |
| Parent | Listed guardians | Own children's records, calendar, signups, payment status | RSVP for their students, sign up for meals and rides, update family contacts, upload forms |
| Mentor | Screened adults | All non-restricted member data, all queues, attendance | Approve fab jobs, mark payments, approve purchases up to a set limit |
| Lead mentor | Head coach and 1 to 2 others | Everything, including the Restricted Sheet | Approve any purchase, approve account provisioning and removal, edit roles |
| Admin | Service account plus the 5-person leadership group (leadership@) | Everything | Change config, deploy script updates, manage secrets |

### Rules

- **Medical, insurance and emergency details** live only in the Restricted Sheet and are visible to lead mentors, plus any adult in the "Event chaperone" list for the dates of a trip.
- **Students never see other families' phone numbers, addresses or payment status.** The roster view shows name, subteam, grad year and account handles only.
- **Mentor role requires current Youth Protection screening** (pulled from the Member record's screening expiration date; the role auto-downgrades to view-only when it lapses).
- **Every write is logged** to an append-only Audit tab: who, what, when, old and new value.

### Existing Google Groups

The team's current team2714.com Groups stay as they are; the system takes over keeping their membership correct instead of mentors editing them by hand. Groups that grant elevated access stay manual.

| Group | Members come from | Managed |
| --- | --- | --- |
| students@ | People: type student, status active | Automatic |
| parents@ | Guardians of active students | Automatic |
| mentors@ | Roles: mentor or lead mentor, screening current | Automatic |
| leadership@ | The 5-person leadership group (grants Admin role) | Manual, leadership only |
| business@, awards@ | Subteam assignment on the People tab | Automatic |
| alumni@ | Students who graduated or left | Automatic |
| alumniparents@ | Guardians of alumni with no active student on the team | Automatic |
| full-team@ | Nested groups: students@, parents@, mentors@ (no direct members) | Set once |
| admin@ | Admin role | Manual, lead mentor only |
| contact@ | Public inbox, routed to named adults | Manual |
| classroom\_teachers@ | Teacher contacts at member schools (currently empty) | Manual, or from a Contacts tab later |

The nightly reconcile job reports any manual edits that disagree with the roster before it changes them, so the first sync is reviewed rather than silent.

## Data model

Every table is a tab with a stable ID column in column A (for example `P-0042`), a header row that scripts look up by name rather than position, and `created_at`, `updated_at`, `updated_by` columns. Tables link by ID, never by name.

### Master Sheet

| Tab | One row per | Key fields |
| --- | --- | --- |
| People | Person (student, parent, mentor, alumni, sponsor contact) | person\_id, type, first, last, preferred name, team email, personal email, phone, grad year, school, subteam, status (active, inactive, alumni), household\_id, photo URL |
| Households | Family | household\_id, address, primary guardian, secondary guardian, preferred language, payment contact |
| Accounts | Person x service | person\_id, service (Workspace, Discord, GitHub, Onshape, FIRST dashboard, Slack), handle, account ID, status (requested, invited, active, removed), last checked |
| Forms | Person x required document x season | person\_id, form type, season, status, file link, received date, expires |
| Dues | Person x season | person\_id, season, amount due, paid, method, scholarship flag, balance |
| Events | Calendar event | event\_id, calendar event ID, type (meeting, competition, outreach, travel, social), start, end, location, required flag, signup slots |
| Attendance | Person x event | event\_id, person\_id, RSVP (yes, no, maybe), checked in, checked out, hours |
| Signups | Slot claimed | slot\_id, event\_id, slot type (meal, ride, chaperone, volunteer), person\_id or household\_id, notes |
| Purchases | Purchase request | req\_id, requester, vendor, part number, link, qty, unit price, shipping, total, budget line, priority, need-by, status, approver, order date, tracking, received date, receipt link |
| Budget | Budget line x season | line, season, allocated, committed, spent, owner |
| FabJobs | Fabrication job | job\_id, requester, process (FDM, resin, laser, CNC router, lathe/mill), file link, material, qty, color, priority, due, status, operator, machine, print time, material used, notes |
| Inventory | Stock item | item\_id, name, vendor, part number, location (bin), qty, reorder point, cost |
| Sponsors | Sponsor or donor | sponsor\_id, org, contact person\_id, tier, amount, in-kind, thank-you sent, logo file, renewal date |
| Outreach | Activity x person | activity\_id, event\_id, person\_id, hours, description |
| Incidents | Safety or behavior incident | incident\_id, date, event\_id, people involved, type, description, action taken, parent notified, reported by |
| Roles | Email | email, person\_id, role(s), chaperone dates |
| Audit | Write | timestamp, user, tab, row ID, field, old, new |
| \_config | Setting | key, value (season, approval limits, Discord role IDs, GitHub org, Onshape team ID, reminder schedule) |

### Restricted Sheet

| Tab | One row per | Key fields |
| --- | --- | --- |
| Emergency | Person | person\_id, emergency contact 1 and 2 (name, relation, phone), allergies, medications, conditions relevant to activity, physician, preferred hospital |
| Insurance | Person | person\_id, carrier, policy holder, member ID, group number, card image link (front and back) |
| Consent | Person x season | medical treatment authorization, photo release, travel consent, signed date, file link |

### Added for Discord, fab and compliance

| Tab | One row per | Key fields |
| --- | --- | --- |
| Calendars | Google Calendar | calendar ID, role (team, informational, mentor), Discord channel |
| CheckinPosts | Event x Discord post | event\_id, channel, message ID, posted at, cutoff at, status (open, closed, failed) |
| Projects | Fab project | project\_id, name, archived |
| Machines | Machine | machine\_id, name, processes, location, status, maintenance note, reported by, last service, how-to link |
| StatusHistory | Fab status change | job\_id, from, to, who, when, reason |
| Findings | Compliance finding | finding\_id, kind, subject, first seen, status, closed by, reason |
| ScreeningHistory | Screening change | person\_id, type, completed, expires, recorded by |

FabJobs also gains project\_id, machine or process queue, assignee, Onshape version ID and release check results.

## Module: Member manager

One registration flow per family per season creates or updates the household, each student, each guardian, emergency and insurance data, account handles and dues, and then shows a live checklist of what is still missing.

### Registration (once a year, plus rolling for new members)

1. Guardian opens the registration link from the Site and signs in with Google.
2. Form collects, in order: household and guardians; each student; emergency contacts; medical notes and insurance (with card photo upload); account handles; photo and media release; code of conduct and handbook acknowledgment; dues and scholarship request.
3. Returning families get the form prefilled from last season and only confirm or edit.
4. On submit, the script writes rows to People, Households, Accounts, Forms, Dues and the Restricted Sheet, creates the student's team Workspace account if the team issues them, and queues account provisioning (see that module).
5. Family receives a confirmation email with their checklist and a link to fix anything.

### What we collect

| Category | Student | Guardian | Mentor |
| --- | --- | --- | --- |
| Identity | Name, preferred name, pronouns (optional), grad year, school, shirt size, photo | Name, relation | Name, employer (optional), skills |
| Contact | Personal email, cell | Email, cell, preferred contact method, language | Email, cell |
| Emergency | 2 contacts, allergies, meds, relevant conditions, physician | (provided for student) | 1 emergency contact |
| Insurance | Carrier, member ID, group, holder, card photos | (provided for student) | Not required |
| Accounts | Discord, GitHub, Onshape, Slack or other handles | Optional Discord for parent channel | Discord, GitHub, Onshape |
| Compliance | FIRST registration and consent complete, media release, code of conduct, school forms if required | Volunteer interest, can drive (with license and insurance confirmation if driving students) | FIRST Youth Protection screening date and expiry |
| Money | Dues owed, paid, scholarship | Payment contact | n/a |

### Member profile page

- Header with photo, name, subteam, grad year and a status badge (green when every required item is complete).
- **Checklist** of required items for the season with due dates: FIRST consent, team registration, media release, dues, emergency info, insurance card.
- **Accounts** with handles and status per service, and a "re-send invite" button for mentors.
- **Attendance** this season: meetings attended vs required, hours, last seen.
- **Requests** they submitted (purchases, fab jobs).
- **Emergency card** button (lead mentors and chaperones only) that opens the one-page card described under Emergency and continuity.

### Roster views

- **Readiness board**: every student as a row, required items as columns, red/green cells. This is the screen used the week before kickoff and before every competition.
- **Subteam roster**: names, handles, grad year; safe to show to students.
- **Contact export**: lead mentors can export a CSV of guardian contacts for a filtered group.
- **Alumni**: on graduation, status flips to alumni, restricted data is deleted per the retention policy, and the person moves to an alumni list for newsletters and mentoring.

### Payments

Families pay by Zelle to the team bank account, which feeds QuickBooks; this module tracks who owes and who has paid. The Dues tab records amount, method and date, and a mentor marks it paid. A later phase pulls QuickBooks deposits and suggests matches to dues rows by payer name and memo, so a mentor confirms instead of typing.

## Module: Calendar, attendance and signups

Three Google Calendars drive the schedule, and only Team Meeting events count for attendance. Students RSVP by reacting to a Discord check-in post, parents RSVP in the web app, and at a nightly cutoff the reactions become the attendance record.

### Calendars

| Calendar | Holds | Who sees it | Counts for attendance |
| --- | --- | --- | --- |
| Team Meetings | Build meetings, open shop, competitions, outreach the team attends | Everyone | Yes, hours credited from the event's length |
| Informational | FYI dates: school closures, deadlines, kickoff stream | Everyone | No |
| Mentor-only | Adult availability, leadership meetings | Adults | No |

- Mentors create and edit events in Google Calendar as usual. A sync every 15 minutes mirrors all three into the Events tab and notices edits and cancellations.
- The event's shape sets its type: hourly, all-day or multi-day. A multi-day competition becomes one attendance check-in per day, all posted together 2 days before, so students answer once before they travel.
- A `[MEALS]` tag in the title creates meal slots. Families subscribe to the calendars with one iCal link.

### Discord check-in post and RSVP

1. Before each Team Meeting event (4 hours before an hourly event, 4 pm the day before an all-day one), the bot posts in #announcements with the title, time, place and description, and adds 👍 🕐 ❌ so people can just click.
2. 👍 means attending and wins over anything else. Any other reaction without 👍 means not attending. No reaction means no response. 🕐 means arriving late or leaving early; if someone adds 🕐 without 👍, the bot sends them a one-time DM reminder. A thread reply is an optional note, such as "arriving 7:30."
3. Parents RSVP for their student in the web app or from the weekly email. Web and Discord RSVPs merge, and the most recent one wins.
4. At the cutoff (midnight after the event, or 10 am the next day if it runs past midnight), the script reads the post's reactions once more, writes Attendance rows and edits the post to say attendance is closed. If the read fails, nothing is finalized and leadership gets a DM to rerun it.
5. A short report goes to the private #attendance-report channel: counts and hours per attendee, with a per-person table in the thread.

The shop tablet check-in stays as the record of who actually came. When the two disagree, check-in wins, and "RSVP yes, never checked in" is flagged.

### Calendar changes

- **Edited event**: the original Discord post is rewritten with ✏️ and the changed fields, plus a thread note. Reactions carry over.
- **Cancelled event**: the post is struck through and kept, with a cancellation notice on top. No hours are credited.

### Weekly summaries

- Sunday at noon, #announcements gets the next 7 days of Team Meetings, with Informational dates in a thread. The post is edited in place all week: changed events are struck through with the new details below, cancelled ones are marked, and new ones are tagged New.
- At the same time, a 14-day Mentor-only summary goes to the private #mentors channel.
- The team summary is also emailed to parents@, since parents are not on Discord.

### Attendance follow-up

- Monday morning, leadership gets a list of anyone with 3 no-responses in a row (the number is set in config), split into students and mentors. New members are not flagged until they have had that many events.
- Anyone can see their own attendance and hours in the web app. A full-team export is leadership only.
- Travel and lettering thresholds from the handbook show on the readiness board.

### Signups

| Slot type | Created | Who claims | Reminder |
| --- | --- | --- | --- |
| Meal | Automatically for events tagged `[MEALS]`, with headcount from RSVPs | Households | 2 days and morning-of, with headcount and dietary notes |
| Ride or carpool | Per away event or travel day | Drivers with confirmed license and insurance | Day before, with rider list |
| Chaperone | Per overnight or travel event | Screened adults | 1 week before; also grants restricted-data access for those dates |
| Volunteer | Per event (pit, scouting, outreach booth, event volunteer roles) | Anyone eligible | Day before |
| Shop supervision | Per open-shop session | Mentors | Day before; event shows a warning if unfilled |

Meal signups show a running count of dietary needs from member records (vegetarian, or allergies flagged as "see lead mentor" without details), so the cooking family can plan without seeing private health data. Signups live in the web app because parents are not on Discord.

## Module: Account provisioning

The Accounts tab is the list of who should have access to what; a provisioning queue turns that list into invites, role changes and removals, with a mentor approving each batch. Even with zero automation, having every handle in one table removes most of the work.

### How it works

1. Registration (or the member's profile page) captures handles. For Discord and GitHub, a **Connect** button runs an OAuth sign-in so we store the stable account ID, not just a typed username that can be misspelled or later changed.
2. Rules in `_config` map role and subteam to access (for example: all students get Discord `@Student` and GitHub org membership; Programming gets the `robot-code` team with write access; CAD gets Onshape team edit access).
3. A nightly job compares desired access to actual access and writes pending jobs to a Provisioning queue: invite, add role, remove role, remove.
4. A lead mentor reviews the queue in the web app and clicks **Run approved**. Removals always need explicit approval.
5. Results write back to the Accounts tab (status, timestamp, error) and to the Audit tab.

### Per service

| Service | Capture | Automate | Notes |
| --- | --- | --- | --- |
| Google Workspace | Created by the system | Create user, set org unit, add to the existing Groups (students@, parents@, mentors@, business@ and so on) via the Admin SDK Directory advanced service | The script owner needs a delegated admin role limited to user and group management |
| Discord | "Connect Discord" OAuth (identify, and optionally guilds.join) | Add member to the server and assign roles through the bot's REST API; nightly reconcile of roles by subteam; remove roles on offboarding | Apps Script cannot hold a live bot connection, so everything is REST calls on a schedule, not instant reactions. Listing members requires the bot's Server Members intent. Fallback: single-use invite links emailed by the script |
| GitHub | "Connect GitHub" OAuth, or typed username verified against the API | Invite to the org, add to teams by subteam, remove on offboarding | Use a GitHub App or fine-grained token scoped to the team org only |
| Onshape | Typed account email | Generate a mentor task with the emails to add to the Onshape team and classroom; the mentor marks each done | Education edition has minimal API access; revisit if the team moves to a plan with team-management APIs |
| FIRST dashboard | Student's FIRST registration status entered by a mentor | Manual; the readiness board flags anyone not yet connected to the team | No public roster API to rely on |
| Other (Slack, The Blue Alliance, cloud tools, 3D printer farm software) | Optional handle fields | Add as needed using the same queue pattern | Each new service is a config row plus one small adapter function |

### Offboarding

- Triggered when status changes to inactive or alumni, or on a date (end of season).
- Default actions: move students from students@ to alumni@ and their guardians from parents@ to alumniparents@ (once no sibling is still active), remove GitHub write teams (keep org read access for alumni if desired), swap Discord `@Student` for `@Alumni`, suspend the Workspace account after a grace period, transfer Drive files to the Shared Drive.
- Departing mentors lose restricted-data access the moment their role changes; the queue records it.

## Module: Purchase requests and budget

Students request parts through one form; requests are grouped by vendor into carts, approved against a budget line, ordered by a mentor with the team card, and tracked to arrival and receipt, so nobody asks "did we order that?" again.

### Request form

Fields: what and why, vendor (dropdown: REV, AndyMark, WCP, McMaster-Carr, DigiKey, Amazon, other), product link, part number, quantity, unit price, need-by date, priority (blocking robot, needed this week, nice to have), budget line (Robot, Spares, Tools, Outreach, Travel, Shop), subteam. Duplicate check warns if the same part number is already open.

### Status flow

1. **Submitted** by a student.
2. **Lead review**: subteam lead confirms the part and quantity, or sends it back with a comment.
3. **Approved**: every purchase is approved individually by a leadership member, who checks it against the internal budget limits for that line.
4. **In cart**: approved items are grouped by vendor so one card holder places one order per vendor (the order records which card was used), usually on a set ordering day each week to save shipping.
5. **Ordered**: order number, actual total and tracking entered; budget moves from committed to spent.
6. **Received**: whoever opens the box marks it received from the shop tablet; requester gets a notification; optional add to Inventory.
7. **Closed**: receipt uploaded to the Shared Drive receipts folder (required before close, for reimbursement and the treasurer).

Rejected or cancelled requests keep their comment history.

### Budget view

- Per budget line: allocated, committed (approved but not ordered), spent and remaining, with a warning at 80 percent.
- Reimbursement queue for adults who paid out of pocket: who, amount, receipt, paid date.
- Season export for the school or booster treasurer (CSV and PDF).
- Sponsor in-kind donations can be logged as zero-cost orders against the sponsor record so thank-you letters list them.

## Module: Fabrication queue

Parts move through one board (Backlog, In progress, Review, Done) after being released from an Onshape version with checks, so bad CAD never reaches a machine. Operators claim the next job from their machine's queue in one tap, and Discord tells the designer when a part changes status.

### Releasing a part

The designer pastes an Onshape link to a saved version (not the workspace), and the script reads the part's details and runs these checks:

| Check | Result if it fails |
| --- | --- |
| Link points to a saved version, not a workspace | Blocks release |
| Part number is set | Blocks release |
| Material is set and is not a placeholder | Blocks release |
| Part is not already on the board | Blocks release |
| Description is set | Warning only |

- This needs an Onshape API key on a team account that can see the robot documents. Onshape Education has limited API access, so reading part details gets tested in phase 2. If it does not work, the form asks for part number and material by hand and the mentor checks them at Review.
- Other fields: project, process (FDM print, resin print, laser, CNC router, mill or lathe), a specific machine or "any machine for this process", quantity, due date, priority and designer notes (tolerances, finish). Files (STL or 3MF, DXF or SVG, STEP) land in `Fab/<season>/<job_id>/`.
- Laser jobs are checked against the approved materials list (no PVC or other chlorinated plastics).

### Projects

Every part belongs to one project (intake, climber, field element, shop fixture), with Miscellaneous for one-offs. The board filters and reports by project.

### Workflow

1. **Backlog**: released parts, either assigned to a machine or waiting in a process queue ("any 3D printer"). Mentors can set the order; otherwise oldest release first, then due date.
2. **Claim**: an operator trained on the machine claims the next part, which moves it to In progress with them as assignee. A part has one claimant; unclaiming returns it to Backlog.
3. **Review**: finished parts wait for a mentor or student lead to check them.
4. **Done**, with the bin or shelf location. **Send back** from Review requires a written reason that the designer sees, and returns the part to In progress (or Backlog if no one is assigned).

Every move is kept in a permanent status history. Status changes post to #fab in Discord and mention the designer.

### Machines and stations

- **Machines tab**: name, processes, location, status (up, in use, maintenance), maintenance note and who reported it, last service date, how-to link and photo. A machine in maintenance holds its queue and alerts its owner.
- **Station view**: the shop tablet (or a cheap screen at each machine) shows that machine's next job with part, material, quantity, designer notes and how-to link, plus Claim and Done buttons. An operator can claim on behalf of another member.
- **Training**: only people with a machine's training checked off in their member record can claim its jobs.

### Metrics

Time from release to done, parts finished per week and send-back rate by process. No per-student rankings.

## Other modules

These are the other things teams end up tracking somewhere; each is a tab plus a simple view, built after the core modules and only if the team wants it.

| Module | What it tracks | Key screens and automations |
| --- | --- | --- |
| Travel and competitions | Event registration, hotel blocks, room assignments, bus or carpool, travel roster, per-event consent, chaperone ratios | Travel roster with emergency card packet; room list; "who is eligible to travel" from readiness board; packing checklist per event |
| Inventory and pit | Parts and stock by bin, spares kit, tools, battery log (cycles, internal resistance, last charge) | Low-stock alerts into a purchase request draft; competition pit checklist; battery rotation board |
| Sponsors and fundraising | Sponsors, donors, grants, in-kind, recognition owed (logo on robot, shirt, website) | Renewal reminders, thank-you tracker, grant deadlines on the calendar, sponsor report generator from season data |
| Outreach and awards | Outreach events, hours per person, photos, impact numbers | Hours totals per student and team; feeds the Impact and Engineering Inspiration award write-ups |
| Safety | Machine training records, safety glasses rule, incidents and near misses, safety captain checklist | Training matrix (person x machine); incident form that notifies lead mentors immediately; monthly shop inspection checklist |
| Handbook and documents | Team handbook, code of conduct, bylaws, lettering policy, role descriptions, how-to runbooks | Google Docs in the Shared Drive, linked from the Site; acknowledgment captured at registration with the document version |
| Communications | Weekly digest, announcements, parent newsletter | Weekly email built from the calendar, open signups, overdue forms and new requests; one Discord announcement mirrored to email for families not on Discord |
| Leadership and recognition | Student officer roles, lettering points, mentor assignments | Lettering criteria computed from attendance, hours and roles; season-end report per student |
| Knowledge base | Lessons learned, robot design docs, strategy, scouting summaries | Shared Drive folders per season with a standard structure, created automatically at kickoff |

## Discord integration

The script works with Discord as a bot through Discord's web API on a schedule. That covers posting, editing, reading reactions, DMs and roles. Live slash commands and buttons are left out because they need an always-on server.

### What works from Apps Script

| Capability | Used for |
| --- | --- |
| Post and edit messages in channels | Check-in posts, weekly summary, fab status, reports |
| Read reactions on a message | Attendance at the cutoff |
| Read thread replies | Attendance notes |
| Send a DM to a member | Late-arrival reminder |
| Add and remove roles, list members | Account setup, compliance sweep |
| Read channel permissions | Compliance sweep |

### What does not, and the fallback

- **Slash commands, buttons and instant replies** need Discord to reach a public address that answers within 3 seconds and verifies a signature. Apps Script cannot do that reliably. Instead, Discord posts link to the matching web app page. If commands such as "/attendance me" are wanted later, a small hosted helper (for example a free Cloudflare Worker) can add them.
- **Timing**: posts go out on the next scheduled run, within about 15 minutes, not instantly. The late-arrival reminder runs every 10 minutes.

### Channels

| Channel | Who can see it | Bot posts |
| --- | --- | --- |
| #announcements | Everyone | Check-in posts, weekly summary |
| #fab | Everyone | Fab status changes |
| #mentors (private, existing) | Adults | Mentor-only summary, no-response list |
| #attendance-report (private) | manager role (4 people) | Per-event attendance reports |
| #compliance-alerts (private) | manager role (4 people) | Youth protection findings |

### BBQ Robotics server setup (done Dec 7, 2026)

- Bot "2714 Team Manager" created, set to private (only the owner can add it), with Server Members and Message Content access on. Added to the BBQ Robotics server with 9 permissions: view channels, send messages, send messages in threads, manage messages, read message history, add reactions, embed links, mention everyone, manage roles.
- Bot role placed just below manager and Lead, above Student, Mentor, Parent and Alumni, so it can manage those roles but never grant admin.
- \#attendance-report and #compliance-alerts created as private channels for the manager role.
- ChronicleBot currently posts calendar RSVPs in #meeting-schedule. It gets retired once the check-in posts are confirmed working, so students don't get two RSVP requests.

| Config value | ID |
| --- | --- |
| Server (BBQ Robotics) | (real ids are on the Settings page, kept out of this public repo) |
| App (client) ID | (app id) |
| #announcements | (announcements channel id) |
| #mentors | (mentors channel id) |
| #attendance-report | (attendance-report channel id) |
| #compliance-alerts | (compliance-alerts channel id) |

The bot token is not recorded here; it is pasted directly into Script Properties.

### Bot setup

- One Discord application with a bot user, added to the server with only the permissions it needs: send messages, manage its own messages, read message history, add reactions, and manage roles below its own.
- The bot's role sits just above student and subteam roles and below every admin role, so it can never grant admin rights.
- The bot token lives in Script Properties. Members link Discord at registration so the system stores their Discord user ID, not a typed name.

## Youth protection and compliance

No Discord bot can read members' private DMs, so the adult-student messaging rule is enforced by policy, and the system checks everything it can see every night.

### Communication policy

- Adults and students talk in server channels. No one-on-one DMs between an adult and a student; a group DM with a student needs at least two screened adults.
- The consent form tells families what the system monitors: server membership, roles, channel access and the audit log. Not DMs.
- Use Discord's server safety settings to limit DMs between members where available. They cannot stop members who are Discord friends, which is why the policy matters.

### Nightly compliance sweep

| Check | Finding raised |
| --- | --- |
| Discord member not on the roster | Unknown account in the server |
| Student without current parental consent | Consent missing or expired (consent expires 1 year after signing) |
| Adult whose Youth Protection screening has lapsed | Screening expired; mentor role downgraded |
| Channel students can see with fewer than 2 screened adults | Channel coverage gap |
| Fewer than 2 screened adults with server admin, or a student with Administrator or Manage Roles | Admin safety gap |
| Member with both student and mentor roles, or a role the roster does not support | Role conflict |

The sweep reports; it does not fix anything on its own except downgrading an expired screening.

### Findings

- Each finding posts once to #compliance-alerts and is emailed to leadership@. Later sweeps do not repost it.
- A finding closes itself when the problem goes away. A person closing one by hand marks it Resolved or Acknowledged with a written reason, in the web app.
- Findings are kept in a Findings tab with who closed each one and why.

### Records

- **Consent**: guardian name, signed date, form version, link to the signed document, expiry.
- **Screening**: date completed, expiry and a history of every change.
- **Role changes**: who changed what, and when.

## Emergency and continuity

When something goes wrong, an authorized adult should be able to reach a student's guardian, see allergies and insurance, and know the next step within 30 seconds, even without signal; and if the person who built this disappears, the team should still be able to run it.

### Emergency card

One page per student, generated from the Restricted Sheet: photo, name, age, guardians with tap-to-call numbers, two emergency contacts, allergies, medications, relevant conditions, physician, preferred hospital, insurance carrier and member ID with card images, signed medical consent (link), and the team's lead mentor numbers.

- **In the web app**: an "Emergency" button on any screen opens search-by-name, available to lead mentors at all times and to chaperones during their assigned dates.
- **Trip packet**: before any travel event, the script builds a single PDF of cards for the travel roster, shares it to that trip's chaperones only, and expires their access 48 hours after the event ends. Chaperones mark it available offline in the Drive app. One printed copy travels in a sealed envelope with the lead mentor.
- **At the shop**: a printed, sealed binder in a known location for home meetings, refreshed each semester.

### Incident playbook (pinned on the Site, members-only)

1. **Medical emergency**: call 911 first. Pull the emergency card. One adult stays with the student, one calls the guardian, one meets responders. Send the insurance card and consent form with the student.
2. **Missing student**: check the attendance check-in and travel roster, call the student, then the buddy, then the guardian; notify venue security; escalate to the lead mentor.
3. **Injury in the shop**: stop the machine, first aid kit location, AED location, then the medical steps above.
4. **Youth protection concern**: follow FIRST Youth Protection Program reporting guidance; do not investigate yourself; notify the lead mentor unless they are involved.
5. **After any incident**: file an Incident record within 24 hours (who, what, actions, guardian notified, follow-up). The form alerts the lead mentors immediately.

Each step names roles (lead mentor, chaperone on duty, safety captain), not individuals, so it still works when people change.

### Continuity (bus factor)

- **Ownership**: everything in the Shared Drive and owned by the service account; at least two admins, with the service account's recovery phone and email set to team-controlled addresses.
- **Runbooks**: one page per module ("how to add a new member", "how to reset the season", "what to do if the web app is down") plus a system overview with links to the script project and config.
- **Degraded mode**: if the app breaks, the Sheet still works. Every view has a matching filtered Sheet view so mentors can work directly in Sheets.
- **Backups**: a weekly job copies both Sheets to a dated Backups folder (restricted copies stay restricted) and keeps 12 weeks. A season archive is made each June.
- **Code**: the Apps Script source is mirrored to a private GitHub repo with clasp, so changes are reviewed and recoverable.

## Automations and scheduled jobs

All recurring work runs as time-driven or form-submit triggers owned by the service account; each job logs its run, row counts and errors to a Jobs tab, and emails admins only on failure.

| Job | Trigger | What it does |
| --- | --- | --- |
| Registration intake | Form submit | Validates, writes rows to all tables, creates checklist, queues account setup, sends confirmation |
| Calendar sync | Every 15 min | Mirrors all three calendars into Events; detects edits and cancellations and updates the Discord posts and weekly summary |
| Check-in posts | Every 15 min | Posts the Discord check-in for Team Meeting events reaching their post time; creates meal slots |
| Late-arrival reminder | Every 10 min | DMs anyone with 🕐 and no 👍 on an open check-in post |
| Attendance cutoff | Hourly | Finalizes events past their cutoff, locks the post, writes Attendance rows, posts the report to #attendance-report |
| Weekly summaries | Weekly, Sunday noon | 7-day summary to #announcements and parents@; 14-day Mentor-only summary to #mentors |
| No-response alert | Weekly, Monday 9 am | Lists anyone with 3 no-responses in a row to #mentors |
| Signup reminders | Daily, 8 am | Meal, ride, chaperone and volunteer reminders by email; alerts mentors to unfilled slots 3 days out |
| Account reconcile | Nightly | Compares desired and actual access on Discord, GitHub, Workspace and Groups; fills the approval queue and the Onshape checklist |
| Compliance sweep | Nightly | Runs the youth protection checks; raises and auto-closes findings |
| Readiness check | Weekly, Monday | Missing forms, unpaid dues, expired screenings; each family gets its own gaps, leadership gets the summary |
| Purchase follow-up | Daily | Pings approvers on requests waiting over 2 days; flags orders shipped but not received after 10 days |
| Fab notifications | Every 15 min | Posts status changes to #fab mentioning the designer; alerts the owner when a machine goes into maintenance |
| Trip packet | 3 days before a travel event | Builds and shares the emergency PDF; schedules access expiry |
| Screening expiry | Weekly | Warns mentors 30 days before Youth Protection screening expires |
| Backup | Weekly, Saturday | Dated copies of both Sheets; prunes copies older than 12 weeks |
| Season rollover | Manual button, June | Archives transactional tabs, clears per-season checklists, moves graduates to alumni, deletes restricted data past retention |

## Privacy, security and retention

The system holds minors' health and insurance data, so it collects only what is needed for safety, keeps it in a separately shared Sheet, logs access, and deletes it on a schedule.

- **Separation**: medical, insurance and consent data live only in the Restricted Sheet, shared with lead mentors and admins; the web app reads it server-side and shows it only to allowed roles. It is never copied into the Master Sheet, emails, Discord or exports.
- **Minimum collection**: ask for conditions "relevant to team activities or emergencies," not full medical history. Insurance card images are optional if the member ID fields are filled.
- **Workspace settings**: 2-Step Verification enforced for all adult accounts and the service account; external sharing blocked on the Restricted Sheet; Drive audit log reviewed each season.
- **Access logging**: every Emergency card view and restricted export writes an Audit row (who, which student, when). Guardians can ask who viewed their child's card.
- **Secrets**: API tokens in Script Properties; rotated when an admin leaves.
- **Retention**: restricted data deleted 90 days after a student leaves or graduates; trip packets expire 48 hours after the trip; attendance and orders archived by season and kept for financial records as the treasurer requires.
- **Consent and transparency**: registration includes a plain-language data notice (what we collect, who sees it, how long we keep it). Families can view and correct their own data anytime from the profile page.
- **Nonprofit responsibility**: as an independent nonprofit, the team is responsible for this data itself; the board adopts the data notice and retention policy and checks its insurance and any state privacy rules before go-live.

## Rollout plan and decisions

Ship the member manager, emergency cards and calendar before kickoff, add the request queues during build season, and leave sponsors, deeper automation and polish for the off-season.

&#91;embedded content: rollout · 4 phases, 3 gates\]

Each phase starts only when the previous gate is met; Phase 1 is the only one with a hard deadline, because registration data is needed on day one of the season.

### Phase 1 build checklist

- [ ] Create the service account and the "Team Manager" Shared Drive; add two admins
- [ ] Build the Master and Restricted Sheets with the tabs above and protected ranges
- [ ] Registration Form with prefill for returning families
- [ ] Web app shell: sign-in, role check, profile page, readiness board
- [ ] Emergency card view and printable PDF
- [ ] Team calendar, Groups, Site front page with calendar embed
- [ ] Runbooks for registration and emergency card access
- [ ] Pilot with 3 families and 2 mentors, then open to everyone

### Decisions

- **Accounts**: students get team2714.com Workspace accounts, created by the system at registration. Parents get no team account and sign in with the personal Google account listed on their household record.
- **Legal setup**: the team is an independent nonprofit, so no school district policy applies; the board owns the privacy and retention policy.
- **Workspace edition**: Google Workspace for Nonprofits (free). The Admin SDK is available to admins; AppSheet is not assumed, so the Apps Script web app is the front end.
- **Purchases**: every purchase is approved individually by a leadership member against the internal budget limits. Several people hold team cards; each order records which card holder placed it.
- **Onshape**: Education edition with minimal API access, so Onshape access is a generated checklist for a mentor, not automation.
- **Money**: families pay by Zelle into the team bank account, and the books are in QuickBooks. Dues status is tracked here; matching QuickBooks deposits to dues is a later phase.
- **Attendance rules**: travel and lettering thresholds come from the team handbook and are entered in config.
- **Admins**: all 5 members of the leadership group (leadership@) get the Admin role and Restricted Sheet access.
