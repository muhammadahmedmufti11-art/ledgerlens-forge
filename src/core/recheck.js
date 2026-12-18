// Policy change: when someone edits a finance-policy page in Confluence, every open request
// that Autopilot already reviewed is checked again against the new policy. Requests whose
// verdict changes get a short comment that names the page and version that changed, the old
// and new verdict, and the cited findings. Nothing else is touched, so a quiet edit stays quiet.
// Dependencies are injected so the flow runs in tests.

import { VERDICT_LABELS } from './service.js';
import { approverFor } from './rules.js';

const URGENCY = { blocked: 3, needs_info: 2, escalate: 1, ready: 0 };
const t = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text });
const p = (...content) => ({ type: 'paragraph', content });
const link = (text, href) => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] });
const ICON = { fail: '❌', warn: '⚠️', info: 'ℹ️', pass: '✅' };

/** The comment posted when a policy edit changes a request's verdict. */
export function changeAdf(result, before, change) {
  const eased = URGENCY[result.verdict] < URGENCY[before.verdict];
  const panelType = { ready: 'success', escalate: 'note', needs_info: 'warning', blocked: 'error' }[result.verdict];
  const page = change.url ? link(change.page, change.url) : t(change.page, [{ type: 'strong' }]);
  const content = [
    p(t('📘 '), page, t(`${change.version ? ` (version ${change.version})` : ''} was edited, so LedgerLens checked this request again.`)),
    {
      type: 'panel',
      attrs: { panelType },
      content: [p(t(`${before.verdictLabel} → ${result.verdictLabel}`, [{ type: 'strong' }])), p(t(result.hold ? 'The policy pages now disagree on this limit, so the request stays held until someone confirms which one applies.' : eased ? 'The new policy allows more here.' : 'The new policy is stricter here.'))],
    },
  ];
  const changed = result.checks.filter((c) => c.status === 'fail' || c.status === 'warn' || c.id === 'hard-limit' || c.id === 'approver');
  if (changed.length) {
    content.push({
      type: 'bulletList',
      content: changed.map((c) => {
        const parts = [t(`${ICON[c.status] || ''} ${c.message}`)];
        const cite = c.citations?.find((x) => x.url);
        if (cite) parts.push(t(' ('), link(`${cite.page} › ${cite.section}`, cite.url), t(')'));
        return { type: 'listItem', content: [p(...parts)] };
      }),
    });
  }
  if (result.verdict === 'ready' || result.verdict === 'escalate') content.push(p(t('Approver now: ', [{ type: 'strong' }]), t(result.approver)));
  if (result.nextStep) content.push(p(t('Next step: ', [{ type: 'strong' }]), t(result.nextStep)));
  content.push(p(t('LedgerLens checks requests against policy. A person still makes the approval decision.', [{ type: 'em' }])));
  return { type: 'doc', version: 1, content };
}

/**
 * @param {{service:object, jira:object, store:object, now?:()=>number}} deps
 *   service: check(issueKey, {fresh, known}); jira: openProjectIssues, addComment, setVerdictLabel, assignIssue?;
 *   store: listRecords, putRecord, getSettings, putPolicyChange
 */
