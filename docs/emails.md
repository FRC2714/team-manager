# Emails

Every email the system sends uses one layout: a dark 2714 header, a title, short sections, one orange button into the web app, and a footer. Each one also carries a plain-text copy for mail apps that want it.

- Layout: `src/domain/emailTemplate.js` (`renderEmail`, tested in `test/emailTemplate.test.js`).
- Sending: `mail_send_(to, subject, spec, attachments)` in `src/server/mail.js`. Do not call `MailApp.sendEmail` anywhere else.
- Sender name: families see "BBQ Robotics (FRC 2714)", staff mail shows "2714 Team Manager". Mail still comes from manager@, so the footer points people to contact@team2714.com instead of asking them to reply.

## Writing a new email

```js
mail_send_(to, 'Subject line', {
  audience: 'family',            // or 'staff'
  title: 'Short heading',
  intro: 'One or two sentences.',
  blocks: [
    { heading: 'Still to do', groups: [{ name: 'Maya Rodriguez', items: ['FIRST consent'] }] },
    { heading: 'Details', rows: [['Item', 'NEO Vortex'], ['Total', '$199.96']] },
    { callout: 'The one thing to notice.', tone: 'warn' }   // warn, info, ok, bad
  ],
  button: { label: 'Open purchases', path: '#purchases' }   // or { url } for an outside link
});
```

Other block types: `{ text }`, `{ list: [...] }`, `{ events: [{ when, title, place }] }`. Keep it short: a title, one sentence, the list, one button.

Never put restricted data (medical, insurance, consent details) in an email. The trip packet email carries only the link to the shared file.

## Previewing

```
node scripts/preview-emails.js
```

Writes the emails the real server code would send, with made-up data, to `email-preview/` (gitignored). Open `email-preview/index.html`. Nothing is sent.

## What gets sent

| Email | To | When |
| --- | --- | --- |
| Please register your family | New family | A manager invites them |
| Registration received | Family | They submit registration |
| Team account ready (how to sign in) | The student's personal address, guardians copied | When a manager runs a Create team account row on the Accounts queue, unless `account_welcome_emails` is off |
| Items still needed | Families with gaps | Monday 8:00, only when `readiness_emails` is on |
| Readiness summary | Managers | Monday 8:00 |
| Screening ends soon | That adult | Monday 8:00, within 30 days of expiry |
| Screenings to renew | Managers | Monday 8:00 |
| Reminder for tomorrow | Signed-up people and families | Daily 8:00 |
| Signups still open | Managers | Daily 8:00, events 3 days out |
| Weekly summary | parents@ | Sunday, only when `summary_email_parents` is on |
| Purchase approved / not approved / ordered | Requester | A manager acts on the request |
| Purchases need attention | Managers | Daily 8:00 |
| Exports (purchases CSV, reports) | The manager who asked | On request |
| Youth protection findings | Managers | Nightly sweep, new findings only |
| Private records to delete | Managers | Monday, past 90 days |
| Emergency packet | That trip's chaperones | 3 days before travel |
| Job failed | Admins | Any scheduled job fails |
