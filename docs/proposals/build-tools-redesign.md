# Proposal: make the build tools quick to use

Covers the Fab queue, Purchases, Inventory and Pit pages. For review before anything is built. Nothing here is built yet.

## What is wrong today

| Page | Problem |
| --- | --- |
| Fab: Release a part | 12 fields. Onshape version link, part number and material are all required, and the material is free text. One part per form, so 20 printed parts means 20 forms. |
| Fab: machines | A machine is a name and a comma list of "processes". Nothing says what a machine can cut, how big, or in what. The laser material list is one config line shared by every laser. |
| Purchases | 12 fields, one item per request. Ordering 15 things from REV is 15 forms, 15 approvals, 15 "ordered" dialogs. |
| Inventory | A dialog for every count change. Adding an item asks for 7 fields. |
| Pit | Battery and issue logging go through dialogs with several fields, which is slow in the pit. |

## Ground rules for the redesign

1. **Ask only what the operator or buyer truly needs.** Everything else gets a default and can be filled in later by whoever acts on it.
2. **Bulk first.** Every request form takes many lines at once: a table you can type into, or paste rows from a spreadsheet or an Onshape BOM.
3. **Bulk actions for the people who process requests.** Tick many items, then approve, claim, order or receive them in one click.
4. **Pick, don't type.** Material, process and vendor come from lists, and each list shows only what fits the chosen machine.

---

## 1. Machine catalog

A real listing of the shop's machines, set up once by a lead, which every form reads from.

Each machine gets:
- **Name**
- **Kind:** 3D printer, CNC router, Fiber laser, CO2 laser, or Other
- **Materials it takes:** a list, each with an optional thickness range
- **Max part size**
- **Notes,** such as "Aluminum: ask a mentor first"
- **How-to link,** photo, location
- **Status:** up, in use, or down

This replaces the free-text "processes" field and the shared `laser_approved_materials` setting. PVC and other chlorinated plastics stay blocked on both lasers.

The first entries, from your list (gaps marked **?**):

| Machine | Kind | Materials | Max size | Notes |
| --- | --- | --- | --- | --- |
| CNC router | CNC router | Plywood, MDF, polycarbonate, aluminum | **?** | Aluminum is occasional; flag it for a mentor? |
| Fiber laser | Fiber laser | Steel, aluminum | 24 in x 24 in, thickness **?** | |
| CO2 laser | CO2 laser | Plywood, MDF, acrylic, MAX composite | bed **?** | "Plastic" means acrylic? Polycarbonate cuts badly on a CO2 laser, so it stays on the router. |
| 3D printers (how many, names **?**) | 3D printer | PLA+, TPU, Other (type it) | bed **?** | |

**The Machines tab** becomes a page of cards. Each card shows what the machine cuts, its size limit, who is trained on it, how many jobs are waiting, and its status. It's handy for new students and for the shop tablet.

## 2. Making parts (Fab queue)

### One simple form, two flavors

The form has a choice at the top: **3D print** or **Cut** (router or laser). Everything below it changes to fit.

**Required for every part:**
- Part name and quantity
- A file: an Onshape link, **or** a Drive link or upload (STL, 3MF, DXF, STEP)

**3D print adds:**
- **Material:** PLA+ (default), TPU, or Other (type it in)
- **What is it for?** (required, because it changes print time):
  - **Structural:** carries load, such as gussets, mounts or spacers under force. More walls and infill, slower.
  - **Low force:** brackets, covers, cable guides. Normal settings.
  - **Fit check / prototype:** throwaway or test fit. Fastest settings.
  - **Flexible:** TPU parts. Picked for you when the material is TPU.
- Color: optional, "any" by default

**Cut adds:**
- **Machine:** only the ones that can cut what you pick
- **Material and thickness:** a list from the machine catalog, such as "1/4 in polycarbonate" or "1/8 in aluminum"

**Optional, behind a "More" link:** project (Miscellaneous by default), due date, priority (Normal by default), notes for the operator.

**Checks, relaxed:**
- The Onshape link no longer has to be a saved version. A workspace link is a warning, not a block.
- Part number becomes a warning, not a block.
- Duplicates still warn.
- This changes CLAUDE.md section 10, which today makes these blocking. Your call.

### Bulk: "Add many parts"

- **A table, one part per row:** name, quantity, file link, plus material and use for prints. Settings shared by every row sit above it: project, due date, priority, default material and use.
- **Paste:** copy rows from a spreadsheet or an Onshape BOM export (name, quantity, part number) and the rows fill in.
- **It becomes a batch:** one batch (say "Intake v2, 14 parts") with one card on the board. The card shows progress ("9 of 14 done") and opens to its parts.

### Bulk on the board

- Tick parts or a whole batch, then **Claim**, **Move to review**, **Accept** (one bin for all) or **Send back**.
- **Partial counts:** "printed 6 of 20" without splitting the job.
- **Printer plates:** an operator can claim several small prints for one printer at once.

## 3. Ordering (Purchases)

### One request, many lines

- **Required per line:**
  - A link or an item name
  - Quantity
