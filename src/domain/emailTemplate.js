// One layout for every email the system sends, so none of them is a wall of text.
// renderEmail(spec) returns { htmlBody, body }: the HTML version and a plain-text version for mail apps that want it.
// Pure: no Apps Script services. Everything from the caller is escaped.
//
// spec = {
//   audience: 'family' | 'staff'        family mail is signed by the team; staff mail says it came from Team Manager
//   title: 'Registration received',     big heading
//   intro: 'text' or ['paragraph', ...],
//   blocks: [                           in order, any mix of:
//     { heading, text }                 a paragraph
//     { heading, list: ['item', ...] }  bullets
//     { heading, groups: [{ name, items: [...], done: 'All done' }] }   one card per student, with bullets or a done line
//     { heading, rows: [['Label', 'value'], ...] }                       two-column details
//     { heading, events: [{ when, title, place, tag }] }                 a schedule
//     { callout: 'text', tone: 'warn' | 'info' | 'ok' }                  a tinted box for the one thing to notice
//   ],
//   button: { label, path: '#profile' } or { label, url },   path is added to appUrl; dropped when there is no URL
//   note: 'small text under the button',
//   appUrl: 'https://...'
// }

var EMAIL_COLORS = {
  coal: '#1c1917', accent: '#c2410c', accentLight: '#fb923c', fg: '#1c1917', muted: '#57534e', line: '#e7e5e4', bg: '#f5f5f4', panel: '#ffffff', sunk: '#fafaf9',
  warn: ['#92400e', '#fef3c7'], info: ['#1e40af', '#dbeafe'], ok: ['#166534', '#dcfce7'], bad: ['#b91c1c', '#fee2e2']
};
var EMAIL_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
var EMAIL_CONTACT = 'contact@team2714.com';

function emailEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Escaped text with bare http(s) links made clickable and line breaks kept.
function emailText_(s) {
  return emailEsc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)'"]/g, function (u) {
    return '<a href="' + u + '" style="color:' + EMAIL_COLORS.accent + ';word-break:break-all">' + u + '</a>';
  }).replace(/\n/g, '<br>');
}

function emailButtonUrl_(spec) {
  var b = spec.button;
  if (!b || !b.label) return '';
  if (b.url) return /^https?:\/\//.test(b.url) ? b.url : '';
  return spec.appUrl && /^https?:\/\//.test(spec.appUrl) ? spec.appUrl + (b.path || '') : '';
}

function emailParas_(intro) {
  return (Array.isArray(intro) ? intro : intro ? [intro] : []).filter(function (p) { return String(p).trim(); });
}

function emailBlockHtml_(b) {
  var C = EMAIL_COLORS, out = '';
  var p = 'margin:0 0 12px;font-size:15px;line-height:1.55;color:' + C.fg;
  if (b.heading) out += '<h2 style="margin:22px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:' + C.muted + ';font-weight:700">' + emailEsc(b.heading) + '</h2>';
  if (b.callout) {
    var tone = C[b.tone] || C.info;
    out += '<div style="margin:0 0 18px;padding:12px 14px;border-radius:8px;background:' + tone[1] + ';color:' + tone[0] + ';font-size:14px;line-height:1.5">' + emailText_(b.callout) + '</div>';
  }
  if (b.text) out += '<p style="' + p + '">' + emailText_(b.text) + '</p>';
  if (b.list && b.list.length) {
    out += '<ul style="margin:0 0 14px;padding:0 0 0 20px">' + b.list.map(function (i) {
      return '<li style="margin:0 0 6px;font-size:15px;line-height:1.5;color:' + C.fg + '">' + emailText_(i) + '</li>';
    }).join('') + '</ul>';
  }
  if (b.groups && b.groups.length) {
    out += b.groups.map(function (g) {
      var items = g.items || [];
      var inner = items.length
        ? '<ul style="margin:6px 0 0;padding:0 0 0 20px">' + items.map(function (i) { return '<li style="margin:0 0 4px;font-size:14px;line-height:1.45;color:' + C.fg + '">' + emailText_(i) + '</li>'; }).join('') + '</ul>'
        : '<div style="margin-top:4px;font-size:14px;color:' + C.ok[0] + '">&#10003; ' + emailEsc(g.done || 'All done') + '</div>';
      return '<div style="margin:0 0 10px;padding:12px 14px;border:1px solid ' + C.line + ';border-radius:8px;background:' + C.sunk + '">' +
        '<div style="font-size:15px;font-weight:700;color:' + C.fg + '">' + emailEsc(g.name) + '</div>' + inner + '</div>';
    }).join('');
  }
  if (b.rows && b.rows.length) {
    out += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 14px">' + b.rows.map(function (r) {
      return '<tr><td style="padding:7px 12px 7px 0;border-bottom:1px solid ' + C.line + ';font-size:14px;color:' + C.muted + ';vertical-align:top;white-space:nowrap">' + emailEsc(r[0]) +
        '</td><td style="padding:7px 0;border-bottom:1px solid ' + C.line + ';font-size:14px;color:' + C.fg + ';vertical-align:top">' + emailText_(r[1]) + '</td></tr>';
    }).join('') + '</table>';
  }
  if (b.events && b.events.length) {
    out += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 14px">' + b.events.map(function (e) {
      var tag = e.tag ? ' <span style="display:inline-block;padding:1px 7px;border-radius:10px;font-size:11px;font-weight:700;background:' + (C[e.tagTone] || C.warn)[1] + ';color:' + (C[e.tagTone] || C.warn)[0] + '">' + emailEsc(e.tag) + '</span>' : '';
      return '<tr><td style="padding:9px 0;border-bottom:1px solid ' + C.line + '">' +
        '<div style="font-size:13px;font-weight:700;color:' + C.accent + '">' + emailEsc(e.when) + '</div>' +
        '<div style="font-size:15px;color:' + C.fg + ';' + (e.struck ? 'text-decoration:line-through;color:' + C.muted : '') + '">' + emailEsc(e.title) + tag + '</div>' +
        (e.place ? '<div style="font-size:13px;color:' + C.muted + '">' + emailEsc(e.place) + '</div>' : '') + '</td></tr>';
    }).join('') + '</table>';
  }
  return out;
}

