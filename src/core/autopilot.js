// Autopilot: reviews every new request the moment it is raised, with no one clicking anything.
// It checks the request against the policy, posts the cited review, sets the verdict label,
// links likely duplicates and the other parts of a split purchase, and records the result
// for the Spend Control page. Dependencies are injected so the flow runs in tests.

import { approverFor } from './rules.js';
// Off everywhere until a project admin turns it on (or runs the demo setup).
export const DEFAULT_PROJECTS = [];

export function autopilotProjects(settings, envList) {
  if (settings && Array.isArray(settings.projects)) return settings.projects;
  const fromEnv = String(envList || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : DEFAULT_PROJECTS;
}

/**
 * @param {{service:object, jira:object, store:object, now?:()=>number, envProjects?:string}} deps
 *   service: createService(...) built with app-level Jira reads
 *   jira: needs linkIssues(type, fromKey, toKey)
 *   store: getSettings, claim, putRecord
 */
/** Claims are keyed by issue id when known: ids are never reused, keys can be (a deleted and re-made project). */
export const claimKeyFor = (issueKey, issueId) => (issueId ? `id-${issueId}` : issueKey);

export function createAutopilot({ service, jira, store, now = () => Date.now(), envProjects = '' }) {
  async function run(issueKey, projectKey, { catchUp = false, issueId = null } = {}) {
    const settings = await store.getSettings().catch(() => null);
    const projects = autopilotProjects(settings, envProjects);
    const project = projectKey || issueKey.split('-')[0];
    if (!projects.includes(project)) return { skipped: 'Autopilot is off for this project' };
    if (!(await store.claim(claimKeyFor(issueKey, issueId)))) return { skipped: 'Already reviewed' };

    const result = await service.check(issueKey);
    const created = Date.parse(result.created);
    const links = [];

    // Link the earliest strong duplicate, and every other part of a split purchase.
    const dup = (result.duplicates || []).filter((m) => m.strength >= 2).sort((a, b) => b.strength - a.strength || a.daysApart - b.daysApart)[0];
    if (dup) links.push({ type: 'Duplicate', to: dup.issueKey, text: `duplicates ${dup.issueKey} (${dup.reason})` });
    if (result.split) {
      for (const key of result.split.issues) links.push({ type: 'Relates', to: key, text: `part of a possible split purchase with ${key}` });
    }
    for (const l of links) {
      try {
        await jira.linkIssues(l.type, issueKey, l.to);
      } catch (e) {
        // A site may have renamed or removed a link type; the comment still names the issue.
        l.failed = true;
        console.warn(`Autopilot could not link ${issueKey} to ${l.to}: ${e.message}`);
      }
    }

    // Route it: if an admin mapped this approver role to a person, assign the request to them.
    let assignedTo = null;
    const approverId = approverFor(settings?.approvers, result.approver);
    // A request held for a policy conflict goes to the role that must confirm the limit.
    if (approverId && (result.verdict === 'escalate' || result.verdict === 'blocked' || result.hold || result.split) && jira.assignIssue) {
      try {
        await jira.assignIssue(issueKey, approverId);
        assignedTo = approverId;
      } catch (e) {
        console.warn(`Autopilot could not assign ${issueKey}: ${e.message}`);
      }
    }

    // A catch-up review of a request raised before Autopilot was on has no meaningful speed.
    const seconds = !catchUp && Number.isFinite(created) ? Math.max(1, Math.round((now() - created) / 1000)) : null;
    const posted = await service.postReview(issueKey, { result, autopilot: { seconds, links, assignedTo, catchUp } });
    const record = {
      issueKey,
      issueId: issueId || result.issueId || null,
      projectKey: project,
      summary: result.summary,
      verdict: result.verdict,
      verdictLabel: result.verdictLabel,
      approver: result.approver,
      amount: result.request.amount,
      currency: result.request.currency,
      usdAmount: result.usdAmount ?? null,
      category: result.request.category,
      duplicateOf: dup ? dup.issueKey : null,
      split: result.split ? { total: result.split.total, limit: result.split.limit, issues: result.split.issues } : null,
      links: links.filter((l) => !l.failed).map((l) => ({ type: l.type, to: l.to })),
      assignedTo,
      evidence: result.evidence || [],
      reviewedBy: 'autopilot',
      catchUp,
      createdAt: result.created,
      checkedAt: new Date(now()).toISOString(),
      seconds,
    };
    try {
      await store.putRecord(record);
    } catch (e) {
      e.commentPosted = true; // the review is on the issue; don't let a retry post it twice
      throw e;
    }
    return { reviewed: true, record, label: posted.label, labelNote: posted.labelNote };
  }

  return { run };
}
