// Loads the finance policy from Confluence: every page carrying the policy label
// (default "finance-policy", override with `forge variables set POLICY_LABEL ...`).
// Falls back to the built-in sample policy so the app works on a fresh site.
import api, { route } from '@forge/api';
import { buildPolicyIndex } from '../core/policy.js';
import { createRetriever } from '../core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../data/default-policy.js';

const TTL_MS = 5 * 60 * 1000;
let cache = null; // survives between invocations while the function stays warm

let readStamp = async () => null;

/** Forget the cached policy, e.g. after the demo setup writes new pages. */
export function resetPolicyCache() {
  cache = null;
}

/**
 * How to read the shared policy stamp, which the policy watch bumps on every policy edit.
 * Each warm function keeps its own cache, so without this a page or panel could show the
 * old policy for up to five minutes after an edit.
 */
export function setPolicyStampReader(fn) {
  readStamp = fn;
}

async function currentStamp() {
  try {
    const s = await readStamp();
    return s ? JSON.stringify(s) : null;
  } catch {
    return null;
  }
}

export function policyLabel() {
  return (process.env.POLICY_LABEL || 'finance-policy').trim();
}

const get = async (r) => {
  const res = await api.asApp().requestConfluence(r, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Confluence returned ${res.status}`);
  return res.json();
};

// Search is fastest, but Confluence indexes new pages with a delay (on a new site it can be
// hours). So the label is also looked up directly and its pages listed.
async function pageIdsByLabel(name) {
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const data = await get(cursor ? route`/wiki/api/v2/labels?prefix=global&limit=250&cursor=${cursor}` : route`/wiki/api/v2/labels?prefix=global&limit=250`);
    const hit = (data.results || []).find((l) => l.name === name);
    if (hit) {
      const pages = await get(route`/wiki/api/v2/labels/${hit.id}/pages?limit=25`);
      return (pages.results || []).filter((p) => !p.status || p.status === 'current').map((p) => p.id);
    }
    const next = data._links?.next;
    cursor = next ? new URL(next, 'https://x').searchParams.get('cursor') : null;
    // The label list is complete and no page carries the label (Confluence drops a label once
    // its last page loses it), so there are no policy pages, whatever search still says.
    if (!cursor) return [];
  }
  return null;
}

/**
 * Ids of the pages that carry the policy label. The label's own page list is read first, because
 * Confluence search can lag behind for hours both when a label is added and when it is removed.
 * Search is used only when the label list is too long to read in full or the label API can't be read.
 */
export async function policyPageIds() {
  const labelled = await pageIdsByLabel(policyLabel()).catch(() => null);
  if (labelled && labelled.length) return { ids: labelled.map(String), base: '' };
  // The label list came back empty or unreadable. Some sites leave a label out of that list
  // even while pages carry it, so ask search too, and keep only pages that still carry the label
  // (search can lag behind a removed label).
  const cql = `type = page AND label = "${policyLabel()}"`;
  const data = await get(route`/wiki/rest/api/search?cql=${cql}&limit=25`).catch((e) => {
    if (labelled) return { results: [] };
    throw e;
  });
  const found = (data.results || []).map((r) => r.content?.id).filter(Boolean).map(String);
  const checked = await Promise.all(
    found.map(async (id) => {
      const l = await get(route`/wiki/api/v2/pages/${id}/labels?limit=50`).catch(() => null);
      return !l || (l.results || []).some((x) => x.name === policyLabel()) ? id : null;
    })
  );
  return { ids: checked.filter(Boolean), base: data._links?.base || '' };
}

async function fetchPolicyPages() {
  const found = await policyPageIds();
  let base = found.base;
  const ids = [...new Set(found.ids)];
  const pages = await Promise.all(
    ids.map(async (id) => {
      const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const p = await res.json();
      if (!base && p._links?.base) base = p._links.base;
      return { id: p.id, title: p.title, url: base + (p._links?.webui || ''), body: p.body?.storage?.value || '', version: p.version?.number ?? null, updated: p.version?.createdAt ?? null };
    })
  );
  return pages.filter(Boolean);
}

/**
 * @returns {Promise<{index:object, retriever:object, source:'confluence'|'sample', note?:string}>}
 */
export async function loadPolicy({ fresh = false } = {}) {
  const stamp = await currentStamp();
  if (!fresh && cache && Date.now() - cache.at < TTL_MS && cache.stamp === stamp) return cache.value;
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
  if (source === 'confluence') cache = { at: Date.now(), value, stamp };
  return value;
}

/**
 * A Confluence page's title, version, link and whether it carries the policy label.
 * Used when a page is edited, to decide whether the finance policy changed.
 */
export async function policyPageInfo(pageId) {
  const page = await get(route`/wiki/api/v2/pages/${pageId}`);
  const labels = await get(route`/wiki/api/v2/pages/${pageId}/labels?limit=50`).catch(() => ({ results: [] }));
  const isPolicy = (labels.results || []).some((l) => l.name === policyLabel());
  const base = page._links?.base || '';
  return { id: page.id, page: page.title, version: page.version?.number ?? null, url: base + (page._links?.webui || ''), isPolicy };
}
