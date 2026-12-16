# Purchases runbook

Page: **Purchases** in the team app (students, leads, mentors, managers). Data: Purchases, Budget and Reimbursements tabs in the Master Sheet.

## Flow
1. Anyone on the roster submits a request: a table of lines and one "why" for the whole list.
   - Each line needs a link or an item name, and a quantity. Price for one, part number and need-by are optional.
   - Vendor is read from the link (revrobotics.com is REV, andymark.com AndyMark, wcproducts.com WCP, mcmaster.com McMaster-Carr, digikey.com DigiKey, amazon.com, a.co and amzn.to Amazon, anything else Other). It can be changed. REV, AndyMark and WCP part numbers are read from the link when blank; a blank item name is made from the link.
   - Subteam starts as the requester's subteam. Budget line starts from the subteam (a line with the same name, Outreach for business or outreach style subteams, else Robot) and can be changed. Priority starts at "this week".
   - **Paste a list** fills the table: links one per line with an optional quantity (`2 https://...`, `https://... x2`), item names with a quantity (`4 Zip ties`), or rows copied from a spreadsheet or BOM (tab separated). With a header row the columns can be in any order (item or description, part number, qty, price or cost, link, vendor, need by); without one, each cell is guessed (links, prices, whole numbers, then text).
   - A line whose part number is already on an open request shows a warning under it; "Submit anyway" sends the list.
   - Each line is its own row in the Purchases tab. Lines from one submit share `group_id`, which is the first line's `req_id` (older rows have it blank and count as their own list). Up to 50 lines per request.
   - The Inventory page can open the form with lines filled in: it puts `purPrefill` (a JSON list of `{item, part_number, vendor, qty, link}`) in sessionStorage and opens `#purchases/new`.
2. A lead or mentor can mark a line "lead reviewed" (optional).
3. A manager approves or rejects. Every purchase needs a manager's approval; there is no dollar limit. A rejection needs a reason, and the requester sees it. Approve shows a warning when it would take the line past 80 percent or over budget.
   - Lists show with a header: "Approve list" approves every line still waiting. Tick lines (or the list header) and use the bar at the top: Approve, Reject (one reason for all), Add to cart, Mark ordered, Mark received. Lines that cannot take the action are skipped and the toast says so.
4. Approved items show under **Ordering day**, grouped by vendor. "Add to cart" marks what is going into this week's order.
5. Whoever placed the order clicks **Mark ordered** under the vendor (the ticked lines, or all of that vendor's lines when none are ticked): one order number, date, card holder, actual total and tracking for all of them. The total is split across the lines in proportion to their estimated totals (by quantity when none has a price), to the cent, so each budget line's spent amount adds up to what was charged. "Paid with a personal card" adds one reimbursement for the whole order; its `req_id` lists every line.
6. Anyone on the roster marks it received when it arrives. "Mark the whole order received" does every line with the same order number at once. "Add to inventory" starts ticked for lines whose part number or name is already in Inventory (`docs/inventory.md`).
7. A manager uploads the receipt (JPG, PNG or PDF, saved to the Receipts folder in the Shared Drive). One receipt closes every received line of that order.

The requester gets one email per action (approved, rejected or ordered) listing their lines.

## Budget
- Managers type the allocation for each line in the Budget table (season from `_config` season). Lines come from `_config` `budget_lines`; vendors from `purchase_vendors`.
- Committed = approved, in cart or ordered. Spent = received or closed. Rows turn yellow at 80 percent and red when over.
- Seasons run July 1 to June 30 and are counted by the date the request was submitted.

## Daily follow-up
Job `purchaseFollowUp` runs daily at about 8:00 and emails managers when a request has waited more than 2 days for approval or was ordered more than 10 days ago and is not marked received. No email when there is nothing to report.

## Treasurer export
"Email season CSV" (managers) emails the CSV to the manager who clicked it. "Email season PDF" sends totals per budget line and every request. Neither is posted anywhere.

## If the app is down
Work in the Purchases tab directly: add a row with the next R- number, the same number in `group_id`, and status `submitted`; managers change `status`, `approver_id`, `order_number` and so on by hand.

## Data changes
`group_id` was added at the end of the Purchases tab (December 2026). Run Repair on the Settings page once so the column exists; until then new lists still save, but their lines show as separate requests.
