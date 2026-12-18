// Fictional clinicians for the demo, shaped exactly like NPPES API v2.1 results.
// The app answers these NPIs from here and every other NPI from the live national registry,
// so the demo never puts a real clinician's name next to invented payments.
const DEMO_STREETS = { MA: '100 Demo Way', NJ: '200 Demo Way', VT: '300 Demo Way', MN: '400 Demo Way', CA: '500 Demo Way' };
const loc = (city, state) => [{ address_purpose: 'LOCATION', address_1: (DEMO_STREETS[state] || '900 Demo Way').toUpperCase(), city, state, postal_code: '00000', country_code: 'US' }];
const person = (number, first, last, credential, code, desc, state, city, extra = {}) => ({
  number,
  enumeration_type: 'NPI-1',
  basic: { first_name: first.toUpperCase(), last_name: last.toUpperCase(), credential, status: extra.status || 'A' },
  taxonomies: [{ code, desc, primary: true, state, license: 'DEMO-' + number.slice(-4) }, ...(extra.more || [])],
  addresses: loc(city, state),
});

export const DEMO_NPIS = {
  1900000013: person('1900000013', 'Maria', 'Lopez', 'MD', '207RC0000X', 'Internal Medicine, Cardiovascular Disease', 'MA', 'Boston'),
  1900000021: person('1900000021', 'Daniel', 'Okafor', 'MD', '207R00000X', 'Internal Medicine', 'NJ', 'Newark'),
  1900000039: person('1900000039', 'Priya', 'Raman', 'MD', '207RX0202X', 'Internal Medicine, Medical Oncology', 'VT', 'Burlington'),
  1900000047: person('1900000047', 'Jordan', 'Ellis', 'APRN, CNP', '363LF0000X', 'Nurse Practitioner, Family', 'MN', 'Minneapolis'),
  1900000054: person('1900000054', 'Samuel', 'Whitfield', 'MD', '207Q00000X', 'Family Medicine', 'TX', 'Austin'),
  1900000062: person('1900000062', 'Grace', 'Chen', 'MD', '2084N0400X', 'Psychiatry & Neurology, Neurology', 'NY', 'Rochester'),
  1900000070: person('1900000070', 'Alan', 'Brooks', 'RN', '163W00000X', 'Registered Nurse', 'OH', 'Columbus'),
  1900000088: person('1900000088', 'Helen', 'Novak', 'MD', '207RE0101X', 'Internal Medicine, Endocrinology, Diabetes & Metabolism', 'CA', 'San Diego', {
    status: 'D',
  }),
};

export function demoLookup(npi) {
  const r = DEMO_NPIS[String(npi)];
  return r ? { result_count: 1, results: [r], demo: true } : null;
}
