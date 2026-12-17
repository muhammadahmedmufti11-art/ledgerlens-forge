// Loads the finance policy from Confluence: every page carrying the policy label
// (default "finance-policy", override with `forge variables set POLICY_LABEL ...`).
// Falls back to the built-in sample policy so the app works on a fresh site.
import api, { route } from '@forge/api';
import { buildPolicyIndex } from '../core/policy.js';
import { createRetriever } from '../core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../data/default-policy.js';

const TTL_MS = 5 * 60 * 1000;
let cache = null; // survives between invocations while the function stays warm

export function policyLabel() {
  return (process.env.POLICY_LABEL || 'finance-policy').trim();
}

async function fetchPolicyPages() {
  const cql = `type = page AND label = "${policyLabel()}"`;
  const search = await api.asApp().requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=25`, {
    headers: { Accept: 'application/json' },
  });
  if (!search.ok) throw new Error(`Confluence search failed: ${search.status}`);
  const data = await search.json();
  const base = data._links?.base || '';
  const ids = (data.results || []).map((r) => r.content?.id).filter(Boolean);
  const pages = await Promise.all(
    ids.map(async (id) => {
      const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const p = await res.json();
      return { id: p.id, title: p.title, url: base + (p._links?.webui || ''), body: p.body?.storage?.value || '', version: p.version?.number ?? null, updated: p.version?.createdAt ?? null };
    })
  );
  return pages.filter(Boolean);
}

/**
 * @returns {Promise<{index:object, retriever:object, source:'confluence'|'sample', note?:string}>}
 */
export async function loadPolicy({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let pages = [];
  let note;
  try {
    pages = await fetchPolicyPages();
    if (!pages.length) note = `No Confluence pages have the "${policyLabel()}" label yet, so the sample policy is in use.`;
  } catch (e) {
    note = `Couldn't read Confluence (${e.message}), so the sample policy is in use. Install LedgerLens on Confluence too.`;
  }
  const source = pages.length ? 'confluence' : 'sample';
  let index = buildPolicyIndex(pages.length ? pages : DEFAULT_POLICY_PAGES);
  // A Confluence policy without a matrix table still gets the sample limits, clearly flagged.
  if (source === 'confluence' && !index.matrix.length) {
    const sample = buildPolicyIndex(DEFAULT_POLICY_PAGES);
    index = { ...index, matrix: sample.matrix, escalations: index.escalations.length ? index.escalations : sample.escalations };
    note = 'Your policy pages have no approval matrix table, so sample limits are in use. Add a table with Category and limit columns.';
  }
  const value = { index, retriever: createRetriever(index.chunks), source, note };
  if (source === 'confluence') cache = { at: Date.now(), value };
  return value;
}
