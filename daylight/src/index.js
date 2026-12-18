// Forge entry points: Rovo agent actions, MCP tools, the issue panel and Sunshine Desk
// resolvers, and Autopilot (checks a request when it is raised and again when it changes,
// for example when the sign-in sheet is attached).
import Resolver from '@forge/resolver';
import * as jira from './adapters/jira.js';
import * as nppes from './adapters/nppes.js';
import * as store from './adapters/store.js';
import { loadPolicy, resetPolicyCache } from './adapters/confluence.js';
import { ensurePolicyPage, seedHistory, raiseRequests } from './adapters/demo.js';
import { createService } from './core/service.js';
import { summarize } from './core/review.js';
import { commentAdf } from './core/report.js';
import { STATE_RULES, CODE_BASELINE } from './core/statelaw.js';
import { isValidNpi } from './core/npi.js';
import { demoRequests, ordinaryWeekday } from './data/demo-requests.js';
import { APPROVED_LABEL, checkApproval, requestFingerprint, validateBooking } from './core/approval.js';

export { APPROVED_LABEL };

const service = createService({ jira, nppes, loadPolicy, store });

const LABEL = { block: 'daylight-blocked', review: 'daylight-review', clear: 'daylight-clear' };
const ledgerStatusFor = (verdictKey) => (verdictKey === 'block' ? 'blocked' : 'planned');

function issueKeyFrom(payload) {
  const ctx = payload?.context || {};
  const typed = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
  if (typed && /^[A-Z][A-Z0-9_]+-\d+$/.test(typed)) return typed;
  return ctx.jira?.issueKey || ctx.issueKey || ctx.extension?.issue?.key || '';
}

function failure(e) {
  if (e?.name === 'NeedsAuthenticationError') throw e;
  console.error(e);
  const reason = e.status === 401 ? 'Open the Daylight panel on any issue once to allow access, then try again.' : e.status === 404 ? 'That issue does not exist or you cannot see it.' : e.status === 403 ? 'You do not have permission to do that.' : e.message;
  return { ok: false, error: reason };
}

// Smaller result for the agent and MCP clients: everything needed to answer, nothing more.
function compact(r) {
  return {
    verdict: r.verdict,
    hcp: r.hcpName,
    npi: r.npi,
    date: r.date,
    programYear: r.programYear,
    total: r.total,
    tier: r.tier,
    payments: r.lines.map((l) => ({ what: l.text, amount: l.amount, nature: l.nature, perPerson: l.natureKey === 'food' ? l.perPerson : undefined })),
    findings: r.checks.filter((c) => c.status !== 'pass').map((c) => ({ status: c.status, area: c.area, text: c.text, source: c.citation || undefined, link: c.url || undefined })),
    perPerson: r.roster ? r.roster.map((x) => ({ name: x.name, npi: x.npi, states: x.states, share: x.share, cms: x.federal, result: x.worst })) : undefined,
    policySource: r.policySource,
    paymentsReadBy: r.linesFrom === 'agent' ? 'the agent (structured lines), checked by the rules' : 'the rules (from the text)',
    demoClinicians: r.demoRegistry || undefined,
    note: 'Decision aid, not legal advice.',
  };
}

// ---------- Rovo actions and MCP tools ----------

export async function checkHcpEngagement(payload) {
  try {
    const text = typeof payload?.request === 'string' ? payload.request.trim() : '';
    const key = issueKeyFrom(payload);
    if (!text && !key) return { ok: false, error: 'Give an issue key, or describe the planned payment with the clinician name and NPI.' };
    let lines = null;
    if (payload?.lines) {
      try {
        const v = typeof payload.lines === 'string' ? JSON.parse(payload.lines) : payload.lines;
        lines = Array.isArray(v) ? v : Array.isArray(v?.lines) ? v.lines : null;
      } catch {
        lines = null; // fall back to reading the text
      }
    }
    const r = text ? await service.checkText(text, { lines }) : await service.checkIssue(key);
    return { ok: true, summary: summarize(r), result: compact(r) };
  } catch (e) {
    return failure(e);
  }
}

