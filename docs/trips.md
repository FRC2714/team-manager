# Travel and trip packets runbook

Page: **Travel** (managers edit, mentors look). Data: Trips and TripPeople tabs. Packets: Trip packets folder in the Shared Drive.

## Plan a trip
1. **New trip**: name, first day, last day.
2. Tick the students who are going, or use "Add everyone who is ready". The last column shows what each student still needs: registration items, travel consent, and attendance below `travel_attendance_threshold` (Settings, like `70%`; blank means it is not checked). These are warnings. A manager decides.
3. Add chaperones. Only adults with current screening are offered. Being on the trip lets them open emergency cards during the trip days.

## The emergency packet
A PDF with every traveling student's emergency card. It holds medical and insurance details.
- Job `tripPacket` (hourly) builds it 3 days before the first day, if the trip has at least one student and one screened chaperone. "Build now" makes it early.
- It is shared by name with that trip's chaperones only. They get an email with a link, never the file or any details. They must open it with the Google account on their record.
- If the roster changes, or a chaperone's screening lapses, it is built again and the old one is removed. Taking anyone off the trip removes the packet right away; the new one comes within the hour.
- 48 hours after the last day, sharing is removed and the file goes to the trash.
- Every build writes one AccessLog row per student.
- A chaperone can still print or photograph a page. Ask them to destroy copies after the trip.

**"Could not share the packet with..."** means that address is not a Google account, or Google Admin blocks sharing outside the domain. Those chaperones can use Emergency cards in the app during the trip.

## If the app is down
Print cards from the Restricted Sheet Emergency and Insurance tabs, hand them to the chaperones, and destroy them after the trip. If a packet is still shared after a trip, delete it from the Trip packets folder.
