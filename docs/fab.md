# Fab queue runbook

Page: **Fab queue** in the team app. Data: FabJobs, Projects, Machines, StatusHistory tabs; trained operators in People `trained_machines`.

## Setup (mentors)
1. **Machines** tab: "Add a machine" starts from a preset (Bambu X1 Carbon, Bambu H2D, CNC router, Fiber laser, CO2 laser Thunder Nova 63) or "Something else". Asking for several numbers them: Bambu X1 Carbon 1, 2, 3.
   - **Kind** sets the process jobs use: 3D print, CNC router, Fiber laser, CO2 laser. Other machines type their own (Lathe).
   - **Materials**, one per line, with an optional max thickness and "sign-off": `Aluminum, 1/4 in` or `Aluminum, sign-off`. Sign-off means a mentor approves each job in that material before anyone can claim it (router aluminum).
   - Lasers refuse PVC, vinyl and polycarbonate in their list.
   - **Biggest part** and **Notes** show on the machine card and help people pick.
2. "Add operator" on each machine. Only trained people can claim that machine's jobs.
3. Projects: leads add them at the bottom of New parts. Miscellaneous is built in and is the default.
4. #fab posts need `_config` `discord_channel_fab` set to a channel ID (and `discord_posting` on). While it is blank the board works and nothing is posted.

## New parts
Pick **3D print** or **Cut**, then fill in one row per part (or **Paste from a spreadsheet**: rows of name, quantity, part number, link, with or without a header; an Onshape BOM export works).
- Required per part: name, quantity, and an Onshape link or a link to the files (STL, 3MF, DXF, STEP).
- 3D print: material (PLA+ by default, TPU, or Other typed in) and **What is it for?**: Structural, Low force, Fit check or prototype, Flexible (TPU picks Flexible). The team's slicer profiles use these names. Color is optional.
- Cut: the machine, a material from its list, and the thickness (checked against the material's max, like 1/4 in aluminum on the fiber laser).
- More: project, due date, priority, notes, batch name.
- Blocks: no file, no real material, a material the machine does not take, too thick, already on the board (same part number). Warns only: workspace link instead of a saved version, no part number.
- Two or more parts become one **batch**: a single card on the board with "9 of 14 done" that opens to its parts. Nothing is saved until every row passes.

## Queue order for a machine
Mentor-positioned jobs first ("Set queue" on the job card), then jobs assigned to the machine, then process-queue jobs ("any machine"), each oldest release first then due date. A machine that is down shows no queue and cannot take jobs.

## Moves
- **Many at once:** tick cards, or the box on a batch card, and use the bar at the top: Claim (all on one machine, such as one printer plate), Send to review, Unclaim, Accept (one bin) or Send back (one reason). Parts that cannot move are listed and the rest go through.
- **Update count** on a job in progress records how many are made ("6 of 20").
- **Sign off** (mentors) on a job in a sign-off material lets it be claimed.
- **Claim** (backlog to in progress): trained operator, one claimant. A lead can claim for someone else at a shared station.
- **Unclaim** returns it to backlog. **Send to review** sends it to review.
- **Accept** (leads and mentors) needs the bin location. **Send back** needs a reason the designer sees; it returns to in progress (or backlog if nobody was running it).
- Every move writes StatusHistory. Job `fabNotifications` (every 15 minutes) posts moves to #fab, mentioning the designer, and posts when a machine goes down or comes back.

## Station view
`#fab/station/<machine id>` (links on every fab page) shows that machine's running job and next job with material, qty, notes, how-to link, and big Claim and Done buttons. Leave it open on the shop tablet next to the machine.

## Metrics (mentors)
Release-to-done time and send-back rate by process, parts done per week. No per-student rankings.

## If the app is down
Edit FabJobs directly: `status` is backlog, in_progress, review or done. Add a StatusHistory row by hand if you want the move posted.
