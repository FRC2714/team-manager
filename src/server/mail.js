// Every email goes out through mail_send_, so they all share the layout in domain/emailTemplate.js
// (header bar, title, short sections, one button, footer) and carry a plain-text copy too.
// spec is the renderEmail spec (plus optional cc: [addresses]); appUrl is filled in here. Returns true when something was sent.
function mail_send_(to, subject, spec, attachments) {
  to = (Array.isArray(to) ? to : String(to || '').split(','))
    .map(function (x) { return String(x || '').trim(); })
    .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  if (!to.length) return false;
  spec = Object.assign({ appUrl: mem_appUrl_() }, spec || {});
  var r = renderEmail(spec);
  var msg = { to: to.join(','), subject: subject, body: r.body, htmlBody: r.htmlBody, name: spec.audience === 'staff' ? '2714 Team Manager' : 'BBQ Robotics (FRC 2714)' };
  if (spec.cc && spec.cc.length) msg.cc = spec.cc.join(',');
  if (attachments) msg.attachments = attachments;
  MailApp.sendEmail(msg);
  return true;
}
