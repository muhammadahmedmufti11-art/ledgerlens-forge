// Forge entry points: Rovo agent actions and the issue panel resolver.
import Resolver from '@forge/resolver';
import * as jira from './adapters/jira.js';
import { loadPolicy } from './adapters/confluence.js';
import { llmExtract } from './adapters/llm.js';
import { createService } from './core/service.js';
import { summarize } from './core/rules.js';

const service = createService({ jira, loadPolicy, llmExtract });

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
    return { ok: true, result: await service.check(context?.extension?.issue?.key, { fresh: payload?.fresh === true }) };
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
