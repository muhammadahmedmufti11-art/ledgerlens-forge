import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidNpi, parseNppes, namesMatch, coveredTypeForTaxonomy } from '../src/core/npi.js';
import { classifyNature, NATURES } from '../src/core/nature.js';
import { thresholdsFor, cycleFor, phaseOn } from '../src/core/thresholds.js';
import { parseHcpPolicy, tierFor, mealLimitFor } from '../src/core/policy.js';
import { extractEngagement, extractLines, findDate } from '../src/core/extract.js';
import { ledgerFor, reportabilityImpact } from '../src/core/ledger.js';
import { checkStateRules } from '../src/core/statelaw.js';
import { evaluateEngagement, summarize, VERDICT } from '../src/core/review.js';
import { toOpenPaymentsRows, toCsv, CMS_COLUMNS } from '../src/core/export.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { demoLookup } from '../src/data/demo-registry.js';

const policy = parseHcpPolicy(DEFAULT_POLICY_PAGES[0]);
const hcp = (npi) => parseNppes(demoLookup(npi), npi);
const TODAY = new Date('2026-12-17T10:00:00Z');
const run = (text, records = [], h) => {
  const engagement = extractEngagement(text, { today: TODAY });
  const registry = Object.fromEntries((engagement.roster || []).filter((p) => p.npi).map((p) => [p.npi, hcp(p.npi)]));
  return evaluateEngagement({ engagement, hcp: h === undefined ? hcp(engagement.npi) : h, registry, records, policy, today: TODAY, requestKey: 'SUN-9' });
};
const status = (r, area) => r.checks.filter((c) => c.area.startsWith(area)).map((c) => c.status);

test('NPI check digit', () => {
  assert.ok(isValidNpi('1234567893'));
  assert.ok(isValidNpi('1900000013'));
  assert.ok(!isValidNpi('1234567890'));
  assert.ok(!isValidNpi('123456789'));
  assert.ok(!isValidNpi('3234567893'));
});

test('covered recipients by taxonomy', () => {
  assert.equal(coveredTypeForTaxonomy('207RC0000X').type, 'Physician');
  assert.equal(coveredTypeForTaxonomy('363LF0000X').type, 'Nurse Practitioner');
  assert.equal(coveredTypeForTaxonomy('1223G0001X').label, 'Dentist');
  assert.equal(coveredTypeForTaxonomy('163W00000X'), null);
});

test('parses an NPPES result', () => {
  const h = hcp('1900000013');
  assert.equal(h.name, 'Maria Lopez');
  assert.deepEqual(h.licenseStates, ['MA']);
  assert.equal(h.coveredType, 'Physician');
  assert.equal(parseNppes({ results: [] }, '1').found, false);
  assert.equal(namesMatch('Dr. Maria Lopez', h), true);
  assert.equal(namesMatch('Dr. M. Lopez', h), true);
  assert.equal(namesMatch('Dr. Mark Lopez', h), false);
  assert.equal(namesMatch('Dr. Maria Gomez', h), false);
});

test('classifies natures of payment', () => {
  assert.equal(NATURES.length, 18);
  const k = (s) => classifyNature(s).key;
  assert.equal(k('Honorarium $2,500 for speaker program'), 'speakerPromo');
  assert.equal(k('Faculty for the accredited CME symposium'), 'speakerCme');
  assert.equal(k('Advisory board fee'), 'consulting');
  assert.equal(k('dinner for 9 attendees'), 'food');
  assert.equal(k('flight to Boston'), 'travel');
  assert.equal(k('Celtics tickets'), 'entertainment');
  assert.equal(k('principal investigator site fee'), 'research');
  assert.equal(k('anatomical model for patient education'), 'patientItem');
  assert.equal(k('medical textbook'), 'education');
  assert.equal(k('loaner ultrasound evaluation unit for 6 months'), 'loan');
  assert.equal(classifyNature('$50 gift card').form, 'Cash or cash equivalent');
  assert.equal(classifyNature('lunch').form, 'In-kind items and services');
  assert.equal(k('something odd'), null);
});

