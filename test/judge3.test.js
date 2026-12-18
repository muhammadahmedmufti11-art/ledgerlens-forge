// Fixes from the third judge round: one next step on a held request, the stricter limit when
// policy pages disagree, clean citation paths, no filler amount line, chart statuses that line
// up, and a full "Why" on Spend Control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicyIndex } from '../src/core/policy.js';
import { evaluateRequest, summarize } from '../src/core/rules.js';
import { createRetriever, breadcrumb } from '../src/core/retrieve.js';
import { reviewAdf, problemsOf } from '../src/core/service.js';
import { buildStats } from '../src/core/stats.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const retriever = createRetriever(index.chunks);
const training = (amount, extra = {}) => ({
  issueKey: 'T-1', amount, currency: 'USD', category: { key: 'training', label: 'Training', how: 'field' },
  justification: 'course for the role', kind: 'expense', hasReceipt: true, receiptFiles: ['r.pdf'], ...extra,
});
const withTrainingCap = (cap) =>
  DEFAULT_POLICY_PAGES.map((p) => (p.id === 'builtin-approval-matrix'
    ? { ...p, title: 'Approval Matrix', url: 'https://x/wiki/m', body: p.body.replace('<td>Training</td><td>USD 500</td><td>Department Head</td><td>USD 2,000</td>', `<td>Training</td><td>USD 500</td><td>Department Head</td><td>${cap}</td>`) }
    : { ...p, url: 'https://x/wiki/e' }));
const commentText = (adf) => JSON.stringify(adf);

test('an over-cap request names one decider: the exception approver, in the finding, next step and assignment', () => {
  const r = evaluateRequest(training(2899), index, retriever);
  assert.equal(r.verdict, 'blocked');
  assert.equal(r.approver, 'Finance Controller');
  assert.match(r.checks.find((c) => c.id === 'hard-limit').message, /written exception from the Finance Controller/);
  assert.equal(r.checks.find((c) => c.id === 'approver'), undefined, 'no second approver finding');
  assert.match(r.nextStep, /^The Finance Controller decides: grant a written exception/);
  const text = commentText(reviewAdf(r, { autopilot: { assignedTo: 'acc-1', links: [] } }));
  assert.doesNotMatch(text, /Department Head/);
  assert.match(text, /Next step: /);
  assert.match(text, /\(Finance Controller\) for the decision/);
  assert.match(summarize(r), /Next step: The Finance Controller decides/);
});

test('over the cap and over an escalation tier, the tier waits behind the exception', () => {
  const r = evaluateRequest({ ...training(30000), category: { key: 'software', label: 'Software', how: 'field' } }, index, retriever);
  assert.equal(r.verdict, 'blocked');
  const tier = r.checks.find((c) => c.id === 'escalation');
  assert.equal(tier.status, 'info');
  assert.match(tier.message, /If the exception is granted/);
});

test('when the prose limit is stricter, the request is held as Needs confirmation, naming both pages and limits', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  const r = evaluateRequest(training(2899), idx, createRetriever(idx.chunks));
  assert.equal(r.verdict, 'needs_info');
  assert.equal(r.verdictLabel, 'Needs confirmation');
  assert.equal(r.hold, 'confirm');
  assert.equal(r.approver, 'Finance Controller');
  const k = r.checks.find((c) => c.id === 'policy-conflict');
  assert.equal(k.status, 'fail');
  assert.match(k.message, /Expense and Spend Policy \(sample\) says USD 2,000 per year/);
  assert.match(k.message, /Approval Matrix maximum is USD 3,000/);
  assert.match(k.message, /applied the stricter USD 2,000 per year/);
  assert.doesNotMatch(k.message, /used the matrix/);
  assert.match(r.nextStep, /Finance Controller confirms which Training limit applies/);
  // Under both limits nothing is held.
  assert.equal(evaluateRequest(training(400), idx, createRetriever(idx.chunks)).verdict, 'ready');
});

