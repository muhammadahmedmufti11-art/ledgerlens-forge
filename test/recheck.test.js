import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/core/service.js';
import { createAutopilot } from '../src/core/autopilot.js';
import { createRecheck } from '../src/core/recheck.js';
import { buildPolicyIndex } from '../src/core/policy.js';
import { createRetriever } from '../src/core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { DEMO_REQUESTS } from '../demo/requests.js';
import { createMockJira } from './mock-jira.js';

function policyFrom(pages) {
  const index = buildPolicyIndex(pages);
  return { index, retriever: createRetriever(index.chunks), source: 'sample', note: null };
}

function memStore() {
  const records = {};
  const claims = new Set();
  return {
    records,
    async getSettings() { return { projects: ['FIN'] }; },
    async claim(k) { if (claims.has(k)) return false; claims.add(k); return true; },
    async putRecord(r) { records[r.issueKey] = r; },
    async listRecords() { return Object.values(records); },
  };
}

test('Raising the Training cap in Confluence flips the over-cap ticket, and only that request', async () => {
  let policy = policyFrom(DEFAULT_POLICY_PAGES);
  const loadPolicy = async () => policy;
  const jira = createMockJira(DEMO_REQUESTS);
  jira.linkIssues = async () => {};
  const store = memStore();
  const service = createService({ jira, loadPolicy, llmExtract: null });
  const ap = createAutopilot({ service, jira, store });
  for (const i of jira.issues) await ap.run(i.key, 'FIN');
  const blocked = Object.values(store.records).filter((r) => r.verdict === 'blocked' && r.category === 'Training');
  assert.equal(blocked.length, 1, 'one training request is over the cap before the edit');
  const before = { ...store.records };
  const commentsBefore = jira.comments.length;

  // Someone edits the Approval Matrix: Training cap USD 2,000 -> USD 5,000.
  policy = policyFrom(DEFAULT_POLICY_PAGES.map((pg) => ({ ...pg, body: pg.body.replace('<td>Training</td><td>USD 500</td><td>Department Head</td><td>USD 2,000</td>', '<td>Training</td><td>USD 500</td><td>Department Head</td><td>USD 5,000</td>') })));
  const rc = createRecheck({ service, jira, store });
  const out = await rc.run('FIN', { page: 'Approval Matrix', version: 4, url: 'https://x/wiki/am' });

  assert.equal(out.flips.length, 1);
  const flip = out.flips[0];
  assert.equal(flip.issueKey, blocked[0].issueKey);
  assert.equal(flip.fromVerdict, 'blocked');
  assert.notEqual(flip.toVerdict, 'blocked');
  assert.equal(jira.comments.length, commentsBefore + 1, 'one comment, on the request that changed');
  const text = JSON.stringify(jira.comments.at(-1).body);
  assert.match(text, /Approval Matrix/);
  assert.match(text, /version 4/);
  assert.match(text, /Outside policy →/);
  // The new USD 5,000 matrix cap disagrees with the prose USD 2,000 per year, so the stricter
  // figure holds the request for confirmation instead of releasing it on the looser one.
  assert.equal(flip.toVerdict, 'needs_info');
  assert.ok(jira.issues.find((i) => i.key === flip.issueKey).fields.labels.includes('lens-needs-info'));
  assert.match(text, /Needs confirmation/);
  // Every other record keeps its verdict.
  for (const [k, r] of Object.entries(store.records)) if (k !== flip.issueKey) assert.equal(r.verdict, before[k].verdict, k);
  const summary = rc.summarizeChange({ page: 'Approval Matrix', version: 4 }, [out]);
  assert.ok(summary.released > 0);
  assert.equal(summary.checked, out.checked.length);

  // Editing again with no real change posts nothing.
  const again = await rc.run('FIN', { page: 'Approval Matrix', version: 5 });
  assert.equal(again.flips.length, 0);
  assert.equal(jira.comments.length, commentsBefore + 1);
});

test('a re-check that ends in a policy-conflict hold says it stays held, not that the policy allows more', async () => {
  const { changeAdf } = await import('../src/core/recheck.js');
  const result = { verdict: 'needs_info', verdictLabel: 'Missing information', hold: 'confirm', approver: 'Finance Controller', nextStep: 'The requester adds the receipt or invoice; the Finance Controller then confirms which limit applies.', checks: [] };
  const text = JSON.stringify(changeAdf(result, { verdict: 'blocked', verdictLabel: 'Outside policy' }, { page: 'Approval Matrix', version: 4 }));
  assert.match(text, /stays held until someone confirms/);
  assert.doesNotMatch(text, /allows more here/);
  assert.match(text, /Next step: /);
});

test('describePolicyChange says re-checked, not affected, and never calls held spend released', async () => {
  const { describePolicyChange } = await import('../src/core/recheck.js');
  const d = describePolicyChange({
    page: 'Approval Matrix', version: 6, checked: 10, released: 5299, held: 0,
    flips: [
      { issueKey: 'SPEND-10', summary: 'Leadership course', from: 'Outside policy', to: 'Missing information', fromVerdict: 'blocked', toVerdict: 'needs_info', usdAmount: 2400 },
      { issueKey: 'SPEND-4', summary: 'AWS re:Invent ticket', from: 'Outside policy', to: 'Needs confirmation', fromVerdict: 'blocked', toVerdict: 'needs_info', usdAmount: 2899 },
    ],
  });
  assert.equal(d.requestsRechecked, 10);
  assert.equal(d.noLongerOutsidePolicyUsd, 5299);
  assert.equal(d.releasedUsd, undefined);
  assert.match(d.plainSummary, /^Re-checked 10 open requests; 2 verdicts changed\./);
  assert.match(d.plainSummary, /USD 5,299 is no longer outside policy\./);
  assert.match(d.plainSummary, /Nothing was approved or paid: SPEND-10 is now Missing information, SPEND-4 is now Needs confirmation\./);
  assert.doesNotMatch(d.plainSummary, /released|affected/i);
  assert.ok(d.verdictsChanged.every((v) => v.stillNeedsAction));
});
