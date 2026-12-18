import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService, reviewAdf } from '../src/core/service.js';
import { buildPolicyIndex } from '../src/core/policy.js';
import { createRetriever } from '../src/core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { DEMO_REQUESTS } from '../demo/requests.js';
import { createMockJira } from './mock-jira.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const loadPolicy = async () => ({ index, retriever: createRetriever(index.chunks), source: 'sample', note: null });

test('every demo request gets the expected verdict (no LLM)', async () => {
  const jira = createMockJira();
  const svc = createService({ jira, loadPolicy, llmExtract: null });
  for (const [i, r] of DEMO_REQUESTS.entries()) {
    const res = await svc.check(`FIN-${i + 1}`);
    assert.equal(res.verdict, r.expect, `FIN-${i + 1} ${r.summary}: got ${res.verdict} (${res.checks.filter((c) => c.status !== 'pass').map((c) => c.message).join(' | ')})`);
  }
});

test('Forge LLM fills a gap the rules cannot read', async () => {
  const jira = createMockJira();
  const llmExtract = async () => ({ amount: 1100, currency: 'GBP', category: 'Meals', vendor: 'Zuma', purpose: 'launch team celebration dinner' });
  const svc = createService({ jira, loadPolicy, llmExtract });
  const res = await svc.check('FIN-9');
  assert.deepEqual(res.aiAssisted.sort(), ['amount', 'vendor']);
  const cur = res.checks.find((c) => c.id === 'currency');
  assert.equal(cur.status, 'info');
  assert.match(cur.message, /GBP 1,100 to USD 1,397 at the policy rate/);
  assert.equal(res.verdict, 'escalate');
  assert.equal(res.approver, 'Department Head');
});

test('posting a review adds one comment and one verdict label', async () => {
  const jira = createMockJira();
  const svc = createService({ jira, loadPolicy, llmExtract: null });
  const out = await svc.postReview('FIN-2');
  assert.equal(out.label, 'lens-escalate');
  assert.equal(jira.comments.length, 1);
  assert.deepEqual(jira.issues[1].fields.labels, ['lens-escalate']);
  // Re-posting replaces the label rather than stacking it.
  await svc.postReview('FIN-2');
  assert.deepEqual(jira.issues[1].fields.labels, ['lens-escalate']);
  const adf = jira.comments[0].body;
  assert.equal(adf.type, 'doc');
  assert.equal(adf.content[0].type, 'panel');
});

test('triage puts outside-policy requests first', async () => {
  const svc = createService({ jira: createMockJira(), loadPolicy, llmExtract: null });
  const t = await svc.triage('FIN', 20);
  assert.equal(t.count, DEMO_REQUESTS.length);
  assert.equal(t.requests[0].verdict, 'Outside policy');
  assert.equal(t.requests.at(-1).verdict, 'Ready for approval');
  const readyRows = t.requests.filter((r) => r.verdict === 'Ready for approval').length;
  assert.equal(t.ready, readyRows);
  assert.equal(t.needAttention, t.count - readyRows);
  assert.match(t.plainSummary, new RegExp(`${t.needAttention} needs? attention`));
  assert.equal(t.requests[0].isReady, undefined);
});

test('policy search answers with citations and limits', async () => {
  const svc = createService({ jira: createMockJira(), loadPolicy, llmExtract: null });
  const s = await svc.searchPolicy('What is the approval limit for software subscriptions?');
  assert.ok(s.passages.slice(0, 2).some((p) => p.section === 'Software and subscriptions'), JSON.stringify(s.passages.map((p) => p.section)));
  assert.equal(s.approvalLimits[0].category, 'Software');
  assert.equal(s.approvalLimits[0].approverAbove, 'IT Director');
});

test('unknown issue gives a clear error', async () => {
  const svc = createService({ jira: createMockJira(), loadPolicy, llmExtract: null });
  await assert.rejects(() => svc.check('FIN-999'), /not found/);
  await assert.rejects(() => svc.check(''), /No issue given/);
});

test('review comment is valid-looking ADF with links when pages have URLs', () => {
  const doc = reviewAdf({
    verdict: 'blocked', verdictLabel: 'Outside policy', approver: 'Finance controller', request: { amount: 10, currency: 'USD', category: 'Meals', vendor: 'X' },
    checks: [{ id: 'hard-limit', status: 'fail', message: 'Over cap.', citations: [{ page: 'Policy', section: 'Meals', url: 'https://example.atlassian.net/wiki/x' }] }],
  });
  const json = JSON.stringify(doc);
  assert.match(json, /"type":"link"/);
  assert.match(json, /"panelType":"error"/);
});

test('the LLM never supplies a missing business purpose', async () => {
  const jira = createMockJira();
  const llmExtract = async () => ({ amount: 64, currency: 'USD', category: 'Travel', vendor: 'Uber', purpose: 'client meeting' });
  const svc = createService({ jira, loadPolicy, llmExtract });
  const res = await svc.check('FIN-3');
  assert.ok(!res.aiAssisted.includes('purpose'));
  assert.equal(res.checks.find((c) => c.id === 'justification').status, 'fail');
  assert.equal(res.verdict, 'needs_info');
});

test('Check again passes fresh through to the policy loader', async () => {
  let seen = null;
  const svc = createService({ jira: createMockJira(), loadPolicy: async (o) => ((seen = o), loadPolicy()), llmExtract: null });
  await svc.check('FIN-1', { fresh: true });
  assert.deepEqual(seen, { fresh: true });
});

test('a project without a Labels field still gets the review, with the verdict saved as a property', async () => {
  const jira = createMockJira();
  jira.labelsBlocked = true;
  const svc = createService({ jira, loadPolicy, llmExtract: null });
  const out = await svc.postReview('FIN-2');
  assert.equal(jira.comments.length, 1);
  assert.equal(out.label, null);
  assert.match(out.labelNote, /issue property/);
  assert.equal(jira.properties['FIN-2'].verdict, 'escalate');
});

test('withKnownFacts reuses an amount read at review time, and never overwrites a parsed one', async () => {
  const { withKnownFacts } = await import('../src/core/service.js');
  const req = { amount: null, currency: null, category: null };
  const rec = { amount: 1100, currency: 'GBP', category: { key: 'meals', label: 'Meals' } };
  const out = withKnownFacts(req, rec);
  assert.equal(out.amount, 1100);
  assert.equal(out.currency, 'GBP');
  assert.equal(out.category.key, 'meals');
  assert.equal(withKnownFacts({ amount: 50, currency: 'USD', category: null }, rec).amount, 50);
  assert.equal(withKnownFacts(req, undefined), req);
});

test('triage and audit reuse facts saved at review time for a loosely written amount', async () => {
  const loose = [{ summary: 'Team dinner after launch', description: 'Took the team out to celebrate. About eleven hundred pounds for 8 people, receipt attached.' }];
  const jira = createMockJira(loose);
  const plain = createService({ jira, loadPolicy, llmExtract: null });
  const before = await plain.triage('FIN', 5);
  assert.equal(before.requests[0].amount, null);
  const svc = createService({ jira, loadPolicy, llmExtract: null, loadKnown: async () => [{ issueKey: 'FIN-1', amount: 1100, currency: 'GBP' }] });
  const t = await svc.triage('FIN', 5);
  assert.equal(t.requests[0].amount, 1100);
  assert.notEqual(t.requests[0].verdict, 'Missing information');
  const a = await svc.audit('FIN');
  assert.equal(a.results[0].amount, 1100);
});
