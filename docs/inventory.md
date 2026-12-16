# Inventory and pit runbook

Code: `src/server/inventory.js`, rules in `src/domain/inventoryRules.js`, page in `src/client/view-inventory.html`.

## Inventory
Page: **Inventory** (students and staff). Data: Inventory tab. It covers everything in the shop, not only consumables.
- **Counts:** anyone taps **+** or **-** on a row. The number changes at once and saves in the background; if the save fails it goes back and an error shows. For a big change, tap the number, type how many, then **Add** or **Take**. Counts never go below zero.
- Counts are saved as a change (+3, -1), never as a new total, and under the script lock, so two people changing the same item at once both count. An item edit never touches the count.
- **Add an item** (leads, mentors, managers): only the name and how many. Bin, part number, vendor, reorder point and cost are filled in later with **Edit** on the row. Mentors and managers can remove items.
- **Paste a list** (leads, mentors, managers): rows of name, how many, bin, separated by tabs (copied from a spreadsheet) or commas. A header row is optional; with one, columns can be in any order and a "Part number" column is read too. **Check the list** shows what will happen before anything is saved: new items, items whose count goes up, and lines skipped (no name, or the quantity is not a whole number). An item you already have, matched by part number or by name (capital letters ignored), gets the quantity added instead of a second row. Repeats in the paste add up. Up to 500 rows at a time.
- **Low** means the count is at or below the reorder point. Items with no reorder point are never low.
- **Running low** on a row starts a purchase request for it: the Purchases page opens with the item, part number, vendor and a quantity filled in (enough to get back to twice the reorder point, or 1 if there is none). It is passed in `sessionStorage.purPrefill`; the Purchases page reads and clears it.
- When an order is marked received on Purchases, tick "Add it to inventory". An item with the same part number (or name, if there is no part number) gets the count added; otherwise a new item is made.

## Pit
Page: **Pit** (students and staff). Built for a phone or the shop tablet. Data: Batteries, BatteryLog and PitLog tabs.
- **Report an issue:** type what is wrong and tap **Report**. The match number is optional; the box starts with the last match number used on that device.
- **Fixed:** one tap. The note on what you did is optional.
- **Batteries:** each battery is a tile colored by where it is: green charged, yellow charging, blue in the robot, red used in a match (needs a charge), gray not logged yet, struck through retired. Tap one for big buttons: **Charging**, **Charged**, **In the robot**, **Used in match** (with the match number, editable), and **Retire** (leads and staff only). Volts and internal resistance are under **Add a reading**; they are saved with the next button you tap, or on their own with **Save reading**.
- Leads and staff add batteries and mark them practice only, or bring a retired one back, with **Edit**.

### BatteryLog actions
| action | Button | Notes |
| --- | --- | --- |
| charging | Charging | |
| ready | Charged | |
| in_robot | In the robot | |
| used | Used in match | `match` holds the match number |
| retired | Retire | Also sets the battery's status to retired |
| tested | Save reading | Volts or resistance only; does not change the tile color |
| charged | (none) | Old name for charging, in rows logged before December 2026 |

## If the app is down
Use paper or the tabs. New rows need the next ID in column A.
