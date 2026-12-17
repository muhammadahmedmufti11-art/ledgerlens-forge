// The policy check. Every finding carries the clause it rests on, so the agent and the
// issue panel can show *why*, and a human approver can verify it in one click.
import { formatCitations } from './retrieve.js';
import { findDuplicates } from './duplicates.js';

const apart = (d) => (d === 0 ? 'same day' : `${d} day${d === 1 ? '' : 's'} apart`);

export const VERDICT = {
  READY: 'ready',        // within policy, standard approver
  ESCALATE: 'escalate',  // within policy but needs a higher approver
  NEEDS_INFO: 'needs_info',
  BLOCKED: 'blocked',    // over a hard limit or a likely duplicate
};

const LABEL = {
  ready: 'Ready for approval',
  escalate: 'Needs senior approval',
  needs_info: 'Missing information',
  blocked: 'Outside policy',
};

function fmt(amount, currency) {
  if (amount == null) return 'unknown amount';
  if (!Number.isFinite(amount)) return 'no limit';
  return `${currency || ''} ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();
}

/**
 * @param {object} req extracted request
 * @param {{matrix:object[], escalations:object[]}} index policy index
 * @param {{search:Function}} retriever
 * @param {{others?:object[], windowDays?:number}} opts
 */
export function evaluateRequest(req, index, retriever, opts = {}) {
  const checks = [];
  const add = (id, status, message, query, lead) => {
    let cites = query && retriever ? formatCitations(retriever.search(query, { k: 2 }), 320) : [];
    // A number that comes from the matrix is cited to the matrix first, so the link shows the figure used.
    if (lead) cites = [lead, ...cites.filter((c) => !lead.url || c.url !== lead.url)].slice(0, 2);
    checks.push({ id, status, message, citations: cites });
  };
  const matrixCite = (r) => {
    if (!r?.source) return null;
    const chunk = (index.chunks || []).find((c) => c.pageId === r.source.pageId && c.text.includes(r.category));
    if (!chunk) return null;
    return { ref: '[1]', page: chunk.pageTitle, section: `${chunk.heading} › ${r.category}`, url: chunk.url, excerpt: '', score: null };
  };

  const cat = req.category;
  const row = cat ? index.matrix.find((r) => r.key === cat.key) || index.matrix.find((r) => r.key.includes(cat.key) || cat.key.includes(r.key)) : null;
  const catWord = row ? row.category : cat?.label || 'expense';

  // 1. Facts present?
  if (req.amount == null) add('amount', 'fail', 'No amount found in the request. Ask the requester for the total, with currency.', 'amount total currency submit request');
  else add('amount', 'pass', `Amount found: ${fmt(req.amount, req.currency)}.`);

  if (!row) add('category', 'fail', cat ? `Category "${cat.label}" is not in the approval matrix, so finance must classify it.` : 'Could not tell which spend category this is. Ask the requester to name it.', 'category classify expense type');
  else add('category', 'pass', `Category: ${row.category}${cat.how === 'inferred' ? ' (inferred from the request text)' : ''}.`);

  if (!req.justification) add('justification', 'fail', 'No business purpose given.', 'business purpose justification required');
  else add('justification', 'pass', 'Business purpose is given.');

  // 2. Limits from the matrix (written in the policy's currency, USD in the sample).
  // A foreign-currency request is converted with the policy's own exchange-rate table.
  const policyCurrency = opts.policyCurrency || 'USD';
  let amt = req.amount;
  let cur = req.currency;
  if (req.amount != null && req.currency && req.currency !== policyCurrency) {
    const rate = (index.rates || {})[req.currency];
    if (rate) {
      amt = Math.round(req.amount * rate * 100) / 100;
      cur = policyCurrency;
      add('currency', 'info', `Converted ${fmt(req.amount, req.currency)} to ${fmt(amt, cur)} at the policy rate (1 ${req.currency} = ${rate} ${policyCurrency}).`, 'exchange rate currency conversion');
    } else {
      add('currency', 'warn', `Request is in ${req.currency}, the limits are in ${policyCurrency}, and the policy has no ${req.currency} rate. Convert before approving; limits below are compared as if the same currency.`, 'exchange rate currency conversion');
    }
  }
  let approver = row?.approver || 'Line manager';
  let verdict = VERDICT.READY;
  if (row && amt != null) {
    if (row.hardLimit != null && Number.isFinite(row.hardLimit) && amt > row.hardLimit) {
      add('hard-limit', 'fail', `${fmt(amt, cur)} is over the ${row.category} cap of ${fmt(row.hardLimit, cur)}. Policy needs a written exception.`, `${catWord} maximum limit cap exception`, matrixCite(row));
      verdict = VERDICT.BLOCKED;
    } else if (row.hardLimit != null) {
      add('hard-limit', 'pass', `Under the ${row.category} cap of ${fmt(row.hardLimit, cur)}.`);
    }
    if (row.autoApproveUpTo != null && amt <= row.autoApproveUpTo) {
      approver = 'Line manager';
      add('approver', 'pass', `Within the ${fmt(row.autoApproveUpTo, cur)} line-manager limit for ${row.category}.`, `${catWord} approval limit manager`, matrixCite(row));
    } else if (row.autoApproveUpTo != null) {
      add('approver', 'warn', `${cur !== req.currency ? `At ${fmt(amt, cur)} after conversion, it is a` : 'A'}bove the ${fmt(row.autoApproveUpTo, cur)} line-manager limit, so ${row.approver || 'a senior approver'} must approve.`, `${catWord} approval approver limit`, matrixCite(row));
      if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
    }
    // Global escalation tiers ("anything over $10,000 needs the CFO").
    const tier = [...(index.escalations || [])].reverse().find((e) => amt > e.threshold);
    if (tier) {
      approver = tier.approver;
      add('escalation', 'warn', `Over ${fmt(tier.threshold, cur)}, so it also needs ${tier.approver}.`, tier.sentence);
      if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
    }
    // Receipts.
    if (req.kind === 'purchase') {
      add('receipt', req.hasReceipt ? 'pass' : 'info', req.hasReceipt ? 'Quote or invoice attached.' : 'This is a request to buy, so no receipt yet. Attach the receipt or invoice once paid.', 'receipt invoice required attach');
    } else if (row.receiptOver != null && amt > row.receiptOver && !req.hasReceipt) {
      const rule = row.receiptOver > 0 ? `over ${fmt(row.receiptOver, cur)}` : `for every ${row.category} expense`;
      add('receipt', 'fail', `A receipt or invoice is required ${rule}, and none is attached.`, 'receipt invoice required attach');
    } else if (row.receiptOver != null) {
      add('receipt', 'pass', req.hasReceipt ? `Receipt attached (${req.receiptFiles.join(', ') || 'noted in request'}).` : `No receipt needed under ${fmt(row.receiptOver, cur)}.`);
    }
    // The policy pages disagree on this category, and this request falls in the gap between them.
    for (const k of (index.conflicts || []).filter((x) => x.key === row.key)) {
      const lo = Math.min(k.proseAmount, k.matrixAmount);
      const hi = Math.max(k.proseAmount, k.matrixAmount);
      if (amt > lo && amt <= hi) {
        checks.push({
          id: 'policy-conflict',
          status: 'warn',
          message: `The policy pages disagree here. ${k.prose.pageTitle} says ${fmt(k.proseAmount, cur)} for ${row.category}, but the ${k.matrix.pageTitle} ${k.matrixField} is ${fmt(k.matrixAmount, cur)}. LedgerLens used the matrix, and this request falls between the two, so the approver should confirm which applies.`,
          citations: [
            { ref: '[1]', page: k.prose.pageTitle, section: k.prose.heading, url: k.prose.url, excerpt: k.prose.sentence, score: null },
            matrixCite(row),
          ].filter(Boolean),
        });
        if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
      }
    }
    if (row.notes) add('notes', 'info', `Policy note for ${row.category}: ${row.notes}`);
  }

  // 3. Duplicates and split purchases.
  const limit = row?.autoApproveUpTo ?? null;
  const dup = findDuplicates(req, opts.others || [], { windowDays: opts.windowDays || 60, limit });
  const strong = dup.matches.filter((m) => m.strength >= 2);
  if (strong.length) {
    add('duplicate', 'fail', `Possible duplicate of ${strong.map((m) => `${m.issueKey} (${m.reason}, ${apart(m.daysApart)})`).join(', ')}.`, 'duplicate claim submitted twice');
    verdict = VERDICT.BLOCKED;
  } else if (opts.dupScanFailed) {
    add('duplicate', 'info', 'Duplicate check unavailable right now.');
  } else {
    add('duplicate', 'pass', `No duplicate requests found in the last ${opts.windowDays || 60} days.`);
  }
  if (dup.split) {
    add('split', 'warn', `Together with ${dup.split.issues.join(', ')} this comes to ${fmt(dup.split.total, req.currency)}, over the ${fmt(dup.split.limit, req.currency)} limit. This may be a split purchase.`, 'splitting one purchase into several smaller requests to stay under an approval limit');
    if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
    // Treated as one purchase, the total is over the line-manager limit, so the senior approver signs.
    if (row?.approver && approver === 'Line manager') approver = row.approver;
  }

  const missing = checks.filter((c) => c.status === 'fail' && ['amount', 'category', 'justification', 'receipt'].includes(c.id));
  if (missing.length && verdict !== VERDICT.BLOCKED) verdict = VERDICT.NEEDS_INFO;

  return {
    issueKey: req.issueKey,
    verdict,
    verdictLabel: LABEL[verdict],
    approver: verdict === VERDICT.BLOCKED ? 'Finance Controller' : approver,
    request: {
      kind: req.kind,
      amount: req.amount,
      currency: req.currency,
      category: row?.category || cat?.label || null,
      vendor: req.vendor,
      expenseDate: req.expenseDate,
      costCenter: req.costCenter,
      hasReceipt: req.hasReceipt,
    },
    checks,
    duplicates: dup.matches,
    split: dup.split,
    missing: missing.map((m) => m.id),
  };
}

/** Plain-text summary used in Jira comments and as the agent's action result headline. */
export function summarize(result) {
  const lines = [`LedgerLens check on ${result.issueKey}: ${result.verdictLabel}.`];
  const r = result.request;
  lines.push(`Request: ${fmt(r.amount, r.currency)}${r.category ? `, ${r.category}` : ''}${r.vendor ? `, ${r.vendor}` : ''}.`);
  if (result.verdict !== VERDICT.BLOCKED && result.verdict !== VERDICT.NEEDS_INFO) lines.push(`Approver: ${result.approver}.`);
  // Each finding carries its own clause, so an answer built from this never pairs a finding with another finding's link.
  for (const c of result.checks.filter((x) => x.status === 'fail' || x.status === 'warn')) {
    const cite = (c.citations || []).find((x) => x.url);
    lines.push(`- ${c.message}${cite ? ` [Policy: ${cite.page}, ${cite.section}: ${cite.url}]` : ''}`);
  }
  return lines.join('\n');
}

/** The person mapped to an approver role, matching the role name without regard to capitals. */
export function approverFor(approvers, role) {
  if (!approvers || !role) return null;
  if (approvers[role]) return approvers[role];
  const k = Object.keys(approvers).find((x) => x.toLowerCase() === String(role).toLowerCase());
  return k ? approvers[k] : null;
}
