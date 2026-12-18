// Reads the company's HCP policy from Confluence: the page carrying the label "hcp-policy"
// (override with `forge variables set HCP_POLICY_LABEL ...`). Falls back to the sample policy
// so Daylight works on a fresh site, and says so.
import api, { route } from '@forge/api';
import { parseHcpPolicy } from '../core/policy.js';
import { DEFAULT_POLICY_PAGES } from '../data/default-policy.js';

const TTL = 2 * 60 * 1000;
let cache = null;

export const policyLabel = () => (process.env.HCP_POLICY_LABEL || 'hcp-policy').trim();
export const resetPolicyCache = () => (cache = null);

const get = async (r) => {
  let res = await api.asApp().requestConfluence(r, { headers: { Accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) {
    console.warn(`Confluence read as app: ${res.status}; trying as the user`);
    // Only works where a user is present (the panel, the desk, Rovo); triggers keep the app's answer.
    res = await api.asUser().requestConfluence(r, { headers: { Accept: 'application/json' } }).catch(() => res);
  }
  if (!res.ok) {
    const e = new Error(`Confluence returned ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
};

export async function policyPageId() {
  // CQL first: it filters by label reliably. The v2 labels endpoint is only a fallback.
  const cql = `type = page AND label = "${policyLabel()}" ORDER BY lastmodified DESC`;
  const data = await get(route`/wiki/rest/api/search?cql=${cql}&limit=1`).catch(() => null);
  if (data?.results?.[0]?.content?.id) return String(data.results[0].content.id);
  const labels = await get(route`/wiki/api/v2/labels?label-name=${policyLabel()}&limit=25`).catch(() => null);
  const label = (labels?.results || []).find((l) => l.name === policyLabel());
  if (label?.id) {
    const pages = await get(route`/wiki/api/v2/labels/${label.id}/pages?limit=5&sort=-modified-date`).catch(() => null);
    if (pages?.results?.length) return String(pages.results[0].id);
  }
  return null;
}

export async function loadPolicy({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < TTL) return cache.value;
  let value;
  try {
    const id = await policyPageId();
    if (!id) throw Object.assign(new Error('none'), { none: true });
    const page = await get(route`/wiki/api/v2/pages/${id}?body-format=storage`);
    const base = page._links?.base || '';
    const policy = parseHcpPolicy({ id: page.id, title: page.title, url: base + (page._links?.webui || ''), body: page.body?.storage?.value || '' });
    value = { policy, source: 'confluence' };
    if (!policy.rateCard.length || !policy.meals.length) {
      console.warn(`Policy page ${page.id} "${page.title}": body ${String(page.body?.storage?.value || '').length} chars, ${policy.rateCard.length} rate rows, ${policy.meals.length} meal rows`);
      const sample = parseHcpPolicy(DEFAULT_POLICY_PAGES[0]);
      value = {
        policy: { ...policy, rateCard: policy.rateCard.length ? policy.rateCard : sample.rateCard, meals: policy.meals.length ? policy.meals : sample.meals },
        source: 'confluence',
        note: `Your policy page "${page.title}" has no ${!policy.rateCard.length && !policy.meals.length ? 'rate card or meal table' : !policy.rateCard.length ? 'rate card' : 'meal table'} Daylight can read, so sample values fill the gap.`,
      };
    }
  } catch (e) {
    value = {
      policy: parseHcpPolicy(DEFAULT_POLICY_PAGES[0]),
      source: 'sample',
      note: e.none ? `No Confluence page has the "${policyLabel()}" label yet, so the sample HCP policy is in use.` : `Couldn't read Confluence (${e.message}), so the sample HCP policy is in use.`,
    };
  }
  cache = { at: Date.now(), value };
  return value;
}