test('thresholds and the yearly cycle', () => {
  assert.deepEqual([thresholdsFor(2026).small, thresholdsFor(2026).aggregate], [13.82, 138.13]);
  assert.equal(thresholdsFor(2030).published, false);
  const c = cycleFor(2026);
  assert.equal(c.submission.end, '2027-03-31');
  assert.equal(c.review.start, '2027-04-01');
  assert.equal(phaseOn(2026, new Date('2027-04-20')).phase, 'review');
  assert.equal(phaseOn(2026, TODAY).phase, 'collection');
});

test('reads the HCP policy page', () => {
  assert.equal(policy.rateCard.length, 4);
  assert.equal(policy.rateCard[1].hourly, 350);
  assert.equal(policy.meals.length, 4);
  assert.equal(policy.annualCap.amount, 25000);
  assert.ok(policy.annualCapExcludesResearch);
  assert.equal(policy.approvalOver.amount, 5000);
  assert.equal(policy.giftAnnualLimit.amount, 100);
  assert.equal(policy.giftsAllowed, false);
  assert.ok(policy.alcoholBanned && policy.entertainmentBanned && policy.needsAgreement);
  assert.equal(tierFor(policy, hcp('1900000013')).tier, 'Tier 2: Specialist');
  assert.equal(tierFor(policy, hcp('1900000054')).tier, 'Tier 3: Primary care');
  assert.equal(tierFor(policy, hcp('1900000047')).tier, 'Tier 4: Advanced practice');
  assert.equal(tierFor(policy, hcp('1900000054'), 'department chair').tier, 'Tier 1: National expert');
  assert.equal(mealLimitFor(policy, 'speaker program dinner').perPerson, 125);
  assert.equal(mealLimitFor(policy, 'in-office lunch').perPerson, 30);
  assert.deepEqual(policy.products.map((p) => p.name), ['Cardivex', 'Oncaril', 'Glucavant']);
  assert.equal(policy.products[0].area, 'cardiology');
});

test('splits one request into payment lines', () => {
  const lines = extractLines('Dr. Maria Lopez speaker program Feb 12 in Boston, MA. Honorarium $2,500 for 2 hours, dinner $1,080 for 9 attendees, flight $460.');
  assert.deepEqual(lines.map((l) => [l.natureKey, l.amount]), [['speakerPromo', 2500], ['food', 1080], ['travel', 460]]);
  assert.equal(lines[1].perPerson, 120);
  assert.equal(lines[0].hours, 2);
  assert.equal(findDate('on Feb 12', 2027), '2027-02-12');
  const e = extractEngagement('Dr. Maria Lopez (NPI 1900000013) Feb 12 speaker program, signed agreement attached, wine with dinner', { today: TODAY });
  assert.equal(e.npi, '1900000013');
  assert.equal(e.hcpName, 'Maria Lopez');
  assert.ok(e.flags.alcohol && e.flags.writtenAgreement && e.flags.presentation);
});

test('ledger: small payments become reportable once the year passes the aggregate', () => {
  const recs = [
    { id: 'SUN-1', npi: '1900000047', date: '2026-03-02', amount: 12.5, natureKey: 'food' },
    { id: 'SUN-2', npi: '1900000047', date: '2026-05-10', amount: 13.0, natureKey: 'food' },
    { id: 'SUN-3', npi: '1900000047', date: '2026-08-21', amount: 95, natureKey: 'education' },
    { id: 'X', npi: '1900000047', date: '2025-08-21', amount: 900, natureKey: 'consulting' },
  ];
  const l = ledgerFor(recs, '1900000047', 2026);
  assert.equal(l.total, 120.5);
  assert.equal(l.aggregateReached, false);
  assert.deepEqual(l.rows.map((r) => r.reportable), [false, false, true]);
  const imp = reportabilityImpact(recs, '1900000047', [{ date: '2026-12-01', amount: 21, natureKey: 'food' }], 2026);
  assert.ok(imp.crossesAggregate);
  assert.deepEqual(imp.flips.map((r) => r.id), ['SUN-1', 'SUN-2']);
});

