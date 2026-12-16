// Help needed: open meal, chaperone, volunteer and shop supervision spots, the Discord ask before an event,
// and the late-withdrawal rule (docs/signups.md). Pure. Rides are offered by drivers, so they are never "open".

var HELP_KINDS = ['meal', 'chaperone', 'volunteer', 'shop_supervision'];
var HELP_LATE_DAYS = 3; // withdrawing this close to the event tells the managers

// Open spots on one event from its Signups rows. Returns [{type, label, open}], meals first, then chaperones, volunteers, supervision.
function helpNeeds(slots) {
  var out = [], at = {};
  (slots || []).forEach(function (s) {
    if (HELP_KINDS.indexOf(s.slot_type) < 0) return;
    if (s.slot_type === 'meal' ? s.household_id : s.person_id) return;
    var label = s.slot_type === 'meal' ? mealLabel(s) : String(s.label || '').trim() || SLOT_LABELS[s.slot_type];
    var k = s.slot_type + '|' + label;
    if (!at[k]) { at[k] = { type: s.slot_type, label: label, open: 0, serves: Number(s.seats) || 0 }; out.push(at[k]); }
    at[k].open++;
  });
  return out.sort(function (a, b) { return HELP_KINDS.indexOf(a.type) - HELP_KINDS.indexOf(b.type); });
}

function helpNeedText(n) {
  if (n.type === 'meal') return mealText(n) + ': a family to bring it';
  return n.label + ': ' + n.open + (n.open === 1 ? ' spot' : ' spots') + (n.type === 'volunteer' ? '' : ' (adults with current Youth Protection screening)');
}

function helpLink(appUrl, eventId) { return appUrl ? appUrl + '#help/' + encodeURIComponent(eventId) : ''; }

// The Discord ask. needs: helpNeeds(). Covered events say thanks; cancelled ones are struck through.
function helpMessage(ev, timing, needs, appUrl, tz, cancelled) {
  var head = formatWhen(timing, tz) + (ev.location ? ' · ' + ev.location : ''), link = helpLink(appUrl, ev.event_id);
  var content;
  if (cancelled) content = '~~🙋 Help needed: ' + ev.title + '~~\nThis event is cancelled. Thank you to everyone who signed up.';
  else if (!needs.length) content = '✅ **Covered: ' + ev.title + '**\n' + head + '\nEvery spot is taken. Thank you!';
  else content = '🙋 **Help needed: ' + ev.title + '**\n' + head + '\n' + needs.map(function (n) { return '• ' + helpNeedText(n); }).join('\n') +
    (link ? '\nSign up in the team app: ' + link : '');
  return { content: content, allowed_mentions: { parse: [] } };
}

// What the Discord job does this run. items: [{event, start (ms), slots, post}], post: the event's help_post JSON or null.
// A new ask goes up once, daysBefore days or less before the start, between 8 am and 9 pm (hour: team time now).
// After that the post is edited whenever the open spots change, until the event starts. A failed post is retried
// at most 3 times, an hour apart. Returns [{event, action: 'post'|'edit', needs, shown, post, cancelled}].
function helpPostPlan(items, nowMs, hour, cfg) {
  var out = [], days = Number(cfg && cfg.daysBefore) || 2;
  items.forEach(function (it) {
    var ev = it.event, post = it.post || null;
    if (it.start <= nowMs) return;
    if (post && !post.message_id && ((post.tries || 0) >= 3 || nowMs - new Date(post.tried_at).getTime() < 3600000)) return;
    var live = post && post.message_id ? post : null;
    if (ev.status === 'cancelled') {
      if (live && live.shown !== 'cancelled') out.push({ event: ev, action: 'edit', needs: [], shown: 'cancelled', post: live, cancelled: true });
      return;
    }
    var needs = helpNeeds(it.slots), shown = JSON.stringify(needs);
    if (live) { if (live.shown !== shown) out.push({ event: ev, action: 'edit', needs: needs, shown: shown, post: live }); return; }
    if (needs.length && it.start - nowMs <= days * 86400000 && hour >= 8 && hour < 21) out.push({ event: ev, action: 'post', needs: needs, shown: shown, post: post });
  });
  return out;
}

// True when someone pulling out now leaves too little time to find a replacement.
function helpIsLate(startMs, nowMs) { return startMs > nowMs && startMs - nowMs < HELP_LATE_DAYS * 86400000; }

// Open spots this viewer could take in the next `days` days, from api_calendar's events (with multi-day `days`).
// Meals count only for families; other spots only when nothing blocks the viewer.
function helpOpenFor(events, nowMs, days, isFamily) {
  var n = 0, until = nowMs + days * 86400000;
  var count = function (e) {
    if (e.status === 'cancelled' || new Date(e.end).getTime() < nowMs || new Date(e.start).getTime() > until) return;
    if (e.meal && isFamily) (e.meal.spots || []).forEach(function (m) { if (!m.provider) n++; });
    (e.slots || []).forEach(function (s) { if (s.type !== 'ride' && !s.taken && !s.blocked) n++; });
  };
  (events || []).forEach(function (e) { count(e); (e.days || []).forEach(count); });
  return n;
}

if (typeof module !== 'undefined') module.exports = { HELP_KINDS, HELP_LATE_DAYS, helpNeeds, helpNeedText, helpLink, helpMessage, helpPostPlan, helpIsLate, helpOpenFor };
