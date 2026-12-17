// Orchestration shared by the Rovo actions and the issue panel.
// Dependencies are injected so the whole flow runs in local simulation (scripts/simulate.js).
import { extractRequest } from './extract.js';
import { evaluateRequest, summarize, VERDICT } from './rules.js';
import { formatCitations } from './retrieve.js';

export const VERDICT_LABELS = {
  [VERDICT.READY]: 'lens-ready',
  [VERDICT.ESCALATE]: 'lens-escalate',
  [VERDICT.NEEDS_INFO]: 'lens-needs-info',
  [VERDICT.BLOCKED]: 'lens-blocked',
};

export function createService(deps) {
  const { jira, loadPolicy, llmExtract } = deps;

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

  async function check(issueKey, { fresh = false } = {}) {
    if (!issueKey) throw new Error('No issue given. Open a request issue, or name one like FIN-12.');
    const policy = await loadPolicy({ fresh });
    const issue = await jira.getIssue(issueKey);
    let req = extractRequest(issue, policy.index.matrix);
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
    return { ...result, aiAssisted: req.aiAssisted || [], policySource: policy.source, policyNote: policy.note || null, labels: issue.fields?.labels || [] };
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

  async function postReview(issueKey) {
    const result = await check(issueKey);
    const label = VERDICT_LABELS[result.verdict];
    await jira.addComment(issueKey, reviewAdf(result));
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

  async function triage(projectKey, max = 15) {
    if (!projectKey) throw new Error('No project given. Name one, like FIN.');
    const policy = await loadPolicy();
    const issues = await jira.openProjectIssues(projectKey, max);
    const all = (await jira.recentProjectIssues(projectKey, 60).catch(() => issues)).map((i) => extractRequest(i, policy.index.matrix));
    const rows = issues.map((i) => {
      const req = extractRequest(i, policy.index.matrix);
      const r = evaluateRequest(req, policy.index, policy.retriever, { others: all });
      return {
        issueKey: i.key,
        summary: i.fields?.summary,
        amount: r.request.amount,
        currency: r.request.currency,
        category: r.request.category,
        verdict: r.verdictLabel,
        approver: r.verdict === VERDICT.READY || r.verdict === VERDICT.ESCALATE ? r.approver : null,
        problems: r.checks.filter((c) => c.status === 'fail' || c.status === 'warn').map((c) => c.message),
      };
    });
    const order = { 'Outside policy': 0, 'Missing information': 1, 'Needs senior approval': 2, 'Ready for approval': 3 };
    rows.sort((a, b) => order[a.verdict] - order[b.verdict]);
    return { projectKey, count: rows.length, policySource: policy.source, requests: rows };
  }

  return { check, searchPolicy, postReview, triage };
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

export function reviewAdf(result) {
  const panelType = { ready: 'success', escalate: 'note', needs_info: 'warning', blocked: 'error' }[result.verdict];
  const r = result.request;
  const amount = r.amount == null ? 'unknown amount' : `${r.currency || ''} ${r.amount.toLocaleString('en-US')}`.trim();
  const headline = [t(`LedgerLens: ${result.verdictLabel}`, [{ type: 'strong' }])];
  const facts = `${amount}${r.category ? ` · ${r.category}` : ''}${r.vendor ? ` · ${r.vendor}` : ''}`;
  const content = [
    { type: 'panel', attrs: { panelType }, content: [p(...headline), p(t(facts))] },
  ];
  if (result.verdict === 'ready' || result.verdict === 'escalate') content.push(p(t('Approver: ', [{ type: 'strong' }]), t(result.approver)));
  content.push({
    type: 'bulletList',
    content: result.checks
      .filter((c) => c.status !== 'pass' || ['amount', 'approver', 'hard-limit'].includes(c.id))
      .map((c) => {
        const parts = [t(`${STATUS_ICON[c.status] || ''} ${c.message}`)];
        const cite = c.citations.find((x) => x.url);
        if (cite) parts.push(t(' ('), link(`${cite.page} › ${cite.section}`, cite.url), t(')'));
        else if (c.citations[0]) parts.push(t(` (${c.citations[0].page} › ${c.citations[0].section})`));
        return { type: 'listItem', content: [p(...parts)] };
      }),
  });
  if (result.aiAssisted?.length) content.push(p(t(`Fields read with Forge LLM: ${result.aiAssisted.join(', ')}. Please confirm them.`, [{ type: 'em' }])));
  if (result.policyNote) content.push(p(t(result.policyNote, [{ type: 'em' }])));
  content.push(p(t('LedgerLens checks requests against policy. A person still makes the approval decision.', [{ type: 'em' }])));
  return { type: 'doc', version: 1, content };
}