- **Filled in for you:**
  - Vendor, read from the link (REV, AndyMark, WCP, McMaster-Carr, DigiKey, Amazon)
  - Subteam, from your profile
  - Budget line, from the subteam (you can change it)
  - Priority: "this week"
- **Optional:**
  - Unit price ("if you know it")
  - Part number
  - Need-by date
  - One "why" for the whole list
- **Paste:** a list of links (one per line, with an optional quantity), or rows copied from a spreadsheet or BOM.
- Duplicate part warnings show inline on the line, not as a separate step.

Each line stays its own row in the Purchases tab, so budget math and receiving keep working. The lines share a **request group** id.

### Bulk for managers and card holders

- **Approve:** the whole list at once, or reject single lines with a reason.
- **Order:** the cart view is already grouped by vendor. Tick the lines and enter one order number, total, card holder and tracking for all of them.
- **Receive:** mark a whole order received in one tap from the shop tablet. "Add to inventory" is on by default for items that are already in inventory.

## 4. Inventory

- **Add an item:** only the name and how many. Bin, part number, reorder point and cost are optional and editable in the list.
- **Counts:** + and - buttons right on each row. Holding a button or typing a number covers big changes. No dialog.
- **Paste a list** to load many items at once (name, quantity, bin).
- **"Running low"** on a row adds it to your next order list.
- **Question:** do you want inventory for everything, or only consumables (filament, sheet stock, fasteners, electronics)? A narrower list is more likely to stay accurate.

## 5. Pit

- **Report an issue:** one box, "What's wrong?" Match number is optional and filled in from the last one used. Fixed takes one tap plus an optional note.
- **Batteries:** a grid of battery labels with color for status. Tap one for big buttons: Charging, Charged, In robot, Used in match N, Retire. Voltage and resistance are optional, behind "Add a reading".
- **Layout:** phone-first, big touch targets, works on the shop tablet.

---

## Data changes (small)

| Tab | Change |
| --- | --- |
| Machines | add `kind`, `materials` (JSON list with thickness), `max_size`, `notes`; `processes` kept for old rows |
| FabJobs | add `batch_id`, `print_use` (structural, low_force, prototype, flexible), `thickness`, `qty_done`; `material` comes from a list |
| Purchases | add `group_id`; `why` optional per line when the group has one |
| _config | `laser_approved_materials` retired; materials live on each machine |

Repair adds the columns. Old jobs and requests keep working.

## Suggested order

1. **Machine catalog + new fab form** (3D print and Cut, print use). The biggest everyday win.
2. **Bulk parts and batches** on the board.
3. **Order lists** plus bulk approve, order and receive.
4. **Inventory and Pit quick actions.**

Each step is its own pull request, tested and deployed on its own.

## Questions for you

1. **3D printers:**
   - How many, what to call them, and bed size?
   - Should "What is it for?" also set wall and infill numbers the operator sees, such as "Structural: 4 walls, 40% gyroid"? Or is the label enough?
2. **Sizes:**
   - CNC router bed size.
   - CO2 laser bed size and max thickness.
   - Fiber laser max thickness for steel and aluminum.
3. **Router aluminum:** anyone trained, or a mentor signs off first?
4. **CO2 laser plastics:** is "plastic" acrylic only?
5. **Onshape:** OK to accept a workspace link or a plain file (STL, DXF) instead of requiring a saved Onshape version and part number?
6. **Purchases:**
   - Is "why" needed on every line, or once per list?
   - Should orders over a dollar amount get extra steps?
7. **Inventory:** everything, or consumables only?
8. **Pit:** will the team use it at Fort Worth (March 18 to 20)? If not, it can wait until after steps 1 to 3.

---

## Decisions (Greg, 2026-12-16)

Build all four steps now. Each is its own pull request.

1. **3D printers:** several Bambu X1 Carbon (default size, 256 x 256 x 256 mm) and some Bambu H2D (350 x 320 x 325 mm). "What is it for?" shows the label only; the team will make slicer profiles named after the labels. Materials: PLA+ (default), TPU, Other (typed, rare).
2. **Sizes and materials:**
   - CNC router: 4 ft x 8 ft. Plywood, MDF, polycarbonate, HDPE; aluminum only after a mentor signs off on the job.
   - CO2 laser: Thunder Laser Nova 63, bed 900 x 600 mm (35.4 x 23.6 in). Mostly wood for prototyping and MAX composite (SRPP); some other plastics (polypropylene, HDPE, acetal); acrylic rarely. Never PVC, vinyl or polycarbonate.
   - Fiber laser: 24 in x 24 in; aluminum up to 0.25 in, steel up to 3/8 in.
3. **Router aluminum:** a mentor signs off on each aluminum job before it can be claimed.
4. **Onshape:** a workspace link or a plain file (STL, 3MF, DXF, STEP) is fine; saved version and part number become warnings.
5. **Purchases:** one "why" per list; no dollar threshold (every purchase is approved anyway).
6. **Inventory:** everything, not only consumables.
7. **Pit:** used at Fort Worth (March 18 to 20, 2027). Build the proposal now; packing lists and drawer maps come later.
