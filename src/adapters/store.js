// Forge key-value storage: Autopilot's verdict records (for Spend Control) and settings.
import { kvs, WhereConditions } from '@forge/kvs';

const REC = 'verdict:';

export async function getRecord(issueKey) {
  return (await kvs.get(REC + issueKey)) || null;
}

export async function putRecord(rec) {
  await kvs.set(REC + rec.issueKey, rec);
}

/** Claims an issue so a retried event does not review it twice. Returns false if already claimed. */
export async function claim(issueKey) {
  const key = `claim:${issueKey}`;
  try {
    // Fails if the key exists, so two deliveries of the same event cannot both claim it.
    await kvs.set(key, { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 30, unit: 'DAYS' } });
    return true;
  } catch (e) {
    if (await kvs.get(key)) return false;
    throw e;
  }
}

export async function listRecords(projectKey, max = 300) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(`${REC}${projectKey}-`)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor && out.length < max);
  return out;
}

export async function getSettings() {
  return (await kvs.get('settings')) || null;
}

export async function setSettings(settings) {
  await kvs.set('settings', settings);
}

/** Lets a failed review be tried again by a later event. */
export async function release(issueKey) {
  await kvs.delete(`claim:${issueKey}`);
}

/** Bumped on every policy page edit, so every running function drops its cached policy. */
export async function putPolicyStamp(stamp) {
  await kvs.set('policy-stamp', stamp);
}

export async function getPolicyStamp() {
  return (await kvs.get('policy-stamp')) || null;
}

/** The last policy edit that re-checked this project's open requests (for the Spend Control banner). */
export async function putPolicyChange(projectKey, change) {
  await kvs.set(`policy-change:${projectKey}`, change);
}

export async function getPolicyChange(projectKey) {
  return (await kvs.get(`policy-change:${projectKey}`)) || null;
}

export async function clearPolicyChange(projectKey) {
  await kvs.delete(`policy-change:${projectKey}`);
}
