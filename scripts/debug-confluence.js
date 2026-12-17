// Diagnoses why the policy pages may not be found: compares Confluence search with the label API.
import { requireEnv, call } from './atlassian-http.js';
requireEnv();
const label = process.env.POLICY_LABEL || 'finance-policy';
const tryIt = async (name, fn) => {
  try { console.log(name, '->', JSON.stringify(await fn()).slice(0, 400)); } catch (e) { console.log(name, 'FAILED', e.message.slice(0, 300)); }
};
await tryIt('CQL label search', async () => (await call(`/wiki/rest/api/search?cql=${encodeURIComponent(`type = page AND label = "${label}"`)}&limit=5`)).results.map((r) => r.content?.title));
await tryIt('CQL space search', async () => (await call(`/wiki/rest/api/search?cql=${encodeURIComponent('type = page AND space = FIN')}&limit=5`)).results.map((r) => r.content?.title));
await tryIt('CQL text search', async () => (await call(`/wiki/rest/api/search?cql=${encodeURIComponent('text ~ "approval"')}&limit=5`)).results.map((r) => r.content?.title));
await tryIt('v1 content/search CQL', async () => (await call(`/wiki/rest/api/content/search?cql=${encodeURIComponent(`label = "${label}"`)}&limit=5`)).results.map((r) => r.title));
await tryIt('v2 labels', async () => {
  const out = [];
  let next = `/wiki/api/v2/labels?limit=100`;
  for (let i = 0; i < 5 && next; i++) {
    const r = await call(next);
    out.push(...r.results.map((l) => `${l.prefix}:${l.name}:${l.id}`));
    next = r._links?.next ? r._links.next.replace(/^\/wiki/, '/wiki') : null;
  }
  return out;
});
await tryIt('v2 pages in FIN with labels', async () => {
  const sp = (await call('/wiki/api/v2/spaces?keys=FIN')).results[0];
  const pages = (await call(`/wiki/api/v2/spaces/${sp.id}/pages?limit=20`)).results;
  return Promise.all(pages.map(async (p) => `${p.title}: ${(await call(`/wiki/api/v2/pages/${p.id}/labels`)).results.map((l) => l.name).join(',')}`));
});
