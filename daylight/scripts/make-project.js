// Makes the demo Jira project (HCP, "HCP Engagements") if it does not exist yet.
// Usage: ATLASSIAN_SITE=... ATLASSIAN_EMAIL=... ATLASSIAN_API_TOKEN=... node scripts/make-project.js
import { call, requireEnv } from './atlassian-http.js';

requireEnv();
const { PROJECT_KEY = 'HCP', PROJECT_NAME = 'HCP Engagements' } = process.env;
const exists = await call(`/rest/api/3/project/${PROJECT_KEY}`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
if (exists) {
  console.log(`Project ${PROJECT_KEY} already exists`);
} else {
  const me = await call('/rest/api/3/myself');
  for (const [type, template] of [
    ['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking'],
    ['software', 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic'],
  ]) {
    try {
      await call('/rest/api/3/project', { method: 'POST', body: JSON.stringify({ key: PROJECT_KEY, name: PROJECT_NAME, projectTypeKey: type, projectTemplateKey: template, leadAccountId: me.accountId }) });
      console.log(`Created ${type} project ${PROJECT_KEY}`);
      break;
    } catch (e) {
      console.log(`Create with ${template} failed: ${e.message}`);
    }
  }
  if (!(await call(`/rest/api/3/project/${PROJECT_KEY}`).catch(() => null))) throw new Error(`Could not create ${PROJECT_KEY}`);
}