function emailBlockText_(b) {
  var out = [];
  if (b.heading) out.push(String(b.heading).toUpperCase());
  if (b.callout) out.push('>> ' + b.callout);
  if (b.text) out.push(b.text);
  (b.list || []).forEach(function (i) { out.push('- ' + i); });
  (b.groups || []).forEach(function (g) {
    out.push(g.name + ':' + ((g.items || []).length ? '' : ' ' + (g.done || 'All done')));
    (g.items || []).forEach(function (i) { out.push('  - ' + i); });
  });
  (b.rows || []).forEach(function (r) { out.push(r[0] + ': ' + r[1]); });
  (b.events || []).forEach(function (e) { out.push('- ' + e.when + ' · ' + e.title + (e.tag ? ' (' + e.tag + ')' : '') + (e.place ? ' · ' + e.place : '')); });
  return out.join('\n');
}

// '2027-02-01' -> 'Feb 1, 2027' for email text; anything else comes back unchanged.
function emailDate(ymd) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1];
}

function renderEmail(spec) {
  spec = spec || {};
  var C = EMAIL_COLORS, staff = spec.audience === 'staff';
  var paras = emailParas_(spec.intro), blocks = (spec.blocks || []).filter(Boolean), url = emailButtonUrl_(spec);
  var footer = staff
    ? 'Sent automatically by 2714 Team Manager.'
    : 'BBQ Robotics, FRC Team 2714. Questions? Email ' + EMAIL_CONTACT + '.';

  var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:' + C.bg + '">' +
    (spec.preheader ? '<div style="display:none;max-height:0;overflow:hidden">' + emailEsc(spec.preheader) + '</div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.bg + '"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:' + EMAIL_FONT + '">' +
    // Header bar
    '<tr><td style="background:' + C.coal + ';padding:16px 24px;border-radius:12px 12px 0 0">' +
    '<span style="font-family:\'Arial Narrow\',Arial,sans-serif;font-size:26px;font-weight:800;color:' + C.accentLight + ';letter-spacing:-.5px">2714</span>' +
    '<span style="font-size:14px;font-weight:600;color:#ffffff;padding-left:10px">' + (staff ? 'Team Manager' : 'BBQ Robotics') + '</span></td></tr>' +
    // Body
    '<tr><td style="background:' + C.panel + ';padding:26px 24px 10px;border-left:1px solid ' + C.line + ';border-right:1px solid ' + C.line + '">' +
    (spec.title ? '<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:' + C.fg + '">' + emailEsc(spec.title) + '</h1>' : '') +
    paras.map(function (t) { return '<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:' + C.fg + '">' + emailText_(t) + '</p>'; }).join('') +
    blocks.map(emailBlockHtml_).join('') +
    (url ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 8px"><tr><td style="border-radius:8px;background:' + C.accent + '">' +
      '<a href="' + emailEsc(url) + '" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px">' + emailEsc(spec.button.label) + '</a></td></tr></table>' : '') +
    (spec.note ? '<p style="margin:12px 0 8px;font-size:13px;line-height:1.5;color:' + C.muted + '">' + emailText_(spec.note) + '</p>' : '') +
    '<div style="height:14px"></div></td></tr>' +
    // Footer
    '<tr><td style="background:' + C.sunk + ';padding:14px 24px;border:1px solid ' + C.line + ';border-radius:0 0 12px 12px;font-size:12px;line-height:1.5;color:' + C.muted + '">' + emailEsc(footer) + '</td></tr>' +
    '</table></td></tr></table></body></html>';

  var text = [];
  if (spec.title) text.push(spec.title);
  paras.forEach(function (t) { text.push(t); });
  blocks.forEach(function (b) { var t = emailBlockText_(b); if (t) text.push(t); });
  if (url) text.push(spec.button.label + ': ' + url);
  if (spec.note) text.push(spec.note);
  text.push('--\n' + footer);
  return { htmlBody: html, body: text.join('\n\n') };
}

if (typeof module !== 'undefined') module.exports = { renderEmail, emailEsc, emailDate };
