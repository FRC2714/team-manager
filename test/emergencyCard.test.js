const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./loadDomain')();

const NOW = new Date('2027-01-15T12:00:00Z');
const STU = { person_id: 'P-1', first: 'Ann', preferred_name: 'Annie', last: 'Lee', grad_year: 2029 };

test('telHref', () => {
  assert.equal(D.telHref('(512) 555-1234'), 'tel:+15125551234');
  assert.equal(D.telHref('1-512-555-1234'), 'tel:+15125551234');
  assert.equal(D.telHref('+44 20 7946 0958'), 'tel:+442079460958');
  assert.equal(D.telHref(''), '');
  assert.equal(D.telHref('12'), '');
});

test('full card: contacts, medical, insurance, valid consent, no warnings', () => {
  const card = D.emergencyCard(STU, [{ first: 'Pat', last: 'Lee', phone: '512-555-0000' }],
    { contact1_name: 'Pat Lee', contact1_relation: 'Mother', contact1_phone: '(512) 555-0000', allergies: 'Peanuts', physician: 'Dr. Kim' },
    { carrier: 'Aetna', member_id: 'X1', card_front_link: 'https://drive/x' },
    { medical_authorization: 'TRUE', travel_consent: true, expires_on: '2027-08-01', guardian_name: 'Pat Lee' }, 2027, NOW);
  assert.equal(card.name, 'Annie Lee'); assert.equal(card.legal_name, 'Ann Lee');
  assert.deepEqual(card.contacts, [{ name: 'Pat Lee', relation: 'Mother', phone: '(512) 555-0000', tel: 'tel:+15125550000' }]);
  assert.equal(card.medical.allergies, 'Peanuts'); assert.equal(card.medical.medications, 'Not provided');
  assert.equal(card.insurance.has_card_photo, true);
  assert.equal(card.consent.valid, true); assert.equal(card.consent.expires_on, '2027-08-01');
  assert.deepEqual(card.warnings, []);
});

test('missing pieces become warnings and guardians fill in contacts', () => {
  const card = D.emergencyCard(STU, [{ first: 'Sam', last: 'Lee', phone: '5125559999' }], null, null, null, 2027, NOW);
  assert.equal(card.contacts.length, 1); assert.equal(card.contacts[0].relation, 'Guardian');
  assert.deepEqual(card.warnings, ['No emergency and medical form on file.', 'No signed medical consent for the 2027 season.', 'No insurance on file.']);
});

test('expired or unauthorized consent is flagged', () => {
  const card = D.emergencyCard(STU, [], { contact1_phone: '5125550000' }, {}, { medical_authorization: true, expires_on: '2026-12-31' }, 2027, NOW);
  assert.equal(card.consent.valid, false);
  assert.ok(card.warnings.includes('Medical consent is not valid (not authorized or expired).'));
  const card2 = D.emergencyCard(STU, [], { contact1_phone: '5125550000' }, {}, { medical_authorization: 'FALSE' }, 2027, NOW);
  assert.equal(card2.consent.valid, false);
});