test('state rules', () => {
  const vt = checkStateRules({ states: ['VT'], natureKey: 'food', amount: 22, perPersonMeal: 22 });
  assert.equal(vt[0].severity, 'block');
  const vtEd = checkStateRules({ states: ['VT'], natureKey: 'food', amount: 22, educationEvent: true });
  assert.ok(!vtEd.some((f) => f.severity === 'block'));
  const mn = checkStateRules({ states: ['MN'], natureKey: 'food', amount: 21, ytd: { gifts: 35 } });
  assert.equal(mn[0].severity, 'block');
  assert.ok(!checkStateRules({ states: ['MN'], natureKey: 'food', amount: 21, productType: 'device', ytd: { gifts: 35 } }).some((f) => f.severity === 'block'));
  const nj = checkStateRules({ states: ['NJ'], natureKey: 'food', amount: 25, perPersonMeal: 25, text: 'Lunch $150 for 6' });
  assert.equal(nj[0].severity, 'block');
  assert.match(nj[0].text, /lunch to \$19/);
  const njDinner = checkStateRules({ states: ['NJ'], natureKey: 'food', amount: 35, perPersonMeal: 35, text: 'Dinner $350 for 10' });
  assert.ok(!njDinner.some((f) => f.severity === 'block'));
  assert.ok(checkStateRules({ states: ['NJ'], natureKey: 'food', amount: 45, perPersonMeal: 45, text: 'dinner' }).some((f) => /dinner to \$40/.test(f.text)));
  const maCovered = checkStateRules({ states: ['MA'], natureKey: 'consulting', amount: 2000, covered: true, writtenAgreement: true });
  assert.ok(maCovered.some((f) => /970\.009\(6\)/.test(f.citation)) && !maCovered.some((f) => /Reportable to Massachusetts/.test(f.text)));
  const maNotCovered = checkStateRules({ states: ['MA'], natureKey: 'consulting', amount: 2000, covered: false, writtenAgreement: true });
  assert.ok(maNotCovered.some((f) => /Reportable to Massachusetts/.test(f.text)));
  const njCap = checkStateRules({ states: ['NJ'], natureKey: 'consulting', amount: 3000, ytd: { services: 8000 } });
  assert.equal(njCap[0].severity, 'block');
  const njOv = checkStateRules({ states: ['NJ'], natureKey: 'food', amount: 15.5, perPersonMeal: 15.5, text: 'lunch' }, { NJ: { mealCaps: { breakfastLunch: 16 } } });
  assert.ok(!njOv.some((f) => f.severity === 'block'));
  const ma = checkStateRules({ states: ['MA'], natureKey: 'entertainment', amount: 300 });
  assert.equal(ma[0].severity, 'block');
  assert.ok(checkStateRules({ states: ['TX'], natureKey: 'entertainment', amount: 300 }).some((f) => f.state === 'ALL' && f.severity === 'block'));
});

test('speaker program in Massachusetts with wine and an over-limit dinner is blocked', () => {
  const r = run('Speaker program for Dr. Maria Lopez (NPI 1900000013) on Feb 12 2027 at a restaurant in Boston, MA. Honorarium $2,500 for 2 hours. Dinner $1,620 for 9 attendees, wine included. Flight $460. Signed agreement attached, needs assessment attached.');
  assert.equal(r.verdict, VERDICT.BLOCK);
  assert.ok(status(r, 'Meals').includes('block'));
  assert.ok(status(r, 'Company policy').includes('block'));
  assert.ok(status(r, 'Fair market value').includes('review'));
  assert.equal(r.programYear, 2027);
  assert.ok(summarize(r).startsWith('Blocked: Dr. Maria Lopez'), summarize(r));
});

