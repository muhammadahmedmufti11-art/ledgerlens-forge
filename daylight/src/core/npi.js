// NPI checks. The check digit is a Luhn digit over the prefix 80840 + the first nine digits
// (CMS, "Requirements for NPI check digit"). Catching a typo here stops a payment being
// reported against the wrong clinician, which they would then dispute.

export function isValidNpi(npi) {
  const s = String(npi || '').replace(/\D/g, '');
  if (!/^[12]\d{9}$/.test(s)) return false;
  let sum = 24; // constant for the 80840 prefix
  const base = s.slice(0, 9);
  for (let i = 0; i < 9; i++) {
    let d = Number(base[8 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10 === Number(s[9]);
}

// Covered recipients under the Sunshine Act (42 CFR 403.902). "Physician" there means doctors
// of medicine or osteopathy, dentists, podiatrists, optometrists and chiropractors; since
// program year 2021 PAs, NPs, CNSs, CRNAs, anesthesiologist assistants and certified nurse
// midwives are covered too. Matched by NUCC taxonomy code prefix.
const COVERED = [
  { prefix: '20', type: 'Physician', label: 'Doctor of medicine or osteopathy' },
  { prefix: '1223', type: 'Physician', label: 'Dentist' },
  { prefix: '213E', type: 'Physician', label: 'Podiatrist' },
  { prefix: '152W', type: 'Physician', label: 'Optometrist' },
  { prefix: '111N', type: 'Physician', label: 'Chiropractor' },
  { prefix: '363A', type: 'Physician Assistant', label: 'Physician assistant' },
  { prefix: '363L', type: 'Nurse Practitioner', label: 'Nurse practitioner' },
  { prefix: '364S', type: 'Clinical Nurse Specialist', label: 'Clinical nurse specialist' },
  { prefix: '3675', type: 'Certified Registered Nurse Anesthetist', label: 'CRNA' },
  { prefix: '367H', type: 'Anesthesiologist Assistant', label: 'Anesthesiologist assistant' },
  { prefix: '367A', type: 'Certified Nurse-Midwife', label: 'Certified nurse midwife' },
];

export function coveredTypeForTaxonomy(code) {
  const c = String(code || '').toUpperCase();
  return COVERED.find((x) => c.startsWith(x.prefix)) || null;
}

/**
 * Turns an NPPES API v2.1 result into the facts a compliance check needs.
 * @param {object} json NPPES response body
 * @param {string} npi the NPI that was looked up
 */
export function parseNppes(json, npi) {
  const r = json?.results?.[0];
  if (!r) return { npi: String(npi), found: false };
  const basic = r.basic || {};
  const taxes = Array.isArray(r.taxonomies) ? r.taxonomies : [];
  const primary = taxes.find((t) => t.primary) || taxes[0] || {};
  const covered = coveredTypeForTaxonomy(primary.code);
  const licenseStates = [...new Set(taxes.map((t) => String(t.state || '').toUpperCase()).filter(Boolean))];
  const practice = (r.addresses || []).find((a) => a.address_purpose === 'LOCATION') || (r.addresses || [])[0] || {};
  const isOrg = r.enumeration_type === 'NPI-2';
  const name = isOrg
    ? basic.organization_name || ''
    : [basic.first_name, basic.middle_name, basic.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return {
    npi: String(r.number || npi),
    found: true,
    organization: isOrg,
    name: titleCase(name),
    firstName: titleCase(basic.first_name || ''),
    lastName: titleCase(basic.last_name || ''),
    credential: basic.credential || '',
    active: String(basic.status || 'A').toUpperCase() === 'A',
    taxonomyCode: primary.code || '',
    specialty: primary.desc || '',
    licenseStates,
    practiceState: String(practice.state || '').toUpperCase(),
    practiceCity: titleCase(practice.city || ''),
    practiceAddress: titleCase(practice.address_1 || ''),
    practiceZip: String(practice.postal_code || '').slice(0, 5),
    coveredType: covered ? covered.type : null,
    coveredLabel: covered ? covered.label : null,
  };
}

function titleCase(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/** Loose name match: last name must match, first name or initial must match if both given. */
export function namesMatch(claimed, hcp) {
  if (!claimed || !hcp?.found) return null;
  const words = String(claimed)
    .toLowerCase()
    .replace(/\b(dr|doctor|md|do|np|pa|dds|dmd|phd|mr|ms|mrs)\b\.?/g, ' ')
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return null;
  const last = (hcp.lastName || '').toLowerCase();
  const first = (hcp.firstName || '').toLowerCase();
  if (!words.includes(last)) return false;
  const others = words.filter((w) => w !== last);
  if (!others.length || !first) return true;
  return others.some((w) => w === first || (w.length === 1 && first.startsWith(w)));
}
