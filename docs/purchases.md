# Purchases runbook

Page: **Purchases** in the team app (students, leads, mentors, managers). Data: Purchases, Budget and Reimbursements tabs in the Master Sheet.

## Flow
1. Anyone on the roster submits a request: item, why, vendor, link, part number, qty, price, shipping, budget line, priority, need-by, subteam. The app warns when the same part number is already on an open request.
2. A lead or mentor can mark it "lead reviewed" (optional).
3. A manager approves or rejects it (a reason is required for a rejection, and the requester sees it). Approve shows a warning when it would take the line past 80 percent or over budget.
4. Approved items show under **Ordering day**, grouped by vendor. "Add to cart" marks what is going into this week's order.
5. Whoever placed the order clicks **Mark ordered**: order number, date, card holder, actual total, tracking. Tick "Paid with a personal card" to add it to reimbursements.
6. Anyone on the roster marks it received when it arrives, and can add it to Inventory in the same step (`docs/inventory.md`).
7. A manager uploads the receipt (JPG, PNG or PDF, saved to the Receipts folder in the Shared Drive). That closes the request.

The requester gets an email when their request is approved, rejected or ordered.

## Budget
- Managers type the allocation for each line in the Budget table (season from `_config` season). Lines come from `_config` `budget_lines`; vendors from `purchase_vendors`.
- Committed = approved, in cart or ordered. Spent = received or closed. Rows turn yellow at 80 percent and red when over.
- Seasons run July 1 to June 30 and are counted by the date the request was submitted.

## Daily follow-up
Job `purchaseFollowUp` runs daily at about 8:00 and emails managers when a request has waited more than 2 days for approval or was ordered more than 10 days ago and is not marked received. No email when there is nothing to report.

## Treasurer export
"Email season CSV" (managers) emails the CSV to the manager who clicked it. "Email season PDF" sends totals per budget line and every request. Neither is posted anywhere.

## If the app is down
Work in the Purchases tab directly: add a row with the next R- number and status `submitted`; managers change `status`, `approver_id`, `order_number` and so on by hand.
