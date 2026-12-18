// Orchestration shared by the Rovo actions and the issue panel.
// Dependencies are injected so the whole flow runs in local simulation (scripts/simulate.js).
import { extractRequest } from './extract.js';
import { evaluateRequest, summarize, VERDICT } from './rules.js';
import { formatCitations, breadcrumb } from './retrieve.js';

// Most urgent first: held outside policy, then waiting on details, then senior sign-off.
const VERDICT_ORDER = { [VERDICT.BLOCKED]: 0, [VERDICT.NEEDS_INFO]: 1, [VERDICT.ESCALATE]: 2, [VERDICT.READY]: 3 };

export const VERDICT_LABELS = {
  [VERDICT.READY]: 'lens-ready',
  [VERDICT.ESCALATE]: 'lens-escalate',
  [VERDICT.NEEDS_INFO]: 'lens-needs-info',
  [VERDICT.BLOCKED]: 'lens-blocked',
};

/** Fill gaps in a parsed request from facts saved at its last review. */
export function withKnownFacts(req, rec, matrix = []) {
  if (!rec) return req;
  const out = { ...req };
  if (out.amount == null && typeof rec.amount === 'number' && rec.amount > 0) {
    out.amount = rec.amount;
    out.currency = rec.currency || 'USD';
  }
  if (!out.category && rec.category) {
    // Records keep the category's name ("Meals"); older ones kept the whole object.
    if (rec.category.key) out.category = rec.category;
    else {
      const name = String(rec.category).toLowerCase();
      const row = (matrix || []).find((r) => r.category.toLowerCase() === name);
      if (row) out.category = { key: row.key, label: row.category, how: 'inferred' };
    }
  }
  return out;
}