test('a clean advisory board in Texas is clear', () => {
  const r = run('Advisory board, Dr. Samuel Whitfield, NPI 1900000054, Jan 20 2027. Consulting fee $1,000 for 4 hours. Signed agreement attached and needs assessment on file.');
  assert.equal(r.verdict, VERDICT.CLEAR, summarize(r));
  assert.ok(r.payments[0].reportable);
});

test('New Jersey consulting over FMV and near the state cap', () => {
  const recs = [{ id: 'SUN-4', npi: '1900000021', date: '2026-06-01', amount: 7000, natureKey: 'consulting' }];
  const r = run('Consulting fee for Dr. Daniel Okafor NPI 1900000021 on Dec 18: $2,400 for 4 hours. Signed contract attached. Needs assessment attached.', recs);
  assert.equal(r.verdict, VERDICT.REVIEW, summarize(r));
  assert.ok(r.checks.some((c) => c.area === 'Fair market value' && /\$600/.test(c.text)));
  assert.ok(r.checks.some((c) => c.area === 'State law: New Jersey' && c.status === 'review'));
});

test('Vermont office lunch is blocked by the state meal ban', () => {
  const r = run('In-office lunch and learn with presentation for Dr. Priya Raman NPI 1900000039 Dec 18, lunch $180 for 8 people');
  assert.equal(r.verdict, VERDICT.BLOCK);
  assert.ok(r.checks.some((c) => c.area === 'State law: Vermont' && c.status === 'block'));
});

test('Minnesota NP: a small lunch crosses the gift cap and the aggregate threshold', () => {
  const recs = [
    { id: 'SUN-11', npi: '1900000047', date: '2026-03-02', amount: 12.5, natureKey: 'food' },
    { id: 'SUN-12', npi: '1900000047', date: '2026-05-10', amount: 13, natureKey: 'food' },
    { id: 'SUN-13', npi: '1900000047', date: '2026-08-21', amount: 100, natureKey: 'education' },
  ];
  const r = run('Lunch and learn presentation at the clinic for Jordan Ellis, NP, NPI 1900000047, Dec 18. Lunch $180 for 6 people.', recs);
  assert.equal(r.verdict, VERDICT.BLOCK, summarize(r));
  assert.ok(r.checks.some((c) => c.area === 'State law: Minnesota' && c.status === 'block'));
  const flip = r.checks.find((c) => c.area === 'Open Payments' && /aggregate/.test(c.text));
  assert.ok(flip, summarize(r));
  assert.deepEqual(flip.flips, ['SUN-11', 'SUN-12']);
});

test('identity problems', () => {
  assert.equal(run('Consulting $500 for 2 hours, Dr. Mark Chen NPI 1900000062 Dec 18').verdict, VERDICT.BLOCK);
  const typo = run('Consulting $500 for 2 hours, Dr. Grace Chen NPI 1900000063 Dec 18');
  assert.ok(typo.checks.some((c) => /check digit/.test(c.text)));
  assert.ok(run('Consulting $500 for 2 hours, Dr. Helen Novak NPI 1900000088 Dec 18').checks.some((c) => /deactivated/.test(c.text)));
  const rn = run('Lunch $60 for 4 people with presentation in office, Alan Brooks RN NPI 1900000070 Dec 18');
  assert.ok(rn.checks.some((c) => c.area === 'Coverage' && c.status === 'info'));
  assert.ok(!rn.checks.some((c) => c.area === 'Open Payments'));
  const noReg = run('Consulting $500 for 2 hours, Dr. Grace Chen NPI 1900000062 Dec 18', [], null);
  assert.ok(noReg.checks.some((c) => /could not be reached/.test(c.text)));
});

test('annual cap per HCP', () => {
  const recs = [{ id: 'A', npi: '1900000054', date: '2026-02-01', amount: 24500, natureKey: 'consulting' }];
  const r = run('Consulting fee Dr. Samuel Whitfield NPI 1900000054 Dec 18 $1,000 for 4 hours, signed agreement attached, needs assessment attached', recs);
  assert.ok(r.checks.some((c) => c.area === 'Annual limits' && c.status === 'block'));
});

