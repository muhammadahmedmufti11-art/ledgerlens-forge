// Forge entry points: Rovo agent actions and the issue panel resolver.
import Resolver from '@forge/resolver';
import * as jira from './adapters/jira.js';
import { loadPolicy } from './adapters/confluence.js';
import { llmExtract } from './adapters/llm.js';
import { createService } from './core/service.js';
import { summarize } from './core/rules.js';
import * as store from './adapters/store.js';
import { createAutopilot, autopilotProjects } from './core/autopilot.js';
import { buildStats } from './core/stats.js';

const service = createService({ jira, loadPolicy, llmExtract });
// Autopilot runs from an event with no user, so it reads Jira as the app.
const appService = createService({ jira: jira.asApp, loadPolicy, llmExtract });
const autopilot = createAutopilot({ service: appService, jira: jira.asApp, store, envProjects: process.env.AUTOPILOT_PROJECTS });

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

export async function postPolicyReview(payload) {
  try {
    return { ok: true, ...(await service.postReview(issueKeyFrom(payload))) };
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
    const [result, autopilotRecord] = await Promise.all([
      service.check(key, { fresh: payload?.fresh === true }),
      store.getRecord(key).catch(() => null),
    ]);
    return { ok: true, result, autopilot: autopilotRecord };
  } catch (e) {
    return failure(e);
  }
});

resolver.define('post', async ({ context }) => {
  try {
    return { ok: true, ...(await service.postReview(context?.extension?.issue?.key)) };
  } catch (e) {
    return failure(e);
  }
});

export const panelResolver = resolver.getDefinitions();

// ---------- Autopilot (trigger on avi:jira:created:issue) ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function autopilotHandler(event) {
  const key = event?.issue?.key;
  if (!key) return;
  // Files added on the create screen land a moment after the issue; give them time.
  await sleep(6000);
  try {
    const out = await autopilot.run(key, event?.issue?.fields?.project?.key);
    console.log(`Autopilot ${key}:`, out.skipped || `${out.record.verdictLabel} in ${out.record.seconds}s`);
  } catch (e) {
    console.error(`Autopilot failed on ${key}:`, e);
    await store.release(key).catch(() => {});
  }
}

// ---------- Spend Control project page ----------

const spend = new Resolver();

spend.define('overview', async ({ context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    const [audit, records, settings, canAdmin] = await Promise.all([
      service.audit(projectKey),
      store.listRecords(projectKey).catch(() => []),
      store.getSettings().catch(() => null),
      jira.canAdminProject(projectKey).catch(() => false),
    ]);
    const projects = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS);
    return {
      ok: true,
      projectKey,
      autopilotOn: projects.includes(projectKey),
      canAdmin,
      policySource: audit.policySource,
      policyNote: audit.policyNote,
      stats: buildStats(audit.results, records),
    };
  } catch (e) {
    return failure(e);
  }
});

spend.define('setAutopilot', async ({ payload, context }) => {
  try {
    const projectKey = context?.extension?.project?.key;
    if (!(await jira.canAdminProject(projectKey))) return { ok: false, error: 'Only a project admin can switch Autopilot on or off.' };
    const settings = await store.getSettings().catch(() => null);
    const current = autopilotProjects(settings, process.env.AUTOPILOT_PROJECTS).filter((p) => p !== projectKey);
    const projects = payload?.on ? [...current, projectKey] : current;
    await store.setSettings({ ...(settings || {}), projects });
    return { ok: true, autopilotOn: projects.includes(projectKey) };
  } catch (e) {
    return failure(e);
  }
});

export const spendResolver = spend.getDefinitions();
