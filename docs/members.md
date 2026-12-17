# Members runbook

## Import the roster (managers)

Use this once a season for students who applied through the team application form, or any time new rows come in.

1. Open the application responses sheet. Select everything, including the header row, and copy it. A CSV export also works.
2. In the web app, open **Import roster**, paste, and click **Preview**. Preview writes nothing. It shows how many students, guardians and families will be added, plus row-numbered warnings.
3. Click **Import**.

What it does:
- Creates a family (Households) per student. Siblings are grouped when they share a guardian email. Guardian emails become the family's sign-in emails, so guardians can sign in with those Google accounts.
- Creates student and guardian rows in People. The grad year comes from the current grade and the season. A senior in season 2027 graduates in 2027.
- Records each team2714.com email as an active Workspace account, and each Discord name as a Discord handle to link.
- Queues Provisioning requests: `create_user` for students with no team email, plus group adds for `group_students` and `group_parents` when those `_config` keys are set. A manager approves these.
- Writes emergency contacts (guardian names and phones) and dietary notes to the Restricted Sheet Emergency tab. Dietary notes go in `allergies`, which only managers and active chaperones can see.
- Stores short application answers on the student's People row: `school_district`, `subteam_interest` (for example "Programming (strong), Design (some)"), `leadership_interest` and `prior_robotics`. Mentors, managers and the family see these on the profile under "From the team application". The long essay answers stay in the application sheet.
- Sends no email.

It is safe to re-run: students whose team or personal email is already in People are not duplicated. Only their blank fields are filled in, never overwritten. Families still need to complete registration (consent, medical, insurance, handbook) themselves. The readiness board shows what is missing.

Imported 2026-12-13: 32 students, 58 guardians, 32 families.

Known data quirk: if a guardian email is the student's own email, that guardian gets no login. They stay an emergency contact, and the preview shows a warning.

## Grade and years on the team

People stores `grad_year` and `first_season` (the season the student joined). The app works out the grade (`12 - (grad_year - season)`) and years on the team (`season - first_season + 1`), so neither goes stale. Registration asks for both as plain choices ("10th grade (class of 2029)", "2nd season (joined 2026)"), plus school and school district. The application form has no years-on-team question, so imported students get it when their family completes registration.

## Roster table

**Roster** (mentors and managers) is a spreadsheet-style table of every active student, one value per cell: first and last name, preferred name, grade, class of, years on the team, school, district, subteam, subteam and leadership interest, prior robotics, shirt size, team email, student email and phone, Discord, GitHub, and each guardian's first name, last name, email and phone in their own columns. Tabs above the table pick which columns show (Team info, Guardians, Contact and accounts, Interests, All columns). Click any header to sort (click again to reverse; blanks always sort last). The search box matches every column; phone numbers match on digits, so 5125550000 finds (512) 555-0000. The top line counts shirt sizes for ordering. Medical, dietary and insurance details never appear here; they stay in the Restricted Sheet. In the Master Sheet the same data is already one value per cell: each student and each guardian is their own People row. Years shows "?" until the family completes registration.

## Fixing a family's record (managers)

Open the family's registration (`#register/H-0003`, or Edit registration from a student's profile) and change what is wrong, such as a guardian's email so it matches their Google account. **Save changes only** saves names, emails, phones, address and student details without the required fields or agreements. It never blanks a field (an empty box keeps what is on file), sends no email, and does not count as this season's registration. A changed guardian email replaces the old one in the household's sign-in list, so the parent signs in with the new address. New students still need Submit. For anything else, edit the People or Households row in the Master Sheet.

## Registration settings

Set these on the Settings page (they live in `_config`, not in this repo):

| Setting | Shown where |
| --- | --- |
| `handbook_url` | "We have read the team handbook" link |
| `first_join_url` | FIRST dashboard section: the "Join Team 2714" button, and the confirmation email |
| `zelle_tag` | Dues section and the confirmation email |
| `paypal_email` | PayPal account email for dues. When set, the Dues section, the confirmation email and the profile checklist offer PayPal, with a Pay with PayPal button (the profile one fills in what is owed). Blank = no PayPal |
| `discord_channel_welcome` | Where Connect Discord posts a welcome for someone it adds to the server |

The FIRST dashboard checkbox is the family's word only. It sets the student's `first_dashboard` account to active ("family confirmed"); unchecked it stays invited. A manager still marks FIRST consent on the Records page from the dashboard itself.

Guardians can enter a Discord username at registration, and both students and parents get **Connect Discord** on their profile.
