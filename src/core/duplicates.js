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
 * @param {{windowDays?:number, limit?:number|null}} opts limit = the approval limit to test split purchasing against
 */
export function findDuplicates(req, others, { windowDays = 60, limit = null } = {}) {
  const v = norm(req.vendor);
  const when = req.expenseDate || req.created;
  const matches = [];
  for (const o of others) {
    if (!o || o.issueKey === req.issueKey) continue;
    // Only earlier requests count: the later submission is the one to question.
    if (req.created && o.created && Date.parse(o.created) > Date.parse(req.created)) continue;
    const sameVendor = v && norm(o.vendor) === v;
    const sameAmount = req.amount != null && o.amount != null && Math.abs(req.amount - o.amount) <= Math.max(0.01, req.amount * 0.01);
    const gap = daysBetween(when, o.expenseDate || o.created);
    if (gap > windowDays) continue;
    let reason = '';
    let strength = 0;
    if (sameVendor && sameAmount) {
      reason = 'same vendor and amount';
      strength = gap <= 7 ? 3 : 2;
    } else if (sameAmount && o.expenseDate && o.expenseDate === req.expenseDate) {
      reason = 'same amount on the same date';
      strength = 2;
    } else if (sameVendor && req.reporter && o.reporter && req.reporter.accountId === o.reporter.accountId) {
      reason = 'same requester and vendor';
      strength = 1;
    }
    if (strength) matches.push({ issueKey: o.issueKey, summary: o.summary, amount: o.amount, currency: o.currency, vendor: o.vendor, date: o.expenseDate || o.created?.slice(0, 10), reason, strength, daysApart: Math.round(gap) });
  }
  matches.sort((a, b) => b.strength - a.strength || a.daysApart - b.daysApart);

  // Split purchasing: same requester + vendor, each under the limit, together over it.
  let split = null;
  if (!matches.some((m) => m.strength >= 2) && limit != null && Number.isFinite(limit) && req.amount != null && req.amount <= limit) {
    // Exact duplicates are reported separately. A resubmission of the same item (same amount)
    // is counted once, so the split total is not inflated by a duplicate.
    const related = [];
    for (const m of matches.filter((x) => x.strength === 1).sort((a, b) => b.daysApart - a.daysApart)) {
      if (!related.some((r) => r.amount != null && m.amount != null && Math.abs(r.amount - m.amount) <= Math.max(0.01, m.amount * 0.01))) related.push(m);
    }
    const total = related.reduce((s, m) => s + (m.amount || 0), req.amount);
    if (related.length && total > limit) split = { total, limit, issues: related.map((m) => m.issueKey) };
  }
  return { matches, split };
}
