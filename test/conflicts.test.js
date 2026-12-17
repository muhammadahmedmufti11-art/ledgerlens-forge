import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicyIndex } from '../src/core/policy.js';
import { evaluateRequest } from '../src/core/rules.js';
import { createRetriever } from '../src/core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';

const withTrainingCap = (cap) =>
  DEFAULT_POLICY_PAGES.map((p) => (p.id === 'builtin-approval-matrix'
    ? { ...p, url: 'https://x/wiki/m', body: p.body.replace('<td>Training</td><td>USD 500</td><td>Department Head</td><td>USD 2,000</td>', `<td>Training</td><td>USD 500</td><td>Department Head</td><td>${cap}</td>`) }
    : { ...p, url: 'https://x/wiki/e' }));

const req = (amount) => ({ issueKey: 'T-1', amount, currency: 'USD', category: { key: 'training', label: 'Training', how: 'field' }, justification: 'course for the role', kind: 'expense', hasReceipt: true, receiptFiles: ['r.pdf'] });

test('the sample policy has no conflicts', () => {
  const idx = buildPolicyIndex(DEFAULT_POLICY_PAGES);
  assert.deepEqual(idx.conflicts, []);
});

test('a prose cap that differs from the matrix is found, per-person limits are not', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  assert.equal(idx.conflicts.length, 1);
  const [k] = idx.conflicts;
  assert.equal(k.category, 'Training');
  assert.equal(k.proseAmount, 2000);
  assert.equal(k.matrixAmount, 3000);
  assert.match(k.prose.heading, /Training/);
});

test('a request in the gap gets a cited warning; one outside the gap does not', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  const r = createRetriever(idx.chunks);
  const inGap = evaluateRequest(req(2899), idx, r);
  const warn = inGap.checks.find((c) => c.id === 'policy-conflict');
  assert.ok(warn, 'conflict warning present');
  assert.match(warn.message, /says USD 2,000 per year for Training/);
  assert.match(warn.message, /maximum is USD 3,000/);
  assert.equal(warn.citations[0].section, 'Training and conferences');
  const small = evaluateRequest(req(400), idx, r);
  assert.equal(small.checks.find((c) => c.id === 'policy-conflict'), undefined);
  assert.equal(small.verdict, 'ready');
});

test('cap and approver findings cite the matrix row first', () => {
  const idx = buildPolicyIndex(withTrainingCap('USD 3,000'));
  const r = createRetriever(idx.chunks);
  const res = evaluateRequest(req(3500), idx, r);
  const cap = res.checks.find((c) => c.id === 'hard-limit');
  assert.equal(cap.status, 'fail');
  assert.match(cap.citations[0].page, /Approval Matrix/);
  assert.match(cap.citations[0].section, /› Training$/);
});