test('a conflict hold with missing details keeps the Missing information label and asks the requester first', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  const r = evaluateRequest(training(2899, { justification: null }), idx, createRetriever(idx.chunks));
  assert.equal(r.verdict, 'needs_info');
  assert.equal(r.verdictLabel, 'Missing information');
  assert.match(r.nextStep, /^The requester adds the business purpose; the Finance Controller then confirms/);
});

test('when the matrix is stricter, it is applied and the request is outside policy', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 1,500'));
  const r = evaluateRequest(training(1800), idx, createRetriever(idx.chunks));
  assert.equal(r.verdict, 'blocked');
  const k = r.checks.find((c) => c.id === 'policy-conflict');
  assert.equal(k.status, 'warn');
  assert.match(k.message, /applied the stricter USD 1,500 from the matrix/);
});

test('citation paths do not repeat a level', () => {
  assert.equal(breadcrumb('Approval Matrix', 'Approval matrix › Training'), 'Approval Matrix › Training');
  assert.equal(breadcrumb('Travel', 'Travel'), 'Travel');
  assert.equal(breadcrumb('Expense Policy', 'Receipts'), 'Expense Policy › Receipts');
  const idx = buildPolicyIndex(withTrainingCap('USD 2,000'));
  const r = evaluateRequest(training(2899), idx, createRetriever(idx.chunks));
  const cap = r.checks.find((c) => c.id === 'hard-limit');
  assert.equal(cap.citations[0].path, 'Approval Matrix › Training');
  assert.doesNotMatch(commentText(reviewAdf(r)), /Approval Matrix › Approval matrix/i);
});

test('the comment leaves out "Amount found" unless AI read the amount', () => {
  const r = evaluateRequest(training(400), index, retriever);
  assert.doesNotMatch(commentText(reviewAdf(r)), /Amount found/);
  assert.match(commentText(reviewAdf({ ...r, aiAssisted: ['amount'] })), /Amount found/);
});

test('both charts list every status, in one order, with short labels', () => {
  const rows = [
    { verdict: 'blocked', usdAmount: 100, category: 'Meals', problems: [] },
    { verdict: 'ready', usdAmount: 50, category: 'Travel', problems: [] },
  ];
  const s = buildStats(rows);
  const order = ['Outside policy', 'Needs info', 'Senior approval', 'Ready'];
  assert.deepEqual(s.byVerdict.map((v) => v.status), order);
  assert.deepEqual(s.byVerdict.map((v) => v.label), order);
  for (const cat of ['Meals', 'Travel']) assert.deepEqual(s.byCategory.filter((x) => x.category === cat).map((x) => x.type), order);
});

test('Spend Control "Why" lists every finding, the same as the triage action', () => {
  const r = evaluateRequest({ ...training(400), category: { key: 'meals', label: 'Meals', how: 'field' }, justification: null, hasReceipt: false, receiptFiles: [] }, index, retriever);
  const problems = problemsOf(r.checks);
  const s = buildStats([{ issueKey: 'T-1', verdict: r.verdict, verdictLabel: r.verdictLabel, usdAmount: 400, category: 'Meals', problems, open: true }]);
  const why = s.attention[0].why;
  assert.match(why, /No business purpose given\./);
  assert.match(why, /receipt or invoice is required/);
  assert.equal(why, problems.join(' '));
});

test('a conflict hold drops the looser cap pass and makes the routing conditional', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  const r = evaluateRequest(training(2400), idx, createRetriever(idx.chunks));
  assert.equal(r.hold, 'confirm');
  assert.ok(!r.checks.some((c) => c.id === 'hard-limit' && c.status === 'pass'), 'no "under the cap" line beside the hold');
  const ap = r.checks.find((c) => c.id === 'approver');
  if (ap) {
    assert.equal(ap.status, 'info');
    assert.match(ap.message, /^If the USD 3,000 limit is confirmed/);
  }
});
