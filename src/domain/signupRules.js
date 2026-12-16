// Signups other than meals: rides, chaperones, volunteers, shop supervision (CLAUDE.md section 8). Pure.
// One Signups row per slot. A ride is one row per car: person_id drives, riders is a comma list of person_ids.

var SLOT_LABELS = { chaperone: 'Chaperone', volunteer: 'Volunteer', shop_supervision: 'Shop supervision', ride: 'Ride' };

function slotIds_(s) { return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function slotName_(p) { return p ? ((String(p.preferred_name || '').trim() || p.first || '') + ' ' + (p.last || '')).trim() : ''; }
function isAdult(p) { return !!p && (p.type === 'mentor' || p.type === 'parent') && p.status === 'active'; }

// Why this person cannot take this slot, or ''. eventYmd: the day of the event.
function slotBlocked(type, person, eventYmd, now) {
  if (!person || person.status !== 'active') return 'You need a record on the team roster to sign up.';
  if (type === 'volunteer') return '';
  if (!isAdult(person)) return 'Only adults can sign up for this.';
  if (type === 'ride') return eventYmd && person.driver_verified_until && toYmd(person.driver_verified_until) >= eventYmd ? '' : 'A manager needs to confirm your license and insurance first.';
  if (!screeningCurrent(person, now)) return 'This needs a current Youth Protection screening.';
  return '';
}

// What one person sees of a slot. viewer: {person_id, person, staff, kids: {person_id: name}, now}.
// Rider names go only to staff and the driver.
function slotView(s, viewer, byId, eventYmd) {
  var mine = !!s.person_id && s.person_id === viewer.person_id;
  var out = { slot_id: s.slot_id, type: s.slot_type, label: s.label || SLOT_LABELS[s.slot_type] || s.slot_type, name: slotName_(byId[s.person_id]), taken: !!s.person_id, mine: mine,
    status: s.status || '', notes: s.notes || '', blocked: s.person_id ? '' : slotBlocked(s.slot_type, viewer.person, eventYmd, viewer.now), canRemove: !!viewer.staff || (s.slot_type === 'ride' && mine) };
  if (s.slot_type === 'ride') {
    var riders = slotIds_(s.riders);
    out.left = Math.max(0, (Number(s.seats) || 0) - riders.length);
    out.riders = viewer.staff || mine ? riders.map(function (id) { return slotName_(byId[id]); }) : [];
    out.kids = Object.keys(viewer.kids).map(function (id) { return { person_id: id, name: viewer.kids[id], riding: riders.indexOf(id) >= 0 }; });
  }
  return out;
}

// Put a rider in a car or take them out. others: the event's other ride rows. Returns {error} or {riders}.
function planRider(slot, others, personId, take) {
  var riders = slotIds_(slot.riders);
  if (!take) return { riders: riders.filter(function (x) { return x !== personId; }).join(', ') };
  if (riders.indexOf(personId) >= 0) return { riders: riders.join(', ') };
  if (riders.length >= (Number(slot.seats) || 0)) return { error: 'That car is full.' };
  if (others.some(function (o) { return slotIds_(o.riders).indexOf(personId) >= 0; })) return { error: 'They already have a seat in another car for this event.' };
  return { riders: riders.concat(personId).join(', ') };
}

// Meals: each [MEALS] day asks for one family per meal in _config meal_slots, like
// "Vegetarian meal: 20, Meat meal: 20" (label: how many people it feeds). Slots store the count in seats.
var MEAL_SLOTS_DEFAULT = 'Vegetarian meal: 20, Meat meal: 20';
function parseMealSlots(text) {
  var out = [], seen = {};
  String(text == null || String(text).trim() === '' ? MEAL_SLOTS_DEFAULT : text).split(',').forEach(function (part) {
    var m = /^\s*(.+?)\s*(?::\s*(\d+))?\s*$/.exec(part);
    if (!m || !m[1] || seen[m[1].toLowerCase()]) return;
    seen[m[1].toLowerCase()] = true;
    out.push({ label: m[1], serves: m[2] ? Number(m[2]) : 0 });
  });
  return out.length ? out : parseMealSlots(MEAL_SLOTS_DEFAULT);
}
function mealLabel(s) { return String(s && s.label || '').trim() || 'Team meal'; }
function mealText(s) { var n = Number(s && (s.serves != null ? s.serves : s.seats)) || 0; return mealLabel(s) + (n ? ' for ' + n : ''); }

// What an event's meal slots need so it asks for every configured meal once. Older single "Team meal"
// slots: an open one becomes the first missing meal; one a family took stays and covers it.
// Returns {add: [{label, serves}], relabel: [{slot_id, label, seats}]}.
function mealSlotPlan(eventSlots, wanted) {
  var have = {}, legacy = [];
  (eventSlots || []).forEach(function (s) {
    var l = String(s.label || '').trim();
    if (!l || l === 'Team meal') legacy.push(s); else have[l.toLowerCase()] = true;
  });
  var missing = wanted.filter(function (w) { return !have[w.label.toLowerCase()]; });
  var out = { add: [], relabel: [] };
  legacy.forEach(function (s) {
    var w = missing.shift();
    if (w && !s.household_id) out.relabel.push({ slot_id: s.slot_id, label: w.label, seats: w.serves });
  });
  out.add = missing;
  return out;
}

// Morning emails. days: {event_id: {title, when, ymd}} for events that are still on.
// Returns {people: {person_id: [line]}, households: {household_id: [line]}, open: [line]}.
// People hear the day before; managers hear about empty slots 3 days before.
function signupReminderPlan(slots, days, byId, todayYmd) {
  var out = { people: {}, households: {}, open: [] }, tomorrow = ymdAddDays(todayYmd, 1), openCount = {};
  var add = function (o, k, line) { if (k) (o[k] = o[k] || []).push(line); };
  slots.forEach(function (s) {
    var e = days[s.event_id]; if (!e) return;
    var meal = s.slot_type === 'meal', label = meal ? mealText(s) : s.label || SLOT_LABELS[s.slot_type] || s.slot_type, at = e.title + ', ' + e.when;
    var filled = meal ? s.household_id : s.person_id;
    if (filled && e.ymd === tomorrow) {
      if (meal) add(out.households, s.household_id, 'Bringing the ' + label.charAt(0).toLowerCase() + label.slice(1) + ': ' + at);
      else if (s.slot_type === 'ride') {
        var ids = slotIds_(s.riders);
        add(out.people, s.person_id, 'Driving to: ' + at + '. Riders: ' + (ids.map(function (id) { return slotName_(byId[id]); }).join(', ') || 'none yet'));
        ids.forEach(function (id) { add(out.households, (byId[id] || {}).household_id, slotName_(byId[id]) + ' rides with ' + slotName_(byId[s.person_id]) + ': ' + at); });
      } else add(out.people, s.person_id, label + (s.slot_type === 'chaperone' && s.status !== 'confirmed' ? ' (not confirmed by a manager yet)' : '') + ': ' + at);
    }
    if (!filled && e.ymd === ymdAddDays(todayYmd, 3)) { var k = label + ': ' + at; openCount[k] = (openCount[k] || 0) + 1; }
  });
  out.open = Object.keys(openCount).map(function (k) { return openCount[k] + ' open. ' + k; });
  return out;
}

// When each chaperone may open emergency cards: confirmed signups, plus trips a manager put them on.
// days: {event_id: {from, to}} in ms, for events that are on. trips: {trip_id: {from, to}}.
function chaperoneWindows(slots, days, tripPeople, trips) {
  var out = {};
  var add = function (pid, w) { if (pid && w) (out[pid] = out[pid] || []).push({ from: w.from, to: w.to }); };
  slots.forEach(function (s) { if (s.slot_type === 'chaperone' && s.status === 'confirmed') add(s.person_id, days[s.event_id]); });
  tripPeople.forEach(function (t) { if (t.role === 'chaperone') add(t.person_id, trips[t.trip_id]); });
  return out;
}

// The current or next window, joined with any that overlap it, or null.
function nextWindow(list, nowMs) {
  var l = (list || []).filter(function (w) { return w.to > nowMs; }).sort(function (a, b) { return a.from - b.from; });
  if (!l.length) return null;
  var w = { from: l[0].from, to: l[0].to };
  l.slice(1).forEach(function (x) { if (x.from <= w.to) w.to = Math.max(w.to, x.to); });
  return w;
}

if (typeof module !== 'undefined') module.exports = { MEAL_SLOTS_DEFAULT, parseMealSlots, mealLabel, mealText, mealSlotPlan, SLOT_LABELS, isAdult, slotBlocked, slotView, planRider, signupReminderPlan, chaperoneWindows, nextWindow };