test('Open Payments export', () => {
  const h = hcp('1900000013');
  const rows = toOpenPaymentsRows([
    { id: 'SUN-1-1', npi: h.npi, date: '2027-02-12', amount: 2500, nature: NATURES[2], natureKey: 'speakerPromo', form: 'Cash or cash equivalent', reportable: true, hcp: h, context: 'Speaker, "cardio" program' },
    { id: 'SUN-1-3', npi: h.npi, date: '2027-02-12', amount: 460, nature: NATURES[17], natureKey: 'travel', reportable: true, hcp: h, travel: { city: 'Boston', state: 'MA' } },
    { id: 'SUN-2-1', npi: h.npi, date: '2027-02-12', amount: 9, reportable: false, hcp: h },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].Date_of_Payment, '02/12/2027');
  assert.equal(rows[1].City_of_Travel, 'Boston');
  const csv = toCsv(rows);
  assert.equal(csv.split('\n')[0].split(',').length, CMS_COLUMNS.length);
  assert.ok(csv.includes('"Speaker, ""cardio"" program"'));
  assert.equal(rows[0].Recipient_Primary_Business_Street_Address_Line1, '100 Demo Way');
  assert.equal(rows[0].Recipient_Zip_Code, '00000');
  assert.equal(rows[0].Delay_in_Publication_Indicator, 'No');
  assert.equal(rows[0].Related_Product_Indicator, '');
  const named = toOpenPaymentsRows([{ id: 'X', npi: h.npi, date: '2027-02-12', amount: 300, reportable: true, hcp: h, context: 'Cardivex advisory board' }], { products: [{ name: 'Cardivex', area: 'cardiology', ndc: '' }] });
  assert.equal(named[0].Name_of_Drug_or_Biological_or_Device_or_Medical_Supply_1, 'Cardivex');
  assert.equal(named[0].Indicate_Drug_or_Biological_or_Device_or_Medical_Supply_1, 'Drug');
  assert.equal(named[0].Related_Product_Indicator, 'Yes');
});

const DINNER = `Speaker program dinner at Gramercy Bistro, New York, NY on Jan 14 2027. Speaker: Dr. Grace Chen (NPI 1900000062), honorarium $1,400 for 4 hours for the presentation. Signed agreement attached, needs assessment attached. Dinner $1,080 for 9 attendees.
Attendees:
Dr. Grace Chen, NPI 1900000062
Dr. Daniel Okafor, NPI 1900000021
Dr. Priya Raman, NPI 1900000039
Dr. Maria Lopez, NPI 1900000013
Jordan Ellis, NP, NPI 1900000047
Alan Brooks, RN, NPI 1900000070
Lisa Park, PharmD
2 office staff`;

test('roster: one dinner, each diner checked under their own state', () => {
  const r = run(DINNER);
  assert.equal(r.roster.length, 9, summarize(r));
  assert.equal(r.lines.find((l) => l.natureKey === 'food').perPerson, 120);
  const row = (n) => r.roster.find((x) => x.name.includes(n));
  assert.equal(row('Okafor').worst, 'block'); // NJ modest meal cap
  assert.equal(row('Raman').worst, 'block'); // practises in VT
  assert.equal(row('Ellis').worst, 'block'); // MN $50 gift cap
  assert.equal(row('Lopez').worst, 'info'); // MA: reportable, quarterly offsite report
  assert.ok(row('Lopez').notes.some((n) => /quarterly/.test(n.text)));
  assert.equal(row('Brooks').federal, 'Not a covered recipient');
  assert.match(row('Park').federal, /counted in the split/);
  assert.equal(row('Chen').share, 1520);
  assert.equal(r.verdict, VERDICT.BLOCK);
  // Only covered recipients with NPIs get CMS lines: Chen x2, Okafor, Raman, Lopez, Ellis.
  assert.equal(r.payments.filter((p) => p.reportable).length, 6, JSON.stringify(r.payments.map((p) => [p.name, p.amount, p.reportable])));
  assert.equal(r.checks.filter((c) => c.area.startsWith('Attendee:') && c.status === 'block').length, 3);
});

