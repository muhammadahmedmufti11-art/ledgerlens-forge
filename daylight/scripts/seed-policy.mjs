// Writes Daylight's sample HCP policy page to Confluence with the "hcp-policy" label,
// using the site owner's API token. Safe to run again: it reuses the space and the page.
import { requireEnv, call } from './atlassian-http.js';
import { DEFAULT_POLICY_PAGES, POLICY_TITLE } from '../src/data/default-policy.js';
requireEnv();
const KEY = 'DLHCP';
const LABEL = process.env.POLICY_LABEL || 'hcp-policy';
const tryIt = async (name, fn) => { try { const r = await fn(); console.log(name, 'OK', JSON.stringify(r).slice(0, 300)); return r; } catch (e) { console.log(name, 'FAILED', e.message.slice(0, 300)); return null; } };

let space = await tryIt('find space', async () => (await call(`/wiki/api/v2/spaces?keys=${KEY}`)).results[0] || null);
if (!space) space = await tryIt('create space', async () => call('/wiki/api/v2/spaces', { method: 'POST', body: JSON.stringify({ key: KEY, name: 'Daylight HCP Compliance' }) }));
if (!space) space = await tryIt('create space v1', async () => call('/wiki/rest/api/space', { method: 'POST', body: JSON.stringify({ key: KEY, name: 'Daylight HCP Compliance' }) }));
if (!space) process.exit(1);
const spaceId = String(space.id);
let page = await tryIt('find page', async () => (await call(`/wiki/api/v2/spaces/${spaceId}/pages?title=${encodeURIComponent(POLICY_TITLE)}&limit=1`)).results[0] || null);
if (!page) page = await tryIt('create page', async () => call('/wiki/api/v2/pages', { method: 'POST', body: JSON.stringify({ spaceId, status: 'current', title: POLICY_TITLE, body: { representation: 'storage', value: DEFAULT_POLICY_PAGES[0].body } }) }));
if (!page) process.exit(1);
await tryIt('label page', async () => call(`/wiki/rest/api/content/${page.id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: LABEL }]) }));
await tryIt('CQL check', async () => (await call(`/wiki/rest/api/search?cql=${encodeURIComponent(`type = page AND label = "${LABEL}"`)}&limit=5`)).results.map((r) => r.content?.title));

// Bring the state-override line on every labelled policy page up to date (New Jersey 2024 figures),
// keeping the rest of each page as Compliance wrote it.
if (process.env.UPDATE_OVERRIDES === 'true') {
  const line = DEFAULT_POLICY_PAGES[0].body.match(/<p>State override:[^<]*<\/p>/)?.[0];
  const hits = (await tryIt('labelled pages', async () => (await call(`/wiki/rest/api/search?cql=${encodeURIComponent(`type = page AND label = "${LABEL}"`)}&limit=10`)).results.map((r) => r.content?.id))) || [];
  for (const id of hits.filter(Boolean)) {
    await tryIt(`update overrides on ${id}`, async () => {
      const p = await call(`/wiki/api/v2/pages/${id}?body-format=storage`);
      const body = p.body?.storage?.value || '';
      const next = /<p>State override:[^<]*<\/p>/.test(body) ? body.replace(/<p>State override:[^<]*<\/p>/, line) : body + line;
      if (next === body) return { unchanged: true };
      const r = await call(`/wiki/api/v2/pages/${id}`, { method: 'PUT', body: JSON.stringify({ id, status: 'current', title: p.title, body: { representation: 'storage', value: next }, version: { number: p.version.number + 1, message: 'New Jersey 2024 meal values' } }) });
      return { id, version: r.version?.number };
    });
  }
}
