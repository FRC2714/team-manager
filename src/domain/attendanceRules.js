// Attendance rules for Discord check-in posts (CLAUDE.md section 8).

// Strip variation selectors and skin tone modifiers so 👍🏽 and 👍 compare equal.
function normalizeEmoji(e) {
  return String(e || '').replace(/[︎️]/g, '').replace(/\uD83C[\uDFFB-\uDFFF]/g, '');
}

function isThumbsUp(e) { return normalizeEmoji(e) === '👍'; }

// Clock category: clock faces U+1F550 to U+1F567, alarm clock, stopwatch, timer.
function isClockEmoji(e) {
  var n = normalizeEmoji(e);
  if (n === '⏰' || n === '⏱' || n === '⏲') return true;
  var cp = n.codePointAt(0);
  return n.length === 2 && cp >= 0x1F550 && cp <= 0x1F567;
}

// 👍 anywhere = attending; any other reaction without 👍 = not_attending; nothing = no_response.
function rsvpFromReactions(reactions) {
  var list = (reactions || []).filter(function (r) { return normalizeEmoji(r) !== ''; });
  if (list.length === 0) return 'no_response';
  return list.some(isThumbsUp) ? 'attending' : 'not_attending';
}

function hasClockReaction(reactions) { return (reactions || []).some(isClockEmoji); }

// One DM per person: clock reaction, no 👍, not nudged yet.
function shouldNudge(reactions, nudgedAt) {
  if (nudgedAt) return false;
  return hasClockReaction(reactions) && !(reactions || []).some(isThumbsUp);
}

// Web and Discord RSVPs merge; most recent wins. Each is {rsvp, source, at: Date} or null.
function mergeRsvp(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return b.at.getTime() > a.at.getTime() ? b : a;
}

// When the check-in post closes.
// ev: {type: hourly|all_day|multi_day_child, start: Date, end: Date, date: 'YYYY-MM-DD' (all-day kinds)}
// Timed events: midnight after the start day, or lateTime (default 10:00) on the end day if the
// event ends at or after that midnight. All-day kinds: midnight after the day.
function cutoffAt(ev, lateTime, tz) {
  tz = tz || TEAM_TZ;
  lateTime = lateTime || '10:00';
  if (ev.type === 'all_day' || ev.type === 'multi_day_child') {
    return atTime(ymdAddDays(ev.date, 1), '00:00', tz);
  }
  if (ev.type !== 'hourly') throw new Error('No cutoff for meeting type ' + ev.type);
  var midnight = atTime(ymdAddDays(ymdOf(ev.start, tz), 1), '00:00', tz);
  if (ev.end.getTime() < midnight.getTime()) return midnight;
  var endDay = ymdOf(ev.end, tz);
  var late = atTime(endDay, lateTime, tz);
  if (ev.end.getTime() <= late.getTime()) return late;
  return atTime(ymdAddDays(endDay, 1), '00:00', tz); // runs past the late time: wait for the next midnight
}

// Build attendance rows at cutoff.
// roster: [{person_id, discord_user_id}] (active students and mentors)
// people: [{person_id, discord_user_id}] (everyone, to match extra 👍 reactors)
// reactionsByUser: {discordUserId: [emoji, ...]}
// Returns {rows: [{person_id, rsvp, reactions, has_clock}], unmatched: [discordUserId], notLinked: [person_id]}
// If unmatched is non-empty the caller must not finalize.
function planAttendance(roster, people, reactionsByUser) {
  var byDiscord = {};
  people.forEach(function (p) { if (p.discord_user_id) byDiscord[String(p.discord_user_id)] = p; });
  var included = {}, rows = [], notLinked = [], unmatched = [];

  function add(p) {
    if (included[p.person_id]) return;
    included[p.person_id] = true;
    var r = p.discord_user_id ? (reactionsByUser[String(p.discord_user_id)] || []) : [];
    if (!p.discord_user_id) notLinked.push(p.person_id);
    rows.push({ person_id: p.person_id, rsvp: rsvpFromReactions(r), reactions: r.slice(), has_clock: hasClockReaction(r) });
  }

  roster.forEach(add);
  Object.keys(reactionsByUser).forEach(function (uid) {
    var p = byDiscord[uid];
    if (!p) { unmatched.push(uid); return; }
    add(p); // known people who reacted always get a row (👍 reactors join the roster)
  });
  return { rows: rows, unmatched: unmatched, notLinked: notLinked };
}

if (typeof module !== 'undefined') module.exports = { normalizeEmoji, isThumbsUp, isClockEmoji, rsvpFromReactions, hasClockReaction, shouldNudge, mergeRsvp, cutoffAt, planAttendance };
