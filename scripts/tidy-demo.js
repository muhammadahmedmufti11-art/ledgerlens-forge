// Sets every issue in the given demo projects to a normal priority, so screen recordings
// don't show every request as Critical. Usage: PROJECTS=SPEND,HCP PRIORITY=Medium node scripts/tidy-demo.js
import { requireEnv, call } from './atlassian-http.js';
requireEnv();
const projects = (process.env.PROJECTS || 'SPEND').split(',').map((s) => s.trim()).filter(Boolean);
const priority = process.env.PRIORITY || 'Medium';
for (const key of projects) {
  const res = await call('/rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql: `project = "${key}"`, fields: ['priority'], maxResults: 100 }) });
  if (!res.ok) { console.log(key, 'search ->', res.status, (await res.text()).slice(0, 200)); continue; }
  const { issues = [] } = await res.json();
  for (const i of issues) {
    if (i.fields?.priority?.name === priority) continue;
    const r = await call(`/rest/api/3/issue/${i.key}?notifyUsers=false`, { method: 'PUT', body: JSON.stringify({ fields: { priority: { name: priority } } }) });
    console.log(i.key, i.fields?.priority?.name, '->', priority, r.status);
  }
}