export function createService(deps) {
  const { jira, loadPolicy, llmExtract, loadKnown } = deps;

  // Facts saved at each request's last review (see withKnownFacts), keyed by issue.
  async function knownFacts(projectKey) {
    if (!loadKnown) return {};
    const recs = await loadKnown(projectKey).catch(() => []);
    return Object.fromEntries((recs || []).map((r) => [r.issueKey, r]));
  }

  async function enrich(req, issue, index) {
    // The LLM only fills facts that are written in the request but phrased loosely
    // (amount, category, vendor). It never supplies a business purpose: a missing purpose
    // is something the requester must give, so it stays a finding.
    const gaps = req.amount == null || !req.category || !req.vendor;
    if (!gaps || !llmExtract) return req;
    const ai = await llmExtract(req.text, index.matrix.map((r) => r.category));
    if (!ai) return req;
    const out = { ...req, aiAssisted: [] };
    if (req.amount == null && typeof ai.amount === 'number' && ai.amount > 0) {
      out.amount = ai.amount;
      out.currency = ai.currency || 'USD';
      out.aiAssisted.push('amount');
    }
    if (!req.category && ai.category) {
      const row = index.matrix.find((r) => r.category.toLowerCase() === String(ai.category).toLowerCase());
      if (row) {
        out.category = { key: row.key, label: row.category, how: 'inferred' };
        out.aiAssisted.push('category');
      }
    }
    if (!req.vendor && ai.vendor) {
      out.vendor = ai.vendor;
      out.aiAssisted.push('vendor');
    }
    return out;
  }

  async function check(issueKey, { fresh = false, known = null } = {}) {
    if (!issueKey) throw new Error('No issue given. Open a request issue, or name one like FIN-12.');
    const policy = await loadPolicy({ fresh });
    const issue = await jira.getIssue(issueKey);
    // A re-check reuses the facts read at the first review, so only the policy can change the verdict.
    let req = withKnownFacts(extractRequest(issue, policy.index.matrix), known, policy.index.matrix);
    req = await enrich(req, issue, policy.index);
    const projectKey = issue.fields?.project?.key || issueKey.split('-')[0];
    let others = [];
    let dupScanFailed = false;
    try {
      others = (await jira.recentProjectIssues(projectKey, 60)).map((i) => extractRequest(i, policy.index.matrix));
    } catch (e) {
      // Duplicate check is best-effort; the policy check still stands without it.
      dupScanFailed = true;
      console.warn('Duplicate scan skipped:', e.message);
    }
    const result = evaluateRequest(req, policy.index, policy.retriever, { others, dupScanFailed });
    return {
      ...result,
      summary: issue.fields?.summary || '',
      created: issue.fields?.created || null,
      reporter: issue.fields?.reporter?.displayName || null,
      projectKey,
      usdAmount: toUsd(result.request.amount, result.request.currency, policy.index.rates),
      evidence: evidenceFor(result, policy),
      aiAssisted: req.aiAssisted || [],
      policySource: policy.source,
      policyNote: policy.note || null,
      labels: issue.fields?.labels || [],
    };
  }

  async function searchPolicy(question) {
    const policy = await loadPolicy();
    const hits = policy.retriever.search(question || '', { k: 4 });
    const cat = extractRequest({ key: 'Q', fields: { summary: question || '' } }, policy.index.matrix).category;
    const matrixRows = policy.index.matrix.filter((r) => cat && r.key === cat.key);
    return {
      question,
      policySource: policy.source,
      policyNote: policy.note || null,
      passages: formatCitations(hits),
      approvalLimits: matrixRows.map((r) => ({
        category: r.category,
        lineManagerUpTo: r.autoApproveUpTo,
        approverAbove: r.approver,
        maximum: Number.isFinite(r.hardLimit) ? r.hardLimit : 'no limit',
        receiptOver: r.receiptOver,
        notes: r.notes,
      })),
      instructions: passagesInstruction(hits.length),
    };
  }

  async function postReview(issueKey, { result: given, autopilot = null } = {}) {
    const result = given || (await check(issueKey));
    const label = VERDICT_LABELS[result.verdict];
    await jira.addComment(issueKey, reviewAdf(result, { autopilot }));
    let labelNote = null;
    try {
      await jira.setVerdictLabel(issueKey, label, result.labels.filter((l) => l.startsWith('lens-')));
    } catch (e) {
      // Some projects keep Labels off the edit screen (common in company-managed and JSM projects).
      // The comment is already posted, so record the verdict as an issue property instead of failing.
      labelNote = 'The review was posted, but this project does not allow labels on the issue, so the verdict was saved as an issue property instead.';
      if (jira.setVerdictProperty) {
        await jira.setVerdictProperty(issueKey, { verdict: result.verdict, approver: result.approver, checkedAt: new Date().toISOString() }).catch(() => {
          labelNote = 'The review was posted, but the verdict label could not be added to this issue.';
        });
      }
    }
    return { posted: true, issueKey, verdict: result.verdictLabel, label: labelNote ? null : label, labelNote, approver: result.approver, summary: summarize(result) };
  }

  /** Every request raised in the project in the last 60 days, checked. Feeds Spend Control. */
  async function audit(projectKey, max = 100, { known: given } = {}) {
    if (!projectKey) throw new Error('No project given.');
    const policy = await loadPolicy();
    const issues = await jira.recentProjectIssues(projectKey, 60, max);
    const known = given || (await knownFacts(projectKey));
    // Facts the LLM read when the request was first reviewed (a loosely written amount,
    // like "about eleven hundred pounds") are reused, so Spend Control and the review agree.
    const all = issues.map((i) => withKnownFacts(extractRequest(i, policy.index.matrix), known[i.key], policy.index.matrix));
    const results = issues.map((issue, n) => {
      const r = evaluateRequest(all[n], policy.index, policy.retriever, { others: all });
      return {
        issueKey: issue.key,
        summary: issue.fields?.summary || '',
        created: issue.fields?.created || null,
        reporter: issue.fields?.reporter?.displayName || null,
        open: issue.fields?.status?.statusCategory?.key !== 'done',
        verdict: r.verdict,
        verdictLabel: r.verdictLabel,
        approver: r.approver,
        amount: r.request.amount,
        currency: r.request.currency,
        usdAmount: toUsd(r.request.amount, r.request.currency, policy.index.rates),
        category: r.request.category,
        vendor: r.request.vendor,
        duplicateOf: r.duplicates.filter((m) => m.strength >= 2).map((m) => m.issueKey),
        split: r.split,
        overCap: r.checks.some((c) => c.id === 'hard-limit' && c.status === 'fail'),
        problems: problemsOf(r.checks),
        nextStep: r.nextStep,
        escalation: r.checks.find((c) => c.id === 'escalation')?.message || null,
      };
    });
    return { projectKey, policySource: policy.source, policyNote: policy.note || null, policyConflicts: policy.index.conflicts || [], results };
  }

  async function triage(projectKey, max = 15) {
    if (!projectKey) throw new Error('No project given. Name one, like FIN.');
    const policy = await loadPolicy();
    const issues = await jira.openProjectIssues(projectKey, max);
    const known = await knownFacts(projectKey);
    const all = (await jira.recentProjectIssues(projectKey, 60).catch(() => issues)).map((i) => withKnownFacts(extractRequest(i, policy.index.matrix), known[i.key], policy.index.matrix));
    const rows = issues.map((i) => {
      const req = withKnownFacts(extractRequest(i, policy.index.matrix), known[i.key], policy.index.matrix);
      const r = evaluateRequest(req, policy.index, policy.retriever, { others: all });
      return {
        issueKey: i.key,
        summary: i.fields?.summary,
        amount: r.request.amount,
        currency: r.request.currency,
        category: r.request.category,
        verdict: r.verdictLabel,
        approver: r.verdict === VERDICT.READY || r.verdict === VERDICT.ESCALATE ? r.approver : null,
        nextStep: r.nextStep,
        problems: problemsOf(r.checks),
        order: VERDICT_ORDER[r.verdict],
        isReady: r.verdict === VERDICT.READY,
      };
    });
    rows.sort((a, b) => a.order - b.order);
    const ready = rows.filter((row) => row.isReady).length;
    const needAttention = rows.length - ready;
    for (const row of rows) { delete row.order; delete row.isReady; }
    const plainSummary = `${rows.length} open request${rows.length === 1 ? '' : 's'} in ${projectKey}: ${needAttention} need${needAttention === 1 ? 's' : ''} attention, ${ready} ${ready === 1 ? 'is' : 'are'} ready for the approver.`;
    return { projectKey, count: rows.length, needAttention, ready, plainSummary, policySource: policy.source, policyNote: policy.note || null, requests: rows };
  }

  /** The approver roles the policy names, for mapping roles to people on Spend Control. */
  async function approverRoles() {
    const policy = await loadPolicy();
    const roles = new Set();
    for (const r of policy.index.matrix) if (r.approver) roles.add(r.approver);
    for (const e of policy.index.escalations || []) roles.add(e.approver);
    roles.add('Finance Controller');
    // One picker per role, whatever capitals the policy pages use.
    const seen = new Set();
    return [...roles].filter((r) => (seen.has(r.toLowerCase()) ? false : seen.add(r.toLowerCase())));
  }

  return { check, searchPolicy, postReview, triage, audit, approverRoles };
}

