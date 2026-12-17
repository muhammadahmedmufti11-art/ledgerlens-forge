// One-click demo for a fresh site: writes the sample finance policy to Confluence (labelled so
// LedgerLens reads it), then raises the demo requests in the current Jira project. Requests are
// raised as the person who pressed the button, so Autopilot reviews them like any new request.
import api, { route } from '@forge/api';
import { DEFAULT_POLICY_PAGES } from '../data/default-policy.js';
import { DEMO_REQUESTS } from '../../demo/requests.js';
import { policyLabel } from './confluence.js';

const PER_CALL = 3; // keeps each call well inside the function time limit

async function ok(res, what) {
  if (res.ok) return res.status === 204 ? null : res.json().catch(() => null);
  const body = await res.text().catch(() => '');
  const err = new Error(`${what} failed (${res.status}) ${body.slice(0, 160)}`);
  err.status = res.status;
  throw err;
}

const conf = (path, init = {}) =>
  api.asApp().requestConfluence(path, { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) } });

const DEMO_SPACE = { key: 'LLFIN', name: 'LedgerLens Finance Policy' };

// The demo writes into its own space. If the app may not create spaces on this site, it falls
// back to a space named for the project or for finance, never to an arbitrary space.
async function findOrMakeSpace(projectKey) {
  const own = await conf(route`/wiki/rest/api/space/${DEMO_SPACE.key}`);
  if (own.ok) return own.json();
  const made = await conf(route`/wiki/rest/api/space`, { method: 'POST', body: JSON.stringify({ key: DEMO_SPACE.key, name: DEMO_SPACE.name }) });
  if (made.ok) return made.json();
  const why = `${made.status} ${(await made.text().catch(() => '')).slice(0, 120)}`;
  const list = await ok(await conf(route`/wiki/api/v2/spaces?type=global&limit=100`), 'Listing Confluence spaces');
  const pick = (list?.results || []).find((x) => x.key === projectKey) || (list?.results || []).find((x) => /financ/i.test(x.name));
  if (pick) return pick;
  throw new Error(`LedgerLens couldn't create its "${DEMO_SPACE.name}" Confluence space (${why}). Create a space with the key ${DEMO_SPACE.key}, then press Set up the demo again.`);
}

/** True when the app can reach Confluence on this site. */
export async function confluenceReachable() {
  try {
    const res = await conf(route`/wiki/api/v2/spaces?limit=1`);
    return res.ok;
  } catch {
    return false;
  }
}

/** Writes the sample policy pages, unless pages with the policy label already exist. */
export async function ensurePolicyPages(projectKey) {
  const label = policyLabel();
  // Without Confluence the app still works, on its built-in sample policy.
  if (!(await confluenceReachable())) return { created: 0, existing: 0, confluence: false };
  const found = await ok(await conf(route`/wiki/rest/api/search?cql=${`type = page AND label = "${label}"`}&limit=5`), 'Searching for policy pages').catch(() => null);
  if (found?.results?.length) return { created: 0, existing: found.results.length };
  const space = await findOrMakeSpace(projectKey);
  let created = 0;
  const pages = [];
  for (const p of DEFAULT_POLICY_PAGES) {
    const title = p.title.replace(' (sample)', '');
    const have = await ok(await conf(route`/wiki/api/v2/spaces/${space.id}/pages?title=${title}`), 'Looking up a page');
    let page = have?.results?.[0];
    if (!page) {
      page = await ok(
        await conf(route`/wiki/api/v2/pages`, {
          method: 'POST',
          body: JSON.stringify({ spaceId: space.id, status: 'current', title, body: { representation: 'storage', value: p.body.trim() } }),
        }),
        `Creating "${title}"`
      );
      created++;
    }
    await ok(await conf(route`/wiki/rest/api/content/${page.id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: label }]) }), `Labelling "${title}"`);
    pages.push({ id: page.id, title });
  }
  return { created, existing: 0, spaceKey: space.key, spaceName: space.name, pages };
}

const adf = (s) => ({ type: 'doc', version: 1, content: s.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) });

async function issueTypeFor(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, { headers: { Accept: 'application/json' } });
  const data = await ok(res, 'Reading issue types');
  const types = (data?.issueTypes || data?.values || []).filter((t) => !t.subtask);
  const t = types.find((x) => /^(task|expense|request)$/i.test(x.name)) || types.find((x) => !/epic/i.test(x.name)) || types[0];
  if (!t) throw new Error(`No issue type in ${projectKey} can hold a request.`);
  return t.id;
}

async function attach(issueKey, name, text) {
  const boundary = `----ledgerlens${Date.now().toString(16)}`;
  const type = name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`),
    Buffer.from(text),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/attachments`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-Atlassian-Token': 'no-check', 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
  if (!res.ok) console.warn(`Demo attachment ${name} on ${issueKey} failed: ${res.status}`);
}

/** Raises the next few demo requests that the project doesn't have yet. */
export async function raiseDemoRequests(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql: `project = "${projectKey}"`, fields: ['summary'], maxResults: 100 }),
  });
  const have = new Set(((await ok(res, 'Listing requests'))?.issues || []).map((i) => i.fields.summary));
  const todo = DEMO_REQUESTS.filter((r) => !have.has(r.summary));
  if (!todo.length) return { raised: [], remaining: 0 };
  const typeId = await issueTypeFor(projectKey);
  const raised = [];
  for (const r of todo.slice(0, PER_CALL)) {
    const made = await ok(
      await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { project: { key: projectKey }, issuetype: { id: typeId }, summary: r.summary, description: adf(r.description) } }),
      }),
      `Raising "${r.summary}"`
    );
    for (const name of r.attachments || []) await attach(made.key, name, `Demo receipt for ${r.summary}\n${r.description}\n`);
    raised.push(made.key);
    await new Promise((s) => setTimeout(s, 1200)); // keeps created times in order for the duplicate check
  }
  return { raised, remaining: todo.length - raised.length };
}
