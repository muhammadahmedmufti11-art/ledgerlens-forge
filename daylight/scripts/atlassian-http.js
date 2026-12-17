// Small REST helper for the seed scripts. Works with a classic API token (site URL) and,
// when the site refuses it, retries through the api.atlassian.com gateway (scoped tokens).
const { ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN } = process.env;

export function requireEnv() {
  if (!ATLASSIAN_SITE || !ATLASSIAN_EMAIL || !ATLASSIAN_API_TOKEN) {
    console.error('Set ATLASSIAN_SITE, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN first.');
    process.exit(1);
  }
}

const host = () => String(ATLASSIAN_SITE).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
export const siteUrl = () => `https://${host()}`;
const auth = () => 'Basic ' + Buffer.from(`${ATLASSIAN_EMAIL}:${ATLASSIAN_API_TOKEN}`).toString('base64');

let mode = 'site';
let cloudId = null;

async function gatewayBase(product) {
  if (!cloudId) {
    const r = await fetch(`${siteUrl()}/_edge/tenant_info`);
    cloudId = (await r.json()).cloudId;
  }
  return `https://api.atlassian.com/ex/${product}/${cloudId}`;
}

/** path starts with /rest (Jira) or /wiki (Confluence). */
export async function call(path, opts = {}) {
  const product = path.startsWith('/wiki') ? 'confluence' : 'jira';
  const send = async (base) =>
    fetch(base + path, {
      ...opts,
      headers: { Authorization: auth(), Accept: 'application/json', ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    });
  let res = mode === 'site' ? await send(siteUrl()) : await send(await gatewayBase(product));
  if (mode === 'site' && (res.status === 401 || res.status === 403) && !opts._noFallback) {
    const alt = await send(await gatewayBase(product));
    if (alt.ok || alt.status !== 401) {
      mode = 'gateway';
      console.log('Using the api.atlassian.com gateway (scoped token).');
      res = alt;
    }
  }
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${opts.method || 'GET'} ${path} -> ${res.status}${res.status === 401 ? ' (this token lacks Jira/Confluence access; add a classic API token as the ATLASSIAN_API_TOKEN secret)' : ''} ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}