/**
 * The policy clauses a verdict rests on, with the Confluence page version that was read,
 * so an auditor can see exactly which rule applied when the request was checked.
 */
export function evidenceFor(result, policy) {
  const version = new Map((policy.index.pages || []).map((pg) => [pg.title, pg.version]));
  const out = [];
  for (const c of result.checks) {
    if (!(c.status === 'fail' || c.status === 'warn' || c.id === 'approver')) continue;
    const cite = c.citations?.[0];
    if (!cite) continue;
    out.push({ check: c.id, page: cite.page, section: cite.section, path: breadcrumb(cite.page, cite.section), url: cite.url || '', version: version.get(cite.page) ?? null });
  }
  return out;
}

/** Converts to the policy currency (USD in the sample) with the policy's own rate table. */
/** Findings that need a person, the ones that block first. */
export function problemsOf(checks) {
  const rank = { fail: 0, warn: 1 };
  return checks.filter((c) => c.status in rank).sort((a, b) => rank[a.status] - rank[b.status]).map((c) => c.message);
}

export function toUsd(amount, currency, rates = {}) {
  if (amount == null) return null;
  if (!currency || currency === 'USD') return amount;
  const rate = rates[currency];
  return rate ? Math.round(amount * rate * 100) / 100 : null;
}

function passagesInstruction(n) {
  return n
    ? 'Answer only from these passages. Cite each claim as [n] with the page and section. If the passages do not answer the question, say the policy does not cover it.'
    : 'No policy passage matched. Say the policy does not cover this and suggest asking Finance.';
}