test('roster: with the three moved out of the meal, the dinner clears', () => {
  const fixed = DINNER.replace('Dinner $1,080 for 9 attendees', 'Dinner $720 for 6 attendees')
    .replace(/Dr. Daniel Okafor.*\n/, '').replace(/Dr. Priya Raman.*\n/, '').replace(/Jordan Ellis.*\n/, '').replace('2 office staff', '1 office staff');
  const r = run(fixed);
  assert.equal(r.roster.length, 5, summarize(r));
  assert.notEqual(r.verdict, VERDICT.BLOCK, summarize(r));
});

test('ledger: planned payments count, the aggregate must be exceeded, and patient items are left out', () => {
  const th = thresholdsFor(2026);
  const recs = [
    { id: 'A', npi: '1900000047', date: '2026-03-02', amount: 12, natureKey: 'food', status: 'paid' },
    { id: 'B', npi: '1900000047', date: '2026-04-02', amount: th.aggregate - 12, natureKey: 'education', status: 'planned' },
    { id: 'C', npi: '1900000047', date: '2026-05-02', amount: 500, natureKey: 'patientItem', status: 'paid' },
    { id: 'D', npi: '1900000047', date: '2026-05-03', amount: 9, natureKey: 'food', status: 'blocked' },
  ];
  const l = ledgerFor(recs, '1900000047', 2026);
  assert.equal(l.total, th.aggregate);
  assert.equal(l.aggregateReached, false, 'a total equal to the threshold does not exceed it');
  assert.deepEqual(l.rows.map((r) => r.id), ['A', 'B']);
  const more = ledgerFor([...recs, { id: 'E', npi: '1900000047', date: '2026-06-01', amount: 0.01, natureKey: 'food', status: 'planned' }], '1900000047', 2026);
  assert.ok(more.aggregateReached);
  assert.equal(classifyNature('Anatomical model for patient education').key, 'patientItem');
  assert.equal(classifyNature('Medical textbook, clinician reference').key, 'education');
});

test('parser: rates, ad boards, travel, yearless dates and agent lines', async () => {
  const { extractEngagement } = await import('../src/core/extract.js');
  const today = new Date('2026-12-18T12:00:00Z');
  const a = extractEngagement('Ad board for Dr. Raman NPI 1900000039 on Mar 3: 3 hrs @ $350/hr. Signed contract attached.', { today });
  assert.equal(a.date, '2027-03-03');
  assert.equal(a.lines[0].amount, 1050);
  assert.equal(a.lines[0].natureKey, 'consulting');
  const b = extractEngagement('Dinner for Dr. Raman NPI 1900000039 in Burlington, VT on Jan 9, $95 per person, 4 attendees.', { today });
  assert.equal(b.lines[0].amount, 380);
  assert.equal(b.lines[0].natureKey, 'food');
  const c = extractEngagement('Flight $460 and hotel $300 for Dr. Okafor NPI 1900000021 to attend advisory board on Feb 2 2027.', { today });
  assert.deepEqual(c.lines.map((l) => l.natureKey), ['travel', 'travel']);
  assert.equal(c.lines[0].text, 'Flight $460');
  assert.equal(c.lines[0].form, 'In-kind items and services');
  const d = extractEngagement('Accredited CME dinner talk on Jan 20. Dinner $400 for 10.', { today });
  assert.equal(d.flags.educationEvent, false); // a keyword alone does not lift state meal rules
  const e = extractEngagement('Lunch for Dr X', { today, lines: [{ what: 'lunch and learn in office', amount: 180, attendees: 6 }, { what: 'speaker fee', amount: 1000, hours: 2 }] });
  assert.equal(e.linesFrom, 'agent');
  assert.equal(e.lines[0].natureKey, 'food');
  assert.equal(e.lines[0].perPerson, 30);
  assert.equal(e.lines[1].hours, 2);
});
