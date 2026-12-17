// Flags likely duplicate or split requests: same vendor and amount, or several requests
// from one person to one vendor that together cross an approval limit ("split purchasing").

function norm(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|limited|gmbh|co|corp|corporation|plc)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function daysBetween(a, b) {
  const da = Date.parse(a);
  const db = Date.parse(b);
  if (Number.isNaN(da) || Number.isNaN(db)) return Infinity;
  return Math.abs(da - db) / 86400000;
}

/**
 * @param {object} req extracted request (extract.js)
 * @param {object[]} others extracted requests from the same project
 * @param {{windowDays?:number, limit?:number|null, toBase?:Function}} opts limit = the approval limit to test
 *   split purchasing against, in the policy currency; toBase(amount, currency) converts to that currency
 */
export function findDuplicates(req, others, { windowDays = 60, limit = null, toBase = (a) => a } = {}) {
  const v = norm(req.vendor);
  const base = (r) => (r.amount == null ? null : toBase(r.amount, r.currency));
  const sameRequester = (a, b) => a.reporter?.accountId && b.reporter?.accountId && a.reporter.accountId === b.reporter.accountId;
  const when = req.expenseDate || req.created;
  const matches = [];
  for (const o of others) {
    if (!o || o.issueKey === req.issueKey) continue;
    // Only earlier requests count: the later submission is the one to question.
    if (req.created && o.created && Date.parse(o.created) > Date.parse(req.created)) continue;
    const sameVendor = v && norm(o.vendor) === v;
    // Amounts only match in the same currency: 500 GBP and 500 USD are different claims.
    const sameCurrency = (req.currency || 'USD') === (o.currency || 'USD');
    const sameAmount = sameCurrency && req.amount != null && o.amount != null && Math.abs(req.amount - o.amount) <= Math.max(0.01, req.amount * 0.01);
    const gap = daysBetween(when, o.expenseDate || o.created);
    if (gap > windowDays) continue;
    let reason = '';
    let strength = 0;
    const mine = sameRequester(req, o);
    // Two people can buy the same item from the same vendor; only an unknown or matching requester makes it a likely duplicate.
    const otherPerson = req.reporter?.accountId && o.reporter?.accountId && !mine;
    if (sameVendor && sameAmount && otherPerson) {
      reason = 'same vendor and amount, raised by someone else';
      strength = 1;
    } else if (sameVendor && sameAmount) {
      reason = 'same vendor and amount';
      strength = gap <= 7 ? 3 : 2;
    } else if (sameAmount && o.expenseDate && o.expenseDate === req.expenseDate && sameRequester(req, o)) {
      // Two people spending the same round amount on one day is common, so this needs the same requester.
      reason = 'same requester, amount and date';
      strength = 2;
    } else if (sameVendor && sameRequester(req, o)) {
      reason = 'same requester and vendor';
      strength = 1;
    }
    if (strength) matches.push({ issueKey: o.issueKey, summary: o.summary, amount: o.amount, currency: o.currency, baseAmount: base(o), vendor: o.vendor, date: o.expenseDate || o.created?.slice(0, 10), reason, strength, sameRequester: Boolean(mine), daysApart: Math.round(gap) });
  }
  matches.sort((a, b) => b.strength - a.strength || a.daysApart - b.daysApart);

  // Split purchasing: same requester + vendor, each under the limit, together over it.
  let split = null;
  const own = base(req);
  if (!matches.some((m) => m.strength >= 2) && limit != null && Number.isFinite(limit) && own != null && own <= limit) {
    // Exact duplicates are reported separately. A resubmission of the same item (same amount)
    // is counted once, so the split total is not inflated by a duplicate.
    const related = [];
    for (const m of matches.filter((x) => x.strength === 1 && x.sameRequester).sort((a, b) => b.daysApart - a.daysApart)) {
      if (!related.some((r) => r.baseAmount != null && m.baseAmount != null && Math.abs(r.baseAmount - m.baseAmount) <= Math.max(0.01, m.baseAmount * 0.01))) related.push(m);
    }
    // Totals are in the policy currency, so a GBP and a USD request add up correctly.
    const total = Math.round(related.reduce((s, m) => s + (m.baseAmount || 0), own) * 100) / 100;
    if (related.length && total > limit) split = { total, limit, issues: related.map((m) => m.issueKey) };
  }
  return { matches, split };
}
