// Forge entry points: Rovo agent actions and the issue panel resolver.
import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import * as jira from './adapters/jira.js';
import { loadPolicy, resetPolicyCache, policyPageInfo, setPolicyStampReader } from './adapters/confluence.js';
import { ensurePolicyPages, raiseDemoRequests } from './adapters/demo.js';
import { llmExtract } from './adapters/llm.js';
import { createService } from './core/service.js';
import { summarize, approverFor } from './core/rules.js';
import * as store from './adapters/store.js';
import { createAutopilot, autopilotProjects, claimKeyFor } from './core/autopilot.js';
import { buildStats } from './core/stats.js';
import { createRecheck, changeStillRelevant } from './core/recheck.js';

const loadKnown = (projectKey) => store.listRecords(projectKey);
setPolicyStampReader(() => store.getPolicyStamp());
const service = createService({ jira, loadPolicy, llmExtract, loadKnown });
// Autopilot runs from an event with no user, so it reads Jira as the app.
const appService = createService({ jira: jira.asApp, loadPolicy, llmExtract, loadKnown });
const autopilot = createAutopilot({ service: appService, jira: jira.asApp, store, envProjects: process.env.AUTOPILOT_PROJECTS });
const recheck = createRecheck({ service: appService, jira: jira.asApp, store });

// Rovo passes the inputs it extracted plus a `context` object. Prefer the issue the user
// is looking at; fall back to the key the model extracted from the conversation.
function issueKeyFrom(payload) {
  const ctx = payload?.context || {};
  const fromCtx = ctx.jira?.issueKey || ctx.issueKey || ctx.extension?.issue?.key;
  const typed = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
  const key = typed && /^[A-Z][A-Z0-9_]+-\d+$/.test(typed) ? typed : fromCtx;
  return key || '';
}

function projectKeyFrom(payload) {
  const ctx = payload?.context || {};
  const typed = typeof payload?.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : '';
  return typed || ctx.jira?.projectKey || ctx.projectKey || (issueKeyFrom(payload).split('-')[0] || '');
}

function failure(e) {
  // Let Forge ask the user to allow access instead of showing an error.
  if (e?.name === 'NeedsAuthenticationError') throw e;
  console.error(e);
  const reason = e.status === 401 ? 'Open the LedgerLens panel on any issue once to allow access, then try again.' : e.status === 404 ? 'That issue does not exist or you cannot see it.' : e.status === 403 ? 'You do not have permission to do that.' : e.message;
  return { ok: false, error: reason };
}

// ---------- Rovo actions ----------

export async function checkExpenseRequest(payload) {
  try {
    const result = await service.check(issueKeyFrom(payload));
    return { ok: true, summary: summarize(result), result };
  } catch (e) {
    return failure(e);
  }
}

export async function searchFinancePolicy(payload) {
  try {
    return { ok: true, ...(await service.searchPolicy(String(payload?.question || ''))) };
  } catch (e) {
    return failure(e);
  }
}

export async function findDuplicateRequests(payload) {
  try {
    const r = await service.check(issueKeyFrom(payload));
    return { ok: true, issueKey: r.issueKey, duplicates: r.duplicates, splitPurchase: r.split };
  } catch (e) {
    return failure(e);
  }
}

async function mustComment(issueKey) {
  if (!(await jira.canComment(issueKey))) {
    const e = new Error(`You don't have permission to comment on ${issueKey}, so LedgerLens can't post a review there for you.`);
    throw e;
  }
}

export async function postPolicyReview(payload) {
  try {
    const key = issueKeyFrom(payload);
    await mustComment(key);
    return { ok: true, ...(await service.postReview(key)) };
  } catch (e) {
    return failure(e);
  }
}

export async function policyChanges(payload) {
  try {
    const projectKey = projectKeyFrom(payload);
    if (!projectKey) throw new Error('Name a Jira project, like FIN.');
    const records = await store.listRecords(projectKey).catch(() => []);
    const change = changeStillRelevant(await store.getPolicyChange(projectKey), records);
    if (!change) return { ok: true, projectKey, change: null, note: `No policy page has been edited since Autopilot started watching ${projectKey}.` };
    return {
      ok: true,
      projectKey,
      change: {
        page: change.page,
        version: change.version ?? null,
        url: change.url || null,
        at: change.at,
        requestsRechecked: change.checked ?? null,
        verdictsChanged: (change.flips || []).map((f) => ({ issueKey: f.issueKey, summary: f.summary, from: f.from, to: f.to, usdAmount: f.usdAmount ?? null })),
        releasedUsd: change.released || 0,
        newlyHeldUsd: change.held || 0,
      },
    };
  } catch (e) {
    return failure(e);
  }
}

export async function triageRequests(payload) {
  try {
    const max = Math.min(50, parseInt(payload?.maxResults, 10) || 15);
    return { ok: true, ...(await service.triage(projectKeyFrom(payload), max)) };
  } catch (e) {
    return failure(e);
  }
}

// ---------- Issue panel ----------

const resolver = new Resolver();

