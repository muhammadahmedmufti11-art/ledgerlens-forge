// Runs the real Confluence and Jira adapters against a mocked @forge/api.
// Needs: node --experimental-test-module-mocks (set in package.json "test:adapters").
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';

const calls = [];
const respond = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

function routeTag(strings, ...vals) {
  return strings.reduce((s, str, i) => s + str + (i < vals.length ? encodeURIComponent(vals[i]) : ''), '');
}

let confluenceMode = 'pages';
const requestConfluence = async (path) => {
  calls.push(['confluence', path]);
  if (confluenceMode === 'error') return respond({ message: 'no' }, 403);
  if (path.startsWith('/wiki/rest/api/search')) {
    assert.match(decodeURIComponent(path), /label = "finance-policy"/);
    return respond({ _links: { base: 'https://acme.atlassian.net/wiki' }, results: confluenceMode === 'empty' || confluenceMode === 'unindexed' ? [] : DEFAULT_POLICY_PAGES.map((p, i) => ({ content: { id: String(100 + i) } })) });
  }
  if (path.startsWith('/wiki/api/v2/labels/88/pages')) return respond({ results: [] });
  if (path.startsWith('/wiki/api/v2/labels/77/pages')) return respond({ results: DEFAULT_POLICY_PAGES.map((p, i) => ({ id: String(100 + i) })) });
  if (path.startsWith('/wiki/api/v2/labels')) {
    if (confluenceMode === 'stale') return respond({ results: [{ id: '88', name: 'finance-policy', prefix: 'global' }] });
    if (confluenceMode === 'pages') return respond({ results: [{ id: '77', name: 'finance-policy', prefix: 'global' }] });
    if (confluenceMode !== 'unindexed') return respond({ results: [] });
    return path.includes('cursor=')
      ? respond({ results: [{ id: '77', name: 'finance-policy', prefix: 'global' }] })
      : respond({ results: [{ id: '5', name: 'decisions', prefix: 'global' }], _links: { next: '/wiki/api/v2/labels?prefix=global&cursor=abc' } });
  }
  const id = Number(path.match(/pages\/(\d+)/)[1]) - 100;
  const p = DEFAULT_POLICY_PAGES[id];
  return respond({ id: String(100 + id), title: p.title.replace(' (sample)', ''), _links: { webui: `/spaces/FIN/pages/${100 + id}`, base: 'https://acme.atlassian.net/wiki' }, body: { storage: { value: p.body } } });
};
const requestJira = async (path, opts = {}) => {
  calls.push(['jira', path, opts.method || 'GET', opts.body]);
  return respond({ issues: [], id: '1' }, path.includes('/comment') ? 201 : 200);
};

mock.module('@forge/api', {
  defaultExport: { asApp: () => ({ requestConfluence, requestJira }), asUser: () => ({ requestConfluence, requestJira }) },
  namedExports: { route: routeTag },
});

const { loadPolicy } = await import('../src/adapters/confluence.js');
const jira = await import('../src/adapters/jira.js');

test('loads policy from labelled Confluence pages with deep links', async () => {
  confluenceMode = 'pages';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'confluence');
  assert.equal(p.index.matrix.length, 9);
  const hit = p.retriever.search('hotel per night London')[0];
  assert.equal(hit.url, 'https://acme.atlassian.net/wiki/spaces/FIN/pages/100#Travel');
});

test('finds labelled pages through the label API when search has not indexed them yet', async () => {
  confluenceMode = 'unindexed';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'confluence');
  assert.equal(p.index.matrix.length, 9);
  assert.match(p.retriever.search('hotel per night London')[0].url, /^https:\/\/acme\.atlassian\.net\/wiki\/spaces\/FIN\/pages\/100/);
});

test('ignores a page that search still lists after its label was removed', async () => {
  confluenceMode = 'stale';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'sample');
});

test('ignores search when the label no longer exists anywhere', async () => {
  confluenceMode = 'gone';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'sample');
});

test('falls back to the sample policy with a note when nothing is labelled', async () => {
  confluenceMode = 'empty';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'sample');
  assert.match(p.note, /No Confluence pages have the "finance-policy" label/);
});

test('falls back when Confluence refuses', async () => {
  confluenceMode = 'error';
  const p = await loadPolicy({ fresh: true });
  assert.equal(p.source, 'sample');
  assert.match(p.note, /Install LedgerLens on Confluence/);
});

test('jira adapter uses the new JQL search endpoint and label updates', async () => {
  calls.length = 0;
  await jira.recentProjectIssues('FIN', 90);
  await jira.setVerdictLabel('FIN-1', 'lens-ready', ['lens-blocked']);
  const [fieldList, search, label] = calls;
  assert.equal(fieldList[1], '/rest/api/3/field'); // looked up once, to find Amount / Category / Vendor fields
  assert.equal(search[1], '/rest/api/3/search/jql');
  assert.match(search[3], /project = \\"FIN\\" AND created >= -90d/);
  assert.equal(label[2], 'PUT');
  assert.deepEqual(JSON.parse(label[3]), { update: { labels: [{ remove: 'lens-blocked' }, { add: 'lens-ready' }] } });
});

test('a policy edit elsewhere drops the cached policy on the next read', async () => {
  const { setPolicyStampReader } = await import('../src/adapters/confluence.js');
  confluenceMode = 'pages';
  let stamp = { version: 1 };
  setPolicyStampReader(async () => stamp);
  await loadPolicy({ fresh: true });
  calls.length = 0;
  await loadPolicy();
  assert.equal(calls.filter((c) => c[1].startsWith('/wiki/api/v2/pages/')).length, 0, 'warm cache is used while the stamp is unchanged');
  stamp = { version: 2 };
  await loadPolicy();
  assert.ok(calls.some((c) => c[1].startsWith('/wiki/api/v2/pages/')), 'a new stamp reloads the pages');
  setPolicyStampReader(async () => null);
});
