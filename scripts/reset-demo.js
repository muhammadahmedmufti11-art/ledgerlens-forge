// Deletes the demo Jira project for good (no trash), so the seed can recreate it with the same
// issue numbers the demo video uses. Only runs when RESET_CONFIRM equals the project key.
import { requireEnv, call } from './atlassian-http.js';
requireEnv();
const { PROJECT_KEY = 'FIN', RESET_CONFIRM } = process.env;
if (RESET_CONFIRM !== PROJECT_KEY) {
  console.error(`Type ${PROJECT_KEY} to confirm.`);
  process.exit(1);
}
const found = await call('/rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql: `project = ${PROJECT_KEY}`, fields: ['summary', 'creator'], maxResults: 100 }) });
console.log(`${PROJECT_KEY} holds ${found.issues.length} issues:`);
for (const i of found.issues) console.log(`  ${i.key}  ${i.fields.summary}`);
await call(`/rest/api/3/project/${PROJECT_KEY}?enableUndo=false`, { method: 'DELETE' });
for (let i = 0; i < 30; i++) {
  const still = await call(`/rest/api/3/project/${PROJECT_KEY}`).catch((e) => (e.status === 404 ? null : 'unknown'));
  if (!still) {
    console.log(`Deleted project ${PROJECT_KEY}.`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 5000));
}
console.log(`${PROJECT_KEY} still exists after 150 s; deletion may still be running.`);