resolver.define('check', async ({ payload, context }) => {
  try {
    const key = context?.extension?.issue?.key;
    const [result, record, settings] = await Promise.all([
      service.check(key, { fresh: payload?.fresh === true }),
      store.getRecord(key).catch(() => null),
      store.getSettings().catch(() => null),
    ]);
    const approverAccountId = approverFor(settings?.approvers, result.approver);
    return { ok: true, result, autopilot: record?.reviewedBy === 'autopilot' ? record : null, approverAccountId };
  } catch (e) {
    return failure(e);
  }
});

resolver.define('post', async ({ context }) => {
  try {
    const key = context?.extension?.issue?.key;
    await mustComment(key);
    const result = await service.check(key);
    const out = await service.postReview(key, { result });
    // Keep an audit record of manual reviews too (Autopilot's own record is left as it is).
    if (!(await store.getRecord(key).catch(() => null))) {
      await store
        .putRecord({
          issueKey: key,
          projectKey: result.projectKey,
          summary: result.summary,
          verdict: result.verdict,
          verdictLabel: result.verdictLabel,
          approver: result.approver,
          amount: result.request.amount,
          currency: result.request.currency,
          usdAmount: result.usdAmount ?? null,
          category: result.request.category,
          evidence: result.evidence || [],
          createdAt: result.created,
          checkedAt: new Date().toISOString(),
          seconds: null,
          reviewedBy: context?.accountId || 'user',
        })
        .catch((e) => console.warn('Audit record not saved:', e.message));
    }
    return { ok: true, ...out };
  } catch (e) {
    return failure(e);
  }
});

export const panelResolver = resolver.getDefinitions();

// ---------- Autopilot (trigger on avi:jira:created:issue) ----------

export async function autopilotHandler(event) {
  const key = event?.issue?.key;
  if (!key) return;
  try {
    const out = await autopilot.run(key, event?.issue?.fields?.project?.key, { issueId: event?.issue?.id });
    console.log(`Autopilot ${key}:`, out.skipped || `${out.record.verdictLabel} in ${out.record.seconds}s`);
  } catch (e) {
    console.error(`Autopilot failed on ${key}:`, e);
    // Let a redelivered event try again, unless the review comment already went out.
    if (!e.commentPosted) await store.release(claimKeyFor(key, event?.issue?.id)).catch(() => {});
  }
}

// ---------- Policy watch (trigger on avi:confluence:updated:page) ----------
// Someone edits a finance-policy page: every open request Autopilot reviewed is checked
// against the new version, and the ones whose verdict changes get a comment saying why.

const recheckQueue = new Queue({ key: 'policy-recheck' });

// The trigger only decides whether the edited page is policy, then hands each Autopilot
// project to the queue, whose consumer has time to check every open request.
export async function policyWatchHandler(event) {
  const pageId = event?.content?.id;
  if (!pageId) return;
  try {
    const info = await policyPageInfo(pageId);
    if (!info.isPolicy) return;
    const settings = await store.getSettings().catch(() => null);
    const projects = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS);
    const change = { page: info.page, version: info.version, url: info.url };
    // Every running copy of the app drops its cached policy on its next read.
    await store.putPolicyStamp({ pageId: String(pageId), version: info.version ?? null, at: new Date().toISOString() }).catch((e) => console.warn(`Could not bump the policy stamp: ${e.message}`));
    if (projects.length) await recheckQueue.push(projects.map((projectKey) => ({ body: { projectKey, change } })));
  } catch (e) {
    console.error(`Policy watch failed on page ${pageId}:`, e);
  }
}

export async function policyRecheckConsumer(event) {
  const { projectKey, change, done = [], earlier = [] } = event?.body || {};
  if (!projectKey || !change) return;
  resetPolicyCache();
  const out = await recheck.run(projectKey, change, { budgetMs: 240000, skip: done });
  // The banner sums every part of a long re-check, not just the last one.
  const runs = [...earlier, { flips: out.flips, checked: out.checked }];
  await store.putPolicyChange(projectKey, recheck.summarizeChange(change, runs));
  console.log(`Policy ${change.page} v${change.version}: ${projectKey} re-checked ${out.checked.length}, ${out.flips.length} changed, ${out.remaining.length} left`);
  // Out of time with requests left: hand the rest to a fresh run.
  if (out.remaining.length && out.checked.length) {
    await recheckQueue.push([{ body: { projectKey, change, done: [...done, ...out.checked], earlier: runs } }]);
  }
}

// ---------- Spend Control project page ----------

const spend = new Resolver();

