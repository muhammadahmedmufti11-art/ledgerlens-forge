// Forge key-value storage. The ledger: one record per payment to one clinician
// ("pay:<NPI>:<payment id>"), plus one record per request ("req:<issue key>") that lists its
// payments and its last verdict.
import { kvs, WhereConditions } from '@forge/kvs';

const PAY = 'pay:';
const REQ = 'req:';

async function all(prefix, max = 2000) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor && out.length < max);
  return out;
}

export const listPayments = () => all(PAY);
export const paymentsFor = (npi) => all(`${PAY}${npi}:`);
export const listRequests = () => all(REQ, 500);
export const getRequest = async (issueKey) => (await kvs.get(REQ + issueKey)) || null;

/**
 * Replaces a request's payments in the ledger. Payments without an NPI are not stored
 * (they only count when a meal is divided).
 */
export async function recordRequest(issueKey, result, status) {
  const prev = await getRequest(issueKey);
  for (const k of prev?.paymentKeys || []) await kvs.delete(k);
  const keep = ['planned', 'paid'].includes(status) ? (result.payments || []).filter((p) => p.npi && p.hcp) : [];
  const keys = [];
  for (const p of keep) {
    const key = `${PAY}${p.npi}:${p.id}`;
    await kvs.set(key, { ...p, issueKey, status, recordedAt: new Date().toISOString() });
    keys.push(key);
  }
  const rec = {
    issueKey,
    status,
    verdict: result.verdict,
    verdictKey: result.verdictKey,
    total: result.total,
    date: result.date,
    hcpName: result.hcpName,
    npi: result.npi,
    states: [...new Set((result.roster || []).flatMap((r) => r.states).concat(result.hcp?.licenseStates || []))],
    counts: result.counts,
    paymentKeys: keys,
    at: new Date().toISOString(),
  };
  await kvs.set(REQ + issueKey, rec);
  return rec;
}

/** Removes a request and its payments (used by Reset demo). */
export async function forgetRequest(issueKey) {
  const prev = await getRequest(issueKey);
  for (const k of prev?.paymentKeys || []) await kvs.delete(k);
  await kvs.delete(REQ + issueKey);
}

/** Writes a history payment directly (demo seeding of earlier small payments). */
export async function putPayment(p) {
  await kvs.set(`${PAY}${p.npi}:${p.id}`, p);
}

export async function deleteAllPayments() {
  for (const p of await all(PAY)) await kvs.delete(`${PAY}${p.npi}:${p.id}`);
  for (const r of await all(REQ)) await kvs.delete(REQ + r.issueKey);
}

export async function claim(key, minutes = 10) {
  try {
    await kvs.set(`claim:${key}`, { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: minutes * 60, unit: 'SECONDS' } });
    return true;
  } catch (e) {
    if (await kvs.get(`claim:${key}`)) return false;
    throw e;
  }
}

// The request as Compliance approved it (a fingerprint of who is paid, for what and how much),
// keyed by the changelog entry that added the "compliance-approved" label.
export const getApproval = async (issueKey) => (await kvs.get(`appr:${issueKey}`)) || null;
export async function setApproval(issueKey, approval) {
  await kvs.set(`appr:${issueKey}`, approval);
}

export async function getSettings() {
  return (await kvs.get('settings')) || { autopilotProjects: [] };
}
export async function setSettings(s) {
  await kvs.set('settings', s);
}
