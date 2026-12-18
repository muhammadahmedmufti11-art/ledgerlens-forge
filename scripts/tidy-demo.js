// Sets every issue in the given demo projects to a normal priority, so screen recordings
// don't show every request as Critical. Usage: PROJECTS=SPEND,HCP PRIORITY=Medium node scripts/tidy-demo.js
import { requireEnv, call } from './atlassian-http.js';
requireEnv();
const projects = (process.env.PROJECTS || 'SPEND').split(',').map((s) => s.trim()).filter(Boolean);
const priority = process.env.PRIORITY || 'Medium';
for (const key of projects) {
  let issues = [];
  try { ({ issues = [] } = await call('/rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql: `project = "${key}"`, fields: ['priority'], maxResults: 100 }) })); }
  catch (e) { console.log(key, 'search failed:', e.message.slice(0, 200)); continue; }
  for (const i of issues) {
    if (i.fields?.priority?.name === priority) continue;
    try { await call(`/rest/api/3/issue/${i.key}`, { method: 'PUT', body: JSON.stringify({ fields: { priority: { name: priority } } }) }); console.log(i.key, i.fields?.priority?.name, '->', priority); }
    catch (e) { console.log(i.key, 'failed:', e.message.slice(0, 200)); }
  }
}
