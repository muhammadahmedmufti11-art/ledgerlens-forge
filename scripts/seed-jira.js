// Creates the demo finance requests (with small placeholder receipts) in a Jira project, making the project if needed.
// Usage: ATLASSIAN_SITE=... ATLASSIAN_EMAIL=... ATLASSIAN_API_TOKEN=... PROJECT_KEY=FIN ISSUE_TYPE=Task npm run seed:jira
// For a Jira Service Management project, set ISSUE_TYPE to the request's issue type (often "Service Request").
import { DEMO_REQUESTS, LIVE_REQUEST } from '../demo/requests.js';
import { call, requireEnv } from './atlassian-http.js';

requireEnv();
const { PROJECT_KEY = 'FIN', PROJECT_NAME = 'Finance Requests', ISSUE_TYPE = 'Task', SEED_ONLY } = process.env;
const adf = (s) => ({ type: 'doc', version: 1, content: s.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) });

let project = null;
try {
  project = await call(`/rest/api/3/project/${PROJECT_KEY}`);
} catch (e) {
  if (e.status !== 404) throw e;
}
if (!project) {
  const me = await call('/rest/api/3/myself');
  const templates = [
    ['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking'],
    ['software', 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic'],
  ];
  for (const [type, template] of templates) {
    try {
      await call('/rest/api/3/project', {
        method: 'POST',
        body: JSON.stringify({ key: PROJECT_KEY, name: PROJECT_NAME, projectTypeKey: type, projectTemplateKey: template, leadAccountId: me.accountId }),
      });
      console.log(`Created ${type} project ${PROJECT_KEY}`);
      break;
    } catch (e) {
      console.log(`Project create with ${template} failed: ${e.message}`);
    }
  }
  const made = await call(`/rest/api/3/project/${PROJECT_KEY}`).catch(() => null);
  if (!made) throw new Error(`Could not create Jira project ${PROJECT_KEY}`);
}

// Skip requests that already exist (matched by summary), so the script can be re-run safely.
const existing = await call('/rest/api/3/search/jql', {
  method: 'POST',
  body: JSON.stringify({ jql: `project = ${PROJECT_KEY}`, fields: ['summary'], maxResults: 100 }),
});
const have = new Set((existing.issues || []).map((i) => i.fields.summary));
const only = SEED_ONLY ? new Set(SEED_ONLY.split(',').map((n) => Number(n))) : null;

// Request 10 is the one raised live in the video; it is only created when SEED_ONLY names it.
for (const [i, r] of [...DEMO_REQUESTS, LIVE_REQUEST].entries()) {
  if (only ? !only.has(i + 1) : i >= DEMO_REQUESTS.length) continue;
  if (have.has(r.summary)) {
    console.log(`exists  ${r.summary}`);
    continue;
  }
  const body = await call('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({ fields: { project: { key: PROJECT_KEY }, issuetype: { name: ISSUE_TYPE }, summary: r.summary, description: adf(r.description) } }),
  });
  for (const name of r.attachments || []) {
    const form = new FormData();
    const type = name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
    form.append('file', new Blob([`Demo receipt for ${r.summary}\n${r.description}\n`], { type }), name);
    try {
      await call(`/rest/api/3/issue/${body.key}/attachments`, { method: 'POST', headers: { 'X-Atlassian-Token': 'no-check' }, body: form });
    } catch (e) {
      console.warn(`  attachment ${name} failed: ${e.status}`);
    }
  }
  console.log(`${body.key}  ${r.summary}  (expected: ${r.expect})`);
  await new Promise((s) => setTimeout(s, 1500)); // keeps "created" times in order for the duplicate check
}
