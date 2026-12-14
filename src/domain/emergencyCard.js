// Emergency card (CLAUDE.md section 9): one page per student from the Restricted Sheet with tap-to-call numbers.
// Pure: the server loads the rows, checks access, writes the AccessLog row, and sends this model to the page.

// Digits for a tel: link, keeping a leading +. US 10-digit numbers get +1.
function telHref(phone) {
  var s = String(phone || '').trim();
  if (!s) return '';
  var d = s.replace(/\D/g, '');
  if (s.charAt(0) === '+') return 'tel:+' + d;
  if (d.length === 10) return 'tel:+1' + d;
  if (d.length === 11 && d.charAt(0) === '1') return 'tel:+' + d;
  return d.length >= 7 ? 'tel:' + d : '';
}

function ecStr_(v) { return String(v == null ? '' : v).trim(); }
function ecYes_(v) { return v === true || /^(true|yes|y|1)$/i.test(ecStr_(v)); }

// student: People row. guardians: People rows. emergency/insurance: Restricted rows or null.
// consent: this season's Consent row or null. now: Date.
function emergencyCard(student, guardians, emergency, insurance, consent, season, now) {
  var e = emergency || {}, ins = insurance || null, c = consent || null;
  var contacts = [];
  [1, 2].forEach(function (n) {
    var name = ecStr_(e['contact' + n + '_name']), phone = ecStr_(e['contact' + n + '_phone']);
    if (name || phone) contacts.push({ name: name, relation: ecStr_(e['contact' + n + '_relation']), phone: phone, tel: telHref(phone) });
  });
  // Guardians not already listed as a contact (by phone) are added so every number is on the card.
  (guardians || []).forEach(function (g) {
    var phone = ecStr_(g.phone);
    var digits = phone.replace(/\D/g, '');
    var dup = contacts.some(function (x) { return digits && x.phone.replace(/\D/g, '') === digits; });
    if (!dup && (phone || g.first)) contacts.push({ name: (ecStr_(g.first) + ' ' + ecStr_(g.last)).trim(), relation: 'Guardian', phone: phone, tel: telHref(phone) });
  });

  // Compare calendar dates in team time. A plain "2027-08-01" is already a date, not a UTC instant.
  var expires = '';
  if (c && c.expires_on) {
    var raw = c.expires_on;
    if (/^\d{4}-\d{2}-\d{2}$/.test(ecStr_(raw))) expires = ecStr_(raw);
    else { var d = new Date(raw); if (!isNaN(d)) expires = ymdOf(d, 'America/Chicago'); }
  }
  var consentOk = !!c && ecYes_(c.medical_authorization) && (!expires || expires >= ymdOf(now, 'America/Chicago'));
  var warnings = [];
  if (!emergency) warnings.push('No emergency and medical form on file.');
  if (!contacts.some(function (x) { return x.tel; })) warnings.push('No working phone number on file.');
  if (!c) warnings.push('No signed medical consent for the ' + season + ' season.');
  else if (!consentOk) warnings.push('Medical consent is not valid (not authorized or expired).');
  if (!ins) warnings.push('No insurance on file.');

  return {
    person_id: student.person_id,
    name: ((ecStr_(student.preferred_name) || ecStr_(student.first)) + ' ' + ecStr_(student.last)).trim(),
    legal_name: (ecStr_(student.first) + ' ' + ecStr_(student.last)).trim(),
    grad_year: student.grad_year || '', photo_url: ecStr_(student.photo_url),
    contacts: contacts,
    medical: {
      allergies: ecStr_(e.allergies) || 'Not provided', medications: ecStr_(e.medications) || 'Not provided',
      conditions: ecStr_(e.conditions) || 'Not provided', physician: ecStr_(e.physician), preferred_hospital: ecStr_(e.preferred_hospital)
    },
    insurance: ins ? { carrier: ecStr_(ins.carrier), policy_holder: ecStr_(ins.policy_holder), member_id: ecStr_(ins.member_id),
      group_number: ecStr_(ins.group_number), has_card_photo: !!(ecStr_(ins.card_front_link) || ecStr_(ins.card_back_link)) } : null,
    consent: c ? { medical_authorization: ecYes_(c.medical_authorization), travel_consent: ecYes_(c.travel_consent),
      guardian_name: ecStr_(c.guardian_name), expires_on: expires, valid: consentOk } : null,
    warnings: warnings
  };
}

if (typeof module !== 'undefined') module.exports = { telHref, emergencyCard };