export async function lookupHcp(payload) {
  try {
    const npi = String(payload?.npi || '').replace(/\D/g, '');
    if (npi) {
      if (!isValidNpi(npi)) return { ok: true, npi, valid: false, note: 'This NPI fails the check digit, so it is mistyped.' };
      const h = await nppes.lookupNpi(npi);
      if (!h) return { ok: false, error: 'The NPI registry could not be reached. Try again shortly.' };
      return { ok: true, valid: true, clinician: h, note: 'License states are as reported to the NPI registry, not a license check.' };
    }
    if (!payload?.lastName) return { ok: false, error: 'Give an NPI, or a last name (with first name and state if known).' };
    const known = await service.findKnown({ firstName: payload.firstName, lastName: payload.lastName, state: payload.state });
    if (known.length) {
      return { ok: true, matches: known, source: 'Clinicians your company already pays (spend ledger and demo records)', note: known.some((k) => k.demo) ? 'These are fictional demo records. Use the NPI with check-hcp-engagement or hcp-spend-ledger.' : 'Use the NPI with check-hcp-engagement or hcp-spend-ledger.' };
    }
    const list = await nppes.searchByName({ firstName: payload.firstName, lastName: payload.lastName, state: payload.state });
    return { ok: true, matches: list.slice(0, 10), note: list.length ? 'Confirm the NPI with the clinician before paying.' : 'No match in the NPI registry.' };
  } catch (e) {
    return failure(e);
  }
}

export async function hcpSpendLedger(payload) {
  try {
    const npi = String(payload?.npi || '').replace(/\D/g, '');
    if (!npi) return { ok: false, error: 'Give the clinician NPI.' };
    return { ok: true, ...(await service.hcpLedger(npi, payload?.year ? Number(payload.year) : undefined)) };
  } catch (e) {
    return failure(e);
  }
}

export async function stateRules(payload) {
  const s = String(payload?.state || '').trim().toUpperCase().slice(0, 2);
  if (s && STATE_RULES[s]) {
    const r = STATE_RULES[s];
    return { ok: true, state: s, name: r.name, summary: r.summary, citation: r.citation, appliesTo: r.appliesTo, follows: r.basis === 'practice' ? 'where the clinician practises' : 'where the clinician is licensed', note: 'Decision aid, not legal advice. Values can be overridden on your HCP policy page.' };
  }
  return {
    ok: true,
    note: s ? `${s} has no state gift or disclosure law in Daylight's rules beyond the federal Sunshine Act and the industry codes.` : 'States with laws beyond the federal Sunshine Act:',
    states: Object.entries(STATE_RULES).map(([k, r]) => ({ state: k, name: r.name, summary: r.summary, citation: r.citation })),
    everywhere: { name: CODE_BASELINE.name, citation: CODE_BASELINE.citation, rules: 'No entertainment or recreation; no non-educational gifts; no alcohol at speaker programs; no meals for spouses or guests.' },
  };
}

export async function openPaymentsExport(payload) {
  try {
    const x = await service.exportYear(payload?.year ? Number(payload.year) : undefined);
    const lines = x.csv.split('\n');
    return { ok: true, programYear: x.programYear, rows: x.rows, recipients: x.recipients, total: x.total, dueBy: x.due, csv: lines.slice(0, 41).join('\n'), truncated: lines.length > 41 ? 'Showing the first 40 rows. The Sunshine Desk export has them all.' : undefined };
  } catch (e) {
    return failure(e);
  }
}

async function postReview(issueKey, r) {
  await jira.addComment(issueKey, commentAdf(r));
  await jira.setLabel(issueKey, LABEL[r.verdictKey], r.labels || []);
}

export async function postSunshineReview(payload) {
  try {
    const key = issueKeyFrom(payload);
    if (!key) return { ok: false, error: 'Which request? Give its issue key.' };
    if (!(await jira.canComment(key))) return { ok: false, error: 'You cannot comment on that issue.' };
    const r = await service.checkIssue(key);
    await postReview(key, r);
    await store.recordRequest(key, r, ledgerStatusFor(r.verdictKey));
    return { ok: true, posted: true, verdict: r.verdict };
  } catch (e) {
    return failure(e);
  }
}

// ---------- Issue panel ----------

