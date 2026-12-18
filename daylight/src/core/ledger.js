// Per-clinician running totals for a program year, and the Open Payments reportability rule:
// a payment is reportable when it is at or over the small-payment threshold, or when the year's
// total to that recipient reaches the aggregate threshold, which makes every small payment in
// that year reportable after the fact.
import { thresholdsFor, programYearOf } from './thresholds.js';

const GIFT_LIKE = new Set(['gift', 'food', 'entertainment']);
const SERVICES = new Set(['consulting', 'speakerPromo', 'honoraria', 'speakerCme']);
const COUNTED = new Set(['approved', 'paid', 'pending', 'planned']);
// Items meant for patients are not transfers of value to the clinician (42 CFR 403.904(h)(4)).
const EXCLUDED = new Set(['patientItem']);

/**
 * @param {Array<{id:string,npi:string,date:string,amount:number,natureKey:string,status?:string}>} records
 * @param {string} npi
 * @param {number} programYear
 */
export function ledgerFor(records, npi, programYear) {
  const th = thresholdsFor(programYear);
  const rows = (records || []).filter(
    (r) => String(r.npi) === String(npi) && programYearOf(r.date) === Number(programYear) && COUNTED.has(r.status || 'approved') && !EXCLUDED.has(r.natureKey)
  );
  const sum = (f) => round(rows.filter(f).reduce((a, r) => a + (Number(r.amount) || 0), 0));
  const total = sum(() => true);
  // Small payments count once the year's total EXCEEDS the aggregate threshold (42 CFR 403.904(h)(2)).
  const aggregateReached = total > th.aggregate;
  const withFlags = rows.map((r) => ({ ...r, reportable: Number(r.amount) >= th.small || aggregateReached, small: Number(r.amount) < th.small }));
  return {
    npi: String(npi),
    programYear: Number(programYear),
    thresholds: th,
    total,
    research: sum((r) => r.natureKey === 'research'),
    services: sum((r) => SERVICES.has(r.natureKey)),
    servicesPromo: sum((r) => SERVICES.has(r.natureKey) && r.natureKey !== 'speakerCme'),
    gifts: sum((r) => GIFT_LIKE.has(r.natureKey)),
    nonResearch: sum((r) => r.natureKey !== 'research'),
    count: rows.length,
    aggregateReached,
    reportableTotal: round(withFlags.filter((r) => r.reportable).reduce((a, r) => a + Number(r.amount), 0)),
    rows: withFlags,
  };
}

/**
 * What adding new lines does to reportability: which new lines are reportable, and which
 * earlier small payments become reportable because the year's total crosses the aggregate.
 */
export function reportabilityImpact(records, npi, newLines, programYear) {
  const before = ledgerFor(records, npi, programYear);
  const added = newLines.map((l, i) => ({ id: l.id || `new-${i}`, npi, date: l.date, amount: l.amount, natureKey: l.natureKey, status: 'pending' }));
  const after = ledgerFor([...(records || []), ...added], npi, programYear);
  const flips = before.rows.filter((r) => !r.reportable && after.rows.find((a) => a.id === r.id)?.reportable);
  return {
    before,
    after,
    newLines: after.rows.filter((r) => added.some((a) => a.id === r.id)),
    flips,
    crossesAggregate: !before.aggregateReached && after.aggregateReached,
  };
}

function round(n) {
  return Math.round(n * 100) / 100;
}