export function createRecheck({ service, jira, store, now = () => Date.now() }) {
  /**
   * @param {string} projectKey
   * @param {{page:string, url?:string, version?:number}} change
   * @param {{budgetMs?:number}} opts  stop starting new checks after this long (the caller re-queues the rest)
   */
  async function run(projectKey, change, { budgetMs = 120000, skip = [] } = {}) {
    const started = now();
    const [open, records, settings] = await Promise.all([
      jira.openProjectIssues(projectKey, 50),
      store.listRecords(projectKey).catch(() => []),
      store.getSettings().catch(() => null),
    ]);
    const byKey = new Map(records.map((r) => [r.issueKey, r]));
    const todo = open.map((i) => i.key).filter((k) => byKey.has(k) && !skip.includes(k));
    const flips = [];
    const checked = [];
    for (const key of todo) {
      if (now() - started > budgetMs) break;
      const before = byKey.get(key);
      let result;
      try {
        result = await service.check(key, { fresh: checked.length === 0, known: before });
      } catch (e) {
        console.warn(`Re-check of ${key} failed: ${e.message}`);
        checked.push(key);
        continue;
      }
      checked.push(key);
      const record = { ...before, approver: result.approver, evidence: result.evidence || before.evidence, usdAmount: result.usdAmount ?? before.usdAmount, recheckedAt: new Date(now()).toISOString(), policyVersion: change.version ?? null };
      if (result.verdict !== before.verdict) {
        await jira.addComment(key, changeAdf(result, before, change));
        try {
          await jira.setVerdictLabel(key, VERDICT_LABELS[result.verdict], (result.labels || []).filter((l) => l.startsWith('lens-')));
        } catch (e) {
          console.warn(`Could not relabel ${key}: ${e.message}`);
        }
        const approverId = approverFor(settings?.approvers, result.approver);
        if (approverId && (result.verdict === 'escalate' || result.verdict === 'blocked') && jira.assignIssue && approverId !== before.assignedTo) {
          await jira.assignIssue(key, approverId).then(() => { record.assignedTo = approverId; }).catch(() => {});
        }
        Object.assign(record, {
          verdict: result.verdict,
          verdictLabel: result.verdictLabel,
          previousVerdict: before.verdict,
          previousVerdictLabel: before.verdictLabel,
          changedBy: { page: change.page, version: change.version ?? null, at: new Date(now()).toISOString() },
        });
        flips.push({ issueKey: key, summary: before.summary, from: before.verdictLabel, to: result.verdictLabel, fromVerdict: before.verdict, toVerdict: result.verdict, usdAmount: record.usdAmount ?? null });
      }
      await store.putRecord(record);
    }
    const remaining = todo.filter((k) => !checked.includes(k));
    return { projectKey, checked, flips, remaining };
  }

  /** Sums what a policy change did, for the Spend Control banner. */
  function summarizeChange(change, runs) {
    const flips = runs.flatMap((r) => r.flips);
    const released = flips.filter((f) => f.fromVerdict === 'blocked' && f.toVerdict !== 'blocked').reduce((s, f) => s + (f.usdAmount || 0), 0);
    const held = flips.filter((f) => f.toVerdict === 'blocked' && f.fromVerdict !== 'blocked').reduce((s, f) => s + (f.usdAmount || 0), 0);
    return { ...change, at: new Date(now()).toISOString(), checked: runs.reduce((s, r) => s + r.checked.length, 0), flips, released, held };
  }

  return { run, summarizeChange };
}

/**
 * A policy edit that happened before every request in the project was reviewed touched none of
 * them (for example, the project was emptied and its requests raised again), so it is not news.
 */
export function changeStillRelevant(change, records) {
  if (!change) return null;
  const at = Date.parse(change.at);
  const reviewed = (records || []).map((r) => Date.parse(r.checkedAt)).filter((t) => Number.isFinite(t));
  if (Number.isFinite(at) && reviewed.length && Math.min(...reviewed) > at) return null;
  return change;
}

const usdText = (n) => `USD ${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** What a policy edit did, in words the agent can repeat without overstating it. */
export function describePolicyChange(change) {
  const flips = change.flips || [];
  const verdictsChanged = flips.map((f) => ({
    issueKey: f.issueKey,
    summary: f.summary,
    from: f.from,
    to: f.to,
    usdAmount: f.usdAmount ?? null,
    stillNeedsAction: f.toVerdict !== 'ready',
  }));
  const out = change.released || 0;
  const inn = change.held || 0;
  const parts = [`Re-checked ${change.checked ?? 'the'} open requests; ${flips.length} verdict${flips.length === 1 ? '' : 's'} changed.`];
  if (out > 0) parts.push(`${usdText(out)} is no longer outside policy.`);
  if (inn > 0) parts.push(`${usdText(inn)} is newly outside policy.`);
  const stillHeld = verdictsChanged.filter((v) => v.stillNeedsAction && v.from !== v.to);
  if (stillHeld.length) parts.push(`Nothing was approved or paid: ${stillHeld.map((v) => `${v.issueKey} is now ${v.to}`).join(', ')}.`);
  return {
    page: change.page,
    version: change.version ?? null,
    url: change.url || null,
    at: change.at,
    requestsRechecked: change.checked ?? null,
    verdictsChanged,
    noLongerOutsidePolicyUsd: out,
    newlyOutsidePolicyUsd: inn,
    plainSummary: parts.join(' '),
  };
}
