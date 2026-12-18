// The national NPI registry (CMS NPPES API v2.1, no key needed). Demo NPIs are answered from the
// built-in fictional registry; every other NPI goes to the live registry.
import { fetch } from '@forge/api';
import { parseNppes } from '../core/npi.js';
import { demoLookup, DEMO_NPIS } from '../data/demo-registry.js';

const BASE = 'https://npiregistry.cms.hhs.gov/api/';
const cache = new Map(); // warm-function cache, 6 hours

async function call(params) {
  const qs = new URLSearchParams({ version: '2.1', ...params }).toString();
  const res = await fetch(`${BASE}?${qs}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`NPI registry returned ${res.status}`);
  return res.json();
}

/** @returns {Promise<object|null>} parsed record, {found:false}, or null when the registry can't be reached */
export async function lookupNpi(npi) {
  const n = String(npi || '').replace(/\D/g, '');
  if (!n) return null;
  const demo = demoLookup(n);
  if (demo) return { ...parseNppes(demo, n), demo: true };
  const hit = cache.get(n);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.value;
  try {
    const value = parseNppes(await call({ number: n }), n);
    cache.set(n, { at: Date.now(), value });
    return value;
  } catch (e) {
    console.warn('NPPES lookup failed:', e.message);
    return null;
  }
}

/** Lookup for many NPIs at once (the sign-in sheet). */
export async function lookupMany(npis) {
  const uniq = [...new Set((npis || []).filter(Boolean))];
  const out = {};
  await Promise.all(uniq.map(async (n) => (out[n] = await lookupNpi(n))));
  return out;
}

/** Search by name (and state). Returns up to 10 candidates. */
export async function searchByName({ firstName, lastName, state }) {
  const params = { limit: '10' };
  if (firstName) params.first_name = firstName;
  if (lastName) params.last_name = lastName;
  if (state) params.state = String(state).toUpperCase();
  const json = await call(params);
  return (json.results || []).map((r) => parseNppes({ results: [r] }, r.number));
}

/** The built-in fictional clinicians, parsed like registry results. */
export function demoClinicians() {
  return Object.keys(DEMO_NPIS).map((n) => ({ ...parseNppes(demoLookup(n), n), demo: true }));
}