const panel = new Resolver();
panel.define('check', async ({ context }) => {
  try {
    const key = context?.extension?.issue?.key;
    const r = await service.checkIssue(key);
    const ledger = r.npi && r.hcp?.found ? await service.hcpLedger(r.npi, r.programYear).catch(() => null) : null;
    return { ok: true, result: r, ledger };
  } catch (e) {
    return failure(e);
  }
});
panel.define('example', async ({ context }) => {
  try {
    const key = context?.extension?.issue?.key;
    const d = ordinaryWeekday(new Date(Date.now() + 21 * 86400000)).toISOString().slice(0, 10);
    await jira.setDescription(
      key,
      `Lunch and learn for Dr. Samuel Whitfield (NPI 1900000054) on ${d} at the clinic in Austin, TX.\nLunch $180 for 6 attendees, no alcohol.\nSigned agreement attached.`
    );
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
});
panel.define('record', async ({ payload, context }) => {
  try {
    const key = context?.extension?.issue?.key;
    if (!(await jira.canComment(key))) return { ok: false, error: 'You need permission to comment on this issue to change its ledger entry.' };
    const r = await service.checkIssue(key);
    if (payload.status === 'paid' && r.verdictKey === 'block') return { ok: false, error: 'A blocked request cannot be marked as paid. Fix what blocks it first.' };
    if (payload?.status === 'paid' && r.verdictKey === 'review') {
      const a = await approvalFor(key, r);
      if (!a.ok) return { ok: false, error: `${a.message} Then it can be marked as paid.` };
    }
    return { ok: true, record: await store.recordRequest(key, r, payload.status) };
  } catch (e) {
    return failure(e);
  }
});
panel.define('post', async ({ context }) => postSunshineReview({ issueKey: context?.extension?.issue?.key }));
export const panelResolver = panel.getDefinitions();

// ---------- Sunshine Desk (project page) ----------

const desk = new Resolver();
const projectOf = (context) => context?.extension?.project?.key;
desk.define('desk', async ({ payload, context }) => {
  try {
    const settings = await store.getSettings();
    const pk = projectOf(context);
    const d = await service.desk(payload?.year ? Number(payload.year) : undefined);
    const policy = await loadPolicy();
    return { ok: true, desk: d, approverGroups: settings.approverGroups || [], autopilot: (settings.autopilotProjects || []).includes(pk), isAdmin: await jira.canAdminProject(pk).catch(() => false), policySource: policy.source, policyNote: policy.note || null, policyUrl: policy.policy?.url || '', policyTitle: policy.policy?.pageTitle || '' };
  } catch (e) {
    return failure(e);
  }
});
desk.define('hcp', async ({ payload }) => hcpSpendLedger(payload));
desk.define('export', async ({ payload }) => {
  try {
    return { ok: true, ...(await service.exportYear(payload?.year ? Number(payload.year) : undefined)) };
  } catch (e) {
    return failure(e);
  }
});
desk.define('autopilot', async ({ payload, context }) => {
  try {
    const pk = projectOf(context);
    if (!(await jira.canAdminProject(pk))) return { ok: false, error: 'Only a project admin can switch Autopilot on or off.' };
    const s = await store.getSettings();
    const set = new Set(s.autopilotProjects || []);
    payload?.on ? set.add(pk) : set.delete(pk);
    await store.setSettings({ ...s, autopilotProjects: [...set] });
    return { ok: true, on: !!payload?.on };
  } catch (e) {
    return failure(e);
  }
});
desk.define('setupDemo', async ({ context }) => {
  try {
    const pk = projectOf(context);
    if (!(await jira.canAdminProject(pk))) return { ok: false, error: 'Only a project admin can set up the demo.' };
    const page = await ensurePolicyPage();
    const seeded = await seedHistory();
    const s = await store.getSettings();
    if (!(s.autopilotProjects || []).includes(pk)) await store.setSettings({ ...s, autopilotProjects: [...(s.autopilotProjects || []), pk] });
    const issues = await jira.asUser.projectIssues(pk, 100);
    const existing = issues.map((i) => i.fields?.summary);
    resetPolicyCache();
    const raised = await raiseRequests(pk, existing);
    // Demo requests that are already in the project but not in the ledger (for example after
    // Clear the ledger) get checked again too, so the desk and the comments line up.
    const demoSummaries = new Set(demoRequests('x').map((r) => r.summary));
    const unchecked = [];
    for (const i of issues) if (demoSummaries.has(i.fields?.summary) && !(await store.getRequest(i.key))) unchecked.push(i.key);
    // Different clinicians per request (blocked ones keep nothing in the ledger), so the checks
    // can run side by side and the button stays well inside the time Jira gives it.
    const toCheck = [...new Set([...raised.made, ...unchecked.slice(0, 5)])];
    await Promise.all(toCheck.map((key) => reviewIssue(key).catch((e) => console.error(`Demo review failed on ${key}:`, e.message))));
    return { ok: true, policyCreated: page.created, seeded, raised: raised.made, rechecked: unchecked.slice(0, 5), left: raised.left, raisedAsYou: raised.raisedBy.includes('user'), total: demoRequests('x').length };
  } catch (e) {
    return failure(e);
  }
});
desk.define('approvers', async ({ payload, context }) => {
  try {
    if (!(await jira.canAdminProject(projectOf(context)))) return { ok: false, error: 'Only a project admin can change who signs off.' };
    const groups = String(payload?.groups || '').split(',').map((g) => g.trim()).filter(Boolean).slice(0, 10);
    const s = await store.getSettings();
    await store.setSettings({ ...s, approverGroups: groups });
    return { ok: true, groups };
  } catch (e) {
    return failure(e);
  }
});
desk.define('resetLedger', async ({ context }) => {
  try {
    if (!(await jira.canAdminProject(projectOf(context)))) return { ok: false, error: 'Only a project admin can clear the ledger.' };
    await store.deleteAllPayments();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
});
export const deskResolver = desk.getDefinitions();

// ---------- Autopilot ----------

async function autopilotOn(projectKey) {
  const env = String(process.env.DAYLIGHT_PROJECTS || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const s = await store.getSettings();
  return env.includes(projectKey) || (s.autopilotProjects || []).includes(projectKey);
}

// Checks one request, comments the verdict and records it in the ledger. Used by the trigger
// and by the demo setup (issues the app raises itself do not fire the trigger).
async function reviewIssue(key) {
  const r = await service.checkIssue(key, { asApp: true });
  // A compliance approval is pinned to the request as it stood when the label was added.
  if (r.verdictKey === 'review' && (r.labels || []).includes(APPROVED_LABEL)) await approvalFor(key, r).catch((e) => console.warn(`Approval check on ${key}:`, e.message));
  const text = `${r.summary}`;
  // Only requests that name a clinician or a sign-in sheet are payment requests.
  if (!r.npi && !r.roster && !/\bNPI\b|attendees|honorari|speaker|consult|lunch|dinner/i.test(text)) return null;
  const prev = await store.getRequest(key);
  if (prev && prev.verdictKey === r.verdictKey && prev.total === r.total && (prev.counts?.block || 0) === r.counts.block) {
    await store.recordRequest(key, r, prev.status === 'paid' ? 'paid' : ledgerStatusFor(r.verdictKey));
    return r; // nothing new to say
  }
  await postReview(key, r);
  await store.recordRequest(key, r, prev?.status === 'paid' && r.verdictKey !== 'block' ? 'paid' : ledgerStatusFor(r.verdictKey));
  return r;
}

export async function autopilotHandler(event) {
  const issue = event?.issue;
  const key = issue?.key;
  const pk = issue?.fields?.project?.key || String(key || '').split('-')[0];
  if (!key || !(await autopilotOn(pk))) return;
  const stamp = issue?.fields?.updated || event?.timestamp || Date.now();
  if (!(await store.claim(`${key}:${stamp}`))) return;
  try {
    await reviewIssue(key);
  } catch (e) {
    console.error(`Autopilot failed on ${key}:`, e.message);
  }
}

// ---------- Compliance approval ----------

/**
 * Whether a request that needs review has a valid compliance sign-off: the label
 * "compliance-approved", added by someone other than the requester (and by a Compliance approver
 * when Daylight's settings name them), on the request as it still stands.
 */
async function approvalFor(key, r) {
  const [histories, stored, settings] = await Promise.all([jira.changelog(key), store.getApproval(key), store.getSettings()]);
  const a = await checkApproval({
    labels: r.labels,
    reporterId: r.reporterId,
    creatorId: r.creatorId,
    histories,
    stored,
    settings,
    fingerprint: requestFingerprint(r),
    total: r.total,
    isInGroups: (accountId, groups) => jira.inAnyGroup(accountId, groups),
  });
  if (a.ok && a.capture) await store.setApproval(key, a.capture);
  return a;
}

// ---------- Workflow validator ----------
// Attached to the "book it" transitions of the request workflow (for example To Do -> In Progress
// or -> Done). Daylight checks the request again as it stands now: Blocked requests cannot move on;
// requests that need review move on only with a valid compliance sign-off (see approvalFor). This
// is what makes the verdict a control, not just a label. Anything Daylight cannot check is refused.
export async function bookingValidator(args) {
  return validateBooking(args, { checkIssue: (key) => service.checkIssue(key, { asApp: true }), approvalFor });
}