// ---------- Jira comment in Atlassian Document Format ----------
const STATUS_ICON = { pass: '✅', fail: '❌', warn: '⚠️', info: 'ℹ️' };

function p(...content) {
  return { type: 'paragraph', content };
}
function t(text, marks) {
  return marks ? { type: 'text', text, marks } : { type: 'text', text };
}
function link(text, href) {
  return t(text, [{ type: 'link', attrs: { href } }]);
}

export function reviewAdf(result, { autopilot = null } = {}) {
  const panelType = { ready: 'success', escalate: 'note', needs_info: 'warning', blocked: 'error' }[result.verdict];
  const r = result.request;
  const amount = r.amount == null ? 'unknown amount' : `${r.currency || ''} ${r.amount.toLocaleString('en-US')}`.trim();
  const headline = [t(`LedgerLens: ${result.verdictLabel}`, [{ type: 'strong' }])];
  const facts = `${amount}${r.category ? ` · ${r.category}` : ''}${r.vendor ? ` · ${r.vendor}` : ''}`;
  const content = [];
  if (autopilot) {
    // No timing figure: the comment states what happened, not how fast.
    const line = autopilot.catchUp
      ? '🤖 LedgerLens Autopilot reviewed this open request when it was switched on for this project.'
      : '🤖 LedgerLens Autopilot reviewed this request when it was raised, before anyone opened it.';
    content.push(p(t(line, [{ type: 'em' }])));
  }
  content.push({ type: 'panel', attrs: { panelType }, content: [p(...headline), p(t(facts))] });
  if (result.verdict === 'ready' || result.verdict === 'escalate') content.push(p(t('Approver: ', [{ type: 'strong' }]), t(result.approver)));
  if (result.nextStep) content.push(p(t('Next step: ', [{ type: 'strong' }]), t(result.nextStep)));
  content.push({
    type: 'bulletList',
    content: result.checks
      // A found amount is already in the headline; it is listed only when it was read by AI.
      .filter((c) => c.status !== 'pass' || ['approver', 'hard-limit'].includes(c.id) || (c.id === 'amount' && result.aiAssisted?.includes('amount')))
      .map((c) => {
        const parts = [t(`${STATUS_ICON[c.status] || ''} ${c.message}`)];
        const cite = c.citations.find((x) => x.url);
        if (cite) parts.push(t(' ('), link(breadcrumb(cite.page, cite.section), cite.url), t(')'));
        else if (c.citations[0]) parts.push(t(` (${breadcrumb(c.citations[0].page, c.citations[0].section)})`));
        return { type: 'listItem', content: [p(...parts)] };
      }),
  });
  if (autopilot?.assignedTo) {
    content.push(p(t('Assigned to ', [{ type: 'strong' }]), { type: 'mention', attrs: { id: autopilot.assignedTo } }, t(` (${result.approver}) for the decision.`)));
  }
  if (autopilot?.links?.length) {
    content.push(p(t('Linked: ', [{ type: 'strong' }]), t(autopilot.links.map((l) => l.text).join('; ') + '.')));
  }
  if (result.aiAssisted?.length) content.push(p(t(`Fields read with Forge LLM: ${result.aiAssisted.join(', ')}. Please confirm them.`, [{ type: 'em' }])));
  if (result.policyNote) content.push(p(t(result.policyNote, [{ type: 'em' }])));
  content.push(p(t('LedgerLens checks requests against policy. A person still makes the approval decision.', [{ type: 'em' }])));
  return { type: 'doc', version: 1, content };
}
