# Fab queue runbook

Page: **Fab queue** in the team app. Data: FabJobs, Projects, Machines, StatusHistory tabs; trained operators in People `trained_machines`.

## Setup (mentors)
1. **Machines** tab: "Add a machine" for each printer, router, laser and lathe. Processes is a comma list (for example `3D print` or `Laser`). Jobs are matched to machines by process name, so spell them the same way everywhere.
2. "Add trained operator" on each machine. Only trained people can claim that machine's jobs.
3. Projects: leads add them on the Release page. Miscellaneous is built in and cannot be removed.
4. #fab posts need `_config` `discord_channel_fab` set to a channel ID (and `discord_posting` on). While it is blank the board works and nothing is posted.

## Releasing a part
Release a part asks for an Onshape **version** link (with /v/ in it), part number, material, process, project, qty and optional machine, due date, files link and notes. Checks:
- Blocks: link is a workspace or missing, no part number, placeholder material (TBD, none), the part number already on the board, a laser job in a material not on `laser_approved_materials` (PVC, vinyl and other chlorinated plastics are always refused).
- Warns: no notes for the operator.

The Onshape API is not used yet (Education edition). Part number and material are typed by hand and review catches mistakes.

## Queue order for a machine
Mentor-positioned jobs first ("Queue on" a machine with a position), then jobs assigned to the machine, then process-queue jobs ("any machine"), each oldest release first then due date. A machine that is down shows no queue and cannot take jobs.

## Moves
- **Claim** (backlog to in progress): trained operator, one claimant. A lead can claim for someone else at a shared station.
- **Unclaim** returns it to backlog. **Done, to review** sends it to review.
- **Accept** (leads and mentors) needs the bin location. **Send back** needs a reason the designer sees; it returns to in progress (or backlog if nobody was running it).
- Every move writes StatusHistory. Job `fabNotifications` (every 15 minutes) posts moves to #fab, mentioning the designer, and posts when a machine goes down or comes back.

## Station view
`#fab/station/<machine id>` (links on every fab page) shows that machine's running job and next job with material, qty, notes, how-to link, and big Claim and Done buttons. Leave it open on the shop tablet next to the machine.

## Metrics (mentors)
Release-to-done time and send-back rate by process, parts done per week. No per-student rankings.

## If the app is down
Edit FabJobs directly: `status` is backlog, in_progress, review or done. Add a StatusHistory row by hand if you want the move posted.
