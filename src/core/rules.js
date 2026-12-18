// The policy check. Every finding carries the clause it rests on, so the agent and the
// issue panel can show *why*, and a human approver can verify it in one click.
import { formatCitations, breadcrumb } from './retrieve.js';
import { findDuplicates } from './duplicates.js';
import { allowanceApplies } from './policy.js';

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

  if (req.fieldsUsed?.length) add('fields', 'info', `Read from the request's fields: ${req.fieldsUsed.join(', ')}.`);

  // 1. Facts present?
  if (req.amount == null) add('amount', 'fail', 'No amount found in the request. Ask the requester for the total, with currency.', 'amount total currency submit request');
  else add('amount', 'pass', `Amount found: ${fmt(req.amount, req.currency)}.`);

  if (!row) add('category', 'fail', cat ? `Category "${cat.label}" is not in the approval matrix, so finance must classify it.` : 'Could not tell which spend category this is. Ask the requester to name it.', 'category classify expense type');
  else add('category', 'pass', `Category: ${row.category}${cat.how === 'inferred' ? ' (inferred from the request text)' : ''}.`);

  if (!req.justification) add('justification', 'fail', 'No business purpose given.', 'business purpose justification required');
  else if (req.justification === '(described in request)') add('justification', 'info', 'No business purpose field, so the approver should confirm the purpose from the description.', 'business purpose justification required');
  else add('justification', 'pass', `Business purpose: ${req.justification}.`);

  // 2. Limits from the matrix (written in the policy's currency, USD in the sample).
  // A foreign-currency request is converted with the policy's own exchange-rate table.
  const policyCurrency = opts.policyCurrency || 'USD';
  const toBase = (a, c) => {
    if (a == null) return null;
    if (!c || c === policyCurrency) return a;
    const r = (index.rates || {})[c];
    return r ? Math.round(a * r * 100) / 100 : a;
  };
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
  // Whoever the policy says approves exceptions owns every request held outside policy.
  const exceptionRole = index.exceptionApprover?.role || 'Finance Controller';
  let overCap = false;
  let hold = null;
  if (row && amt != null) {
    if (row.hardLimit != null && Number.isFinite(row.hardLimit) && amt > row.hardLimit) {
      add('hard-limit', 'fail', `${fmt(amt, cur)} is over the ${row.category} cap of ${fmt(row.hardLimit, cur)}, so it needs a written exception from the ${exceptionRole}.`, `${catWord} maximum limit cap exception`, matrixCite(row));
      verdict = VERDICT.BLOCKED;
      overCap = true;
    } else if (row.hardLimit != null) {
      add('hard-limit', 'pass', `Under the ${row.category} cap of ${fmt(row.hardLimit, cur)}.`);
    }
    // Over the cap, the exception is the one decision left; normal routing waits for it.
    if (overCap) {
      // no approver finding: it would name a second decider
    } else if (row.autoApproveUpTo != null && amt <= row.autoApproveUpTo) {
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
      if (overCap) add('escalation', 'info', `If the exception is granted, it is over ${fmt(tier.threshold, cur)}, so ${tier.approver} approval follows.`, tier.sentence);
      else add('escalation', 'warn', `Over ${fmt(tier.threshold, cur)}, so it also needs ${tier.approver}.`, tier.sentence);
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
    // The policy pages disagree on this category. LedgerLens applies the stricter figure, and a
    // request between the two is held until someone confirms which limit applies.
    for (const k of (index.conflicts || []).filter((x) => x.key === row.key)) {
      const strict = Math.min(k.proseAmount, k.matrixAmount);
      const loose = Math.max(k.proseAmount, k.matrixAmount);
      if (!(amt > strict && amt <= loose)) continue;
      const proseLimit = `${fmt(k.proseAmount, cur)}${k.proseUnit ? ` ${k.proseUnit}` : ''}`;
      const both = `${k.prose.pageTitle} says ${proseLimit} for ${row.category}, but the ${k.matrix.pageTitle} ${k.matrixField} is ${fmt(k.matrixAmount, cur)}.`;
      const citations = [
        { ref: '[1]', page: k.prose.pageTitle, section: k.prose.heading, url: k.prose.url, excerpt: k.prose.sentence, score: null },
        matrixCite(row),
      ].filter(Boolean);
      if (k.proseAmount < k.matrixAmount) {
        // The prose page is stricter, and nothing else enforces it: hold the request.
        // The matrix cap and its routing no longer stand on their own, so restate them as conditional.
        for (let i = checks.length - 1; i >= 0; i -= 1) {
          if (checks[i].id === 'hard-limit' && checks[i].status === 'pass') checks.splice(i, 1);
          else if (checks[i].id === 'approver' && checks[i].status === 'warn') {
            checks[i] = { ...checks[i], status: 'info', message: `If the ${fmt(k.matrixAmount, cur)} limit is confirmed, ${row.approver || 'a senior approver'} approves it, since it is above the ${fmt(row.autoApproveUpTo, cur)} line-manager limit.` };
          }
        }
        checks.push({
          id: 'policy-conflict',
          status: 'fail',
          message: `Needs confirmation: the policy pages disagree. ${both} LedgerLens applied the stricter ${proseLimit}, and this request is over it, so it is held until the ${exceptionRole} confirms which limit applies.`,
          citations,
        });
        hold = 'confirm';
      } else {
        // The matrix is stricter, and the checks above already apply it.
        checks.push({ id: 'policy-conflict', status: 'warn', message: `The policy pages disagree. ${both} LedgerLens applied the stricter ${fmt(k.matrixAmount, cur)} from the matrix.`, citations });
      }
    }
    // A yearly allowance in the prose ("up to USD 2,000 per year") counts this requester's year so far.
    const yearly = (index.annualCaps || {})[row.key];
    // It only applies to what the clause names: a home-office allowance doesn't cover a work monitor.
    if (yearly && req.reporter?.accountId && allowanceApplies(yearly, `${req.summary || ''} ${req.text || ''}`)) {
      const year = String(req.created || req.expenseDate || '').slice(0, 4);
      const earlier = (opts.others || []).filter(
        (o) =>
          o && o.issueKey !== req.issueKey && o.reporter?.accountId === req.reporter.accountId && o.category?.key === row.key &&
          allowanceApplies(yearly, `${o.summary || ''} ${o.text || ''}`) &&
          String(o.created || o.expenseDate || '').slice(0, 4) === year && (!req.created || !o.created || Date.parse(o.created) <= Date.parse(req.created))
      );
      const spent = earlier.reduce((s, o) => s + (toBase(o.amount, o.currency) || 0), 0);
      const total = Math.round((spent + amt) * 100) / 100;
      const cite = { ref: '[1]', page: yearly.pageTitle, section: yearly.heading, url: yearly.url, excerpt: yearly.sentence, score: null };
      if (earlier.length && total > yearly.amount) {
        checks.push({ id: 'annual-allowance', status: 'warn', message: `With ${earlier.map((o) => o.issueKey).join(', ')} this requester's ${row.category} spend this year comes to ${fmt(total, cur)}, over the ${fmt(yearly.amount, cur)} yearly allowance.`, citations: [cite] });
        if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
      } else if (earlier.length) {
        checks.push({ id: 'annual-allowance', status: 'pass', message: `${fmt(total, cur)} of the ${fmt(yearly.amount, cur)} yearly ${row.category} allowance used, including this request.`, citations: [cite] });
      }
    }
    if (row.notes) add('notes', 'info', `Policy note for ${row.category}: ${row.notes}`);
  }

  // 3. Duplicates and split purchases.
  const limit = row?.autoApproveUpTo ?? null;
  const dup = findDuplicates(req, opts.others || [], { windowDays: opts.windowDays || 60, limit, toBase });
  const strong = dup.matches.filter((m) => m.strength >= 2);
  if (strong.length) {
    add('duplicate', 'fail', `Possible duplicate of ${strong.map((m) => `${m.issueKey} (${m.reason}, ${apart(m.daysApart)})`).join(', ')}.`, 'duplicate claim submitted twice');
    verdict = VERDICT.BLOCKED;
  } else if (opts.dupScanFailed) {
    add('duplicate', 'info', 'Duplicate check unavailable right now.');
  } else {
    add('duplicate', 'pass', `No duplicate requests found in the last ${opts.windowDays || 60} days.`);
  }
  const lookalikes = dup.matches.filter((m) => m.strength === 1 && !m.sameRequester);
  if (!strong.length && lookalikes.length) {
    add('lookalike', 'info', `${lookalikes.map((m) => m.issueKey).join(', ')} ${lookalikes.length > 1 ? 'have' : 'has'} the same vendor and amount but ${lookalikes.length > 1 ? 'were' : 'was'} raised by someone else. Worth a glance to make sure it isn't the same purchase.`);
  }
  if (dup.split) {
    add('split', 'warn', `Together with ${dup.split.issues.join(', ')} this comes to ${fmt(dup.split.total, policyCurrency)}, over the ${fmt(dup.split.limit, policyCurrency)} limit. This may be a split purchase.`, 'splitting one purchase into several smaller requests to stay under an approval limit');
    if (verdict === VERDICT.READY) verdict = VERDICT.ESCALATE;
    // Treated as one purchase, the total is over the line-manager limit, so the senior approver signs.
    if (row?.approver && approver === 'Line manager') approver = row.approver;
  }

  const missing = checks.filter((c) => c.status === 'fail' && ['amount', 'category', 'justification', 'receipt'].includes(c.id));
  if ((missing.length || hold) && verdict !== VERDICT.BLOCKED) verdict = VERDICT.NEEDS_INFO;
  if (verdict === VERDICT.BLOCKED) hold = null;

  // One citation path per finding, with no level repeated.
  for (const c of checks) for (const cite of c.citations || []) cite.path = breadcrumb(cite.page, cite.section);

  const decider = verdict === VERDICT.BLOCKED || hold ? exceptionRole : approver;
  const nextStep = nextStepFor({ verdict, hold, overCap, strong, missing, decider, row, cur, catWord });

  return {
    issueKey: req.issueKey,
    verdict,
    // A request held only for a policy conflict is waiting on a decision, not on the requester.
    verdictLabel: hold && !missing.length ? 'Needs confirmation' : LABEL[verdict],
    hold,
    // Who clears a blocked or held request is whoever the policy says approves exceptions.
    approver: decider,
    nextStep,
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

const MISSING_WORDS = { amount: 'the amount, with currency', category: 'the spend category', justification: 'the business purpose', receipt: 'the receipt or invoice' };

/** The one thing that moves the request on, and who does it. */
function nextStepFor({ verdict, hold, overCap, strong, missing, decider, row, cur }) {
  if (verdict === VERDICT.BLOCKED && overCap) {
    return `The ${decider} decides: grant a written exception to go over the ${row.category} cap of ${fmt(row.hardLimit, cur)}, or turn the request down.`;
  }
  if (verdict === VERDICT.BLOCKED) {
    const keys = (strong || []).map((m) => m.issueKey).join(', ');
    return `The ${decider} decides: confirm this is not the same expense as ${keys || 'the earlier request'}, or close it as a duplicate.`;
  }
  if (missing.length) {
    const what = missing.map((m) => MISSING_WORDS[m.id] || m.id);
    const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
    return `The requester adds ${list}${hold ? `; the ${decider} then confirms which limit applies` : ''}.`;
  }
  if (hold) return `The ${decider} confirms which ${row.category} limit applies before anyone approves it.`;
  if (verdict === VERDICT.ESCALATE) return `The ${decider} approves or declines it.`;
  return 'The line manager approves or declines it.';
}

/** Plain-text summary used in Jira comments and as the agent's action result headline. */
export function summarize(result) {
  const lines = [`LedgerLens check on ${result.issueKey}: ${result.verdictLabel}.`];
  const r = result.request;
  lines.push(`Request: ${fmt(r.amount, r.currency)}${r.category ? `, ${r.category}` : ''}${r.vendor ? `, ${r.vendor}` : ''}.`);
  if (result.verdict !== VERDICT.BLOCKED && result.verdict !== VERDICT.NEEDS_INFO) lines.push(`Approver: ${result.approver}.`);
  if (result.nextStep) lines.push(`Next step: ${result.nextStep}`);
  // Each finding carries its own clause, so an answer built from this never pairs a finding with another finding's link.
  for (const c of result.checks.filter((x) => x.status === 'fail' || x.status === 'warn')) {
    const cite = (c.citations || []).find((x) => x.url);
    lines.push(`- ${c.message}${cite ? ` [Policy: ${breadcrumb(cite.page, cite.section).split(' › ').join(', ')}: ${cite.url}]` : ''}`);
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
