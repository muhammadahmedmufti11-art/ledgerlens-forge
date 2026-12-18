// One-click demo for a fresh site: writes the sample HCP policy to Confluence (labelled so
// Daylight reads it), loads this year's earlier payments into the ledger, and raises the demo
// requests in the current Jira project, where Autopilot checks them as they arrive.
import api, { route } from '@forge/api';
import { DEFAULT_POLICY_PAGES, POLICY_TITLE } from '../data/default-policy.js';
import { demoRequests, demoHistoryRecords } from '../data/demo-requests.js';
import { policyLabel, policyPageId, resetPolicyCache } from './confluence.js';
import { createIssue } from './jira.js';
import * as store from './store.js';

const SPACE = { key: 'DLHCP', name: 'Daylight HCP Compliance' };
// Tries the app's own access first, then the signed-in admin's (some sites don't let an app
// create a space, while the admin who pressed Set up the demo can).
const conf = async (path, init = {}) => {
  const opts = { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) } };
  const res = await api.asApp().requestConfluence(path, opts);
  if (res.status !== 401 && res.status !== 403) return res;
  console.warn(`Confluence ${opts.method || 'GET'} as app: ${res.status}; trying as the user`);
  try {
    return await api.asUser().requestConfluence(path, opts);
  } catch (e) {
    return res;
  }
};

async function ok(res, what) {
  if (res.ok) return res.status === 204 ? null : res.json().catch(() => null);
  const body = await res.text().catch(() => '');
  throw Object.assign(new Error(`${what} failed (${res.status}) ${body.slice(0, 160)}`), { status: res.status });
}

async function space() {
  const own = await conf(route`/wiki/rest/api/space/${SPACE.key}`);
  if (own.ok) return own.json();
  const made = await conf(route`/wiki/rest/api/space`, { method: 'POST', body: JSON.stringify({ key: SPACE.key, name: SPACE.name }) });
  if (made.ok) return made.json();
  throw new Error(`Daylight couldn't create its "${SPACE.name}" Confluence space (${made.status}). Create a space with the key ${SPACE.key}, then press Set up the demo again.`);
}

/** Writes the HCP policy page once; returns its link. */
export async function ensurePolicyPage() {
  const existing = await policyPageId().catch(() => null);
  if (existing) return { created: false, id: existing };
  const s = await space();
  const spaceId = s.id || (await ok(await conf(route`/wiki/api/v2/spaces?keys=${SPACE.key}`), 'Reading the space')).results[0].id;
  const page = await ok(
    await conf(route`/wiki/api/v2/pages`, { method: 'POST', body: JSON.stringify({ spaceId: String(spaceId), status: 'current', title: POLICY_TITLE, body: { representation: 'storage', value: DEFAULT_POLICY_PAGES[0].body } }) }),
    'Writing the policy page'
  );
  await ok(await conf(route`/wiki/rest/api/content/${page.id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: policyLabel() }]) }), 'Labelling the policy page');
  resetPolicyCache();
  return { created: true, id: page.id };
}

/** Loads the earlier payments this year (only once). */
export async function seedHistory(today = new Date()) {
  const done = (await store.listPayments()).some((p) => p.issueKey === 'Earlier this year');
  if (done) return 0;
  const rows = demoHistoryRecords(today);
  for (const p of rows) await store.putPayment(p);
  return rows.length;
}

/** The date the demo requests use: a week from today, kept inside this year. */
export function demoWhen(today = new Date()) {
  let d = new Date(today.getTime() + 7 * 86400000);
  if (d.getUTCFullYear() !== today.getUTCFullYear()) d = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
}

/** Raises the next few demo requests that don't exist yet. */
export async function raiseRequests(projectKey, existingSummaries, max = 3) {
  const todo = demoRequests(demoWhen()).filter((r) => !existingSummaries.includes(r.summary)).slice(0, max);
  const made = [];
  for (const r of todo) made.push((await createIssue(projectKey, r.summary, r.text)).key);
  return { made, left: demoRequests(demoWhen()).filter((r) => !existingSummaries.includes(r.summary)).length - made.length };
}