spend.define('overview', async ({ context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    const records = await store.listRecords(projectKey).catch(() => []);
    const known = Object.fromEntries(records.map((r) => [r.issueKey, r]));
    const [audit, settings, canAdmin, roles, policyChange] = await Promise.all([
      service.audit(projectKey, 100, { known }),
      store.getSettings().catch(() => null),
      jira.canAdminProject(projectKey, context?.accountId).catch((e) => { if (e?.name === 'NeedsAuthenticationError') throw e; return false; }),
      service.approverRoles().catch(() => []),
      store.getPolicyChange(projectKey).catch(() => null),
    ]);
    const liveChange = changeStillRelevant(policyChange, records);
    const projects = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS);
    const reviewed = new Set(records.map((r) => r.issueKey));
    return {
      ok: true,
      projectKey,
      unreviewed: audit.results.filter((r) => r.open && !reviewed.has(r.issueKey)).length,
      autopilotOn: projects.includes(projectKey),
      canAdmin,
      policySource: audit.policySource,
      policyNote: audit.policyNote,
      stats: buildStats(audit.results, records),
      roles,
      approvers: settings?.approvers || {},
      policyChange: liveChange,
      policyConflicts: audit.policyConflicts || [],
      auditTrail: records
        .filter((r) => r.checkedAt)
        .sort((a, b) => Date.parse(b.changedBy?.at || b.checkedAt) - Date.parse(a.changedBy?.at || a.checkedAt))
        .slice(0, 100),
    };
  } catch (e) {
    return failure(e);
  }
});

spend.define('setAutopilot', async ({ payload, context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    if (!(await jira.canAdminProject(projectKey, context?.accountId))) return { ok: false, error: 'Only a project admin can switch Autopilot on or off.' };
    const settings = await store.getSettings().catch(() => null);
    const current = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS).filter((p) => p !== projectKey);
    const projects = payload?.on ? [...current, projectKey] : current;
    await store.setSettings({ ...(settings || {}), projects });
    return { ok: true, autopilotOn: projects.includes(projectKey) };
  } catch (e) {
    return failure(e);
  }
});

spend.define('saveApprovers', async ({ payload, context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    if (!(await jira.canAdminProject(projectKey, context?.accountId))) return { ok: false, error: 'Only a project admin can change approvers.' };
    const settings = (await store.getSettings().catch(() => null)) || {};
    const approvers = {};
    for (const [role, id] of Object.entries(payload?.approvers || {})) if (typeof id === 'string' && id) approvers[String(role)] = id;
    // Keep the project list as it is: autopilotProjects() falls back to the default when none was saved.
    const projects = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS);
    await store.setSettings({ ...settings, projects, approvers });
    return { ok: true, approvers };
  } catch (e) {
    return failure(e);
  }
});

// Review open requests that have no LedgerLens review yet, a few per call, so each call
// stays well inside the function time limit; the page calls again until none are left.
// catchUp marks reviews of requests raised before Autopilot was on (no time-to-verdict).
async function reviewPending(projectKey, { catchUp }) {
  const started = Date.now();
  const [open, records] = await Promise.all([jira.asApp.openProjectIssues(projectKey, 50), store.listRecords(projectKey).catch(() => [])]);
  const recById = new Map(records.map((r) => [r.issueKey, r.issueId]));
  const ids = new Map(open.map((i) => [i.key, i.id]));
  const done = new Set(open.filter((i) => recById.has(i.key) && (!recById.get(i.key) || recById.get(i.key) === i.id)).map((i) => i.key));
  const todo = open.map((i) => i.key).filter((k) => !done.has(k)).reverse(); // oldest first
  let reviewed = 0;
  for (const key of todo) {
    if (reviewed >= 3 || Date.now() - started > 12000) break;
    const out = await autopilot.run(key, projectKey, { catchUp, issueId: ids.get(key) });
    if (out.reviewed) reviewed++;
    else done.add(key);
  }
  return { reviewed, remaining: Math.max(0, todo.length - reviewed - todo.filter((k) => done.has(k)).length) };
}

spend.define('catchUp', async ({ context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    if (!(await jira.canAdminProject(projectKey, context?.accountId))) return { ok: false, error: 'Only a project admin can do this.' };
    return { ok: true, ...(await reviewPending(projectKey, { catchUp: true })) };
  } catch (e) {
    return failure(e);
  }
});

// One-click demo for judges and first-time admins. The page calls 'policy' once, then
// 'requests' until none remain, then 'review' until none remain. The Autopilot trigger
// ignores events the app itself causes, so the demo runs Autopilot on its own requests.
spend.define('setupDemo', async ({ payload, context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    if (!(await jira.canAdminProject(projectKey, context?.accountId))) return { ok: false, error: 'Only a project admin can set up the demo.' };
    if (payload?.stage === 'policy') {
      const policy = await ensurePolicyPages(projectKey);
      resetPolicyCache();
      await store.clearPolicyChange(projectKey).catch(() => {});
      const settings = (await store.getSettings().catch(() => null)) || {};
      const projects = [...new Set([...autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS), projectKey])];
      const approvers = { ...(settings.approvers || {}) };
      if (context?.accountId) for (const role of await service.approverRoles().catch(() => [])) approvers[role] = approvers[role] || context.accountId;
      await store.setSettings({ ...settings, projects, approvers });
      return { ok: true, policy };
    }
    if (payload?.stage === 'review') return { ok: true, ...(await reviewPending(projectKey, { catchUp: false })) };
    return { ok: true, ...(await raiseDemoRequests(projectKey)) };
  } catch (e) {
    return failure(e);
  }
});

export const spendResolver = spend.getDefinitions();
