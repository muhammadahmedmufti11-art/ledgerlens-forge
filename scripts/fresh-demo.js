// Prepares a fresh-install test on our own site: takes the policy label off the existing policy
// pages (so LedgerLens behaves as on a new site) and makes an empty Jira project for the demo.
// FRESH_ACTION=unlabel|relabel, FRESH_PAGES=comma-separated page ids, FRESH_PROJECT=key to create.
import { call, requireEnv } from './atlassian-http.js';

requireEnv();
const label = process.env.POLICY_LABEL || 'finance-policy';
const action = process.env.FRESH_ACTION || 'unlabel';
const pages = String(process.env.FRESH_PAGES || '').split(',').map((s) => s.trim()).filter(Boolean);

for (const id of pages) {
  try {
    if (action === 'relabel') await call(`/wiki/rest/api/content/${id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: label }]) });
    else await call(`/wiki/rest/api/content/${id}/label/${encodeURIComponent(label)}`, { method: 'DELETE' });
    console.log(`${action} page ${id}: done`);
  } catch (e) {
    console.log(`${action} page ${id}: ${e.message}`);
  }
}

const key = (process.env.FRESH_PROJECT || '').trim().toUpperCase();
if (key && process.env.FRESH_RECREATE === 'true') {
  // Only a test project this script made (named "Spend Requests") is ever deleted.
  const old = await call(`/rest/api/3/project/${key}`).catch(() => null);
  if (old && old.name === (process.env.FRESH_PROJECT_NAME || 'Spend Requests')) {
    await call(`/rest/api/3/project/${key}?enableUndo=false`, { method: 'DELETE' });
    console.log(`Deleted test project ${key}.`);
    await new Promise((r) => setTimeout(r, 15000));
  } else if (old) {
    console.log(`Not deleting ${key}: it isn't a test project made by this script.`);
    process.exit(1);
  }
}
if (key) {
  const have = await call(`/rest/api/3/project/${key}`).catch(() => null);
  if (have) console.log(`Project ${key} already exists.`);
  else {
    const me = await call('/rest/api/3/myself');
    const made = await call('/rest/api/3/project', {
      method: 'POST',
      body: JSON.stringify({
        key,
        name: process.env.FRESH_PROJECT_NAME || 'Spend Requests',
        projectTypeKey: 'business',
        projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking',
        leadAccountId: me.accountId,
        assigneeType: 'UNASSIGNED',
      }),
    });
    console.log(`Created project ${key} (id ${made.id}).`);
  }
}
