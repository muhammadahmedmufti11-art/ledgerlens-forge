// Fixes from the second judge round: form fields, duplicates, split currency, yearly allowance,
// the exception approver, and categories restored from saved records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicyIndex, anchorFor } from '../src/core/policy.js';
import { evaluateRequest } from '../src/core/rules.js';
import { findDuplicates } from '../src/core/duplicates.js';
import { extractRequest } from '../src/core/extract.js';
import { matchFieldRoles, structuredText } from '../src/core/fields.js';
import { createRetriever } from '../src/core/retrieve.js';
import { withKnownFacts } from '../src/core/service.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const retriever = createRetriever(index.chunks);
const alice = { accountId: 'a', displayName: 'Alice' };
const bob = { accountId: 'b', displayName: 'Bob' };

test('Amount, Currency, Category and Vendor fields are read and win over the description', () => {
  const roles = matchFieldRoles([
    { id: 'summary', name: 'Summary', custom: false },
    { id: 'customfield_10050', name: 'Amount', custom: true },
    { id: 'customfield_10051', name: 'Currency', custom: true },
    { id: 'customfield_10052', name: 'Expense category', custom: true },
    { id: 'customfield_10053', name: 'Vendor', custom: true },
    { id: 'customfield_10054', name: 'Business purpose', custom: true },
  ]);
  assert.deepEqual(roles.map((r) => r.role), ['amount', 'currency', 'category', 'vendor', 'purpose']);
  const fields = {
    summary: 'Client dinner',
    description: 'Dinner with the Acme team, about 300 dollars in total.',
    customfield_10050: 412.5,
    customfield_10051: { value: 'GBP' },
    customfield_10052: { value: 'Meals' },
    customfield_10053: 'Dishoom',
    customfield_10054: 'Renewal talks with Acme',
  };
  const issue = { key: 'F-1', fields, structured: structuredText(fields, roles) };
  const req = extractRequest(issue, index.matrix);
  assert.equal(req.amount, 412.5);
  assert.equal(req.currency, 'GBP');
  assert.equal(req.category.key, 'meals');
  assert.equal(req.vendor, 'Dishoom');
  assert.equal(req.justification, 'Renewal talks with Acme');
  assert.deepEqual(req.fieldsUsed, ['Amount', 'Currency', 'Expense category', 'Vendor', 'Business purpose']);
});

test('same amount on the same date is a duplicate only from the same requester', () => {
  const mk = (key, reporter, vendor, created) => ({ issueKey: key, amount: 420, currency: 'USD', vendor, expenseDate: '2026-12-01', created, reporter });
  const req = mk('F-2', alice, 'Delta', '2026-12-02T10:00:00Z');
  assert.equal(findDuplicates(req, [mk('F-1', bob, 'Hilton', '2026-12-02T09:00:00Z')]).matches.length, 0);
  const same = findDuplicates(req, [mk('F-1', alice, 'Uber', '2026-12-02T09:00:00Z')]).matches;
  assert.equal(same[0].strength, 2);
  // 420 GBP is not 420 USD.
  assert.equal(findDuplicates(req, [{ ...mk('F-1', alice, 'Delta', '2026-12-02T09:00:00Z'), currency: 'GBP' }]).matches.filter((m) => m.strength >= 2).length, 0);
});

test('split purchases add up in the policy currency', () => {
  const toBase = (a, c) => (c === 'GBP' ? a * 1.27 : a);
  const req = { issueKey: 'F-3', amount: 400, currency: 'GBP', vendor: 'Dell', created: '2026-12-03T10:00:00Z', reporter: alice };
  const earlier = { issueKey: 'F-2', amount: 450, currency: 'USD', vendor: 'Dell', created: '2026-12-02T10:00:00Z', reporter: alice };
  const out = findDuplicates(req, [earlier], { limit: 900, toBase });
  assert.ok(out.split, 'GBP 400 is USD 508, so with USD 450 it crosses USD 900');
  assert.equal(out.split.total, 958);
});

test('a yearly allowance counts the requester\'s earlier requests in that category', () => {
  const t = (key, amount, created, reporter = alice) => ({
    issueKey: key, amount, currency: 'USD', category: { key: 'training', label: 'Training' }, justification: 'course for the role',
    kind: 'reimbursement', hasReceipt: true, receiptFiles: ['r.pdf'], created, reporter, vendor: `V${key}`, summary: `Online course ${key}`,
  });
  assert.ok(index.annualCaps.training, 'the sample policy says Training is covered up to USD 2,000 per year');
  const others = [t('F-1', 900, '2026-03-01T00:00:00Z'), t('F-2', 800, '2026-06-01T00:00:00Z'), t('F-9', 1500, '2026-06-01T00:00:00Z', bob)];
  const r = evaluateRequest(t('F-3', 450, '2026-12-01T00:00:00Z'), index, retriever, { others });
  const c = r.checks.find((x) => x.id === 'annual-allowance');
  assert.equal(c.status, 'warn');
  assert.match(c.message, /F-1, F-2/);
  assert.match(c.message, /2,150/);
  assert.match(c.citations[0].section, /Training/);
  assert.equal(r.verdict, 'escalate');
  const fine = evaluateRequest(t('F-4', 450, '2026-12-01T00:00:00Z', bob), index, retriever, { others });
  assert.equal(fine.checks.find((x) => x.id === 'annual-allowance').status, 'pass', 'Bob: 1,500 + 450 = 1,950, under 2,000');
});

test('a yearly allowance only covers what its clause names', () => {
  const hw = (key, amount, summary, created) => ({
    issueKey: key, amount, currency: 'USD', category: { key: 'hardware', label: 'Hardware' }, justification: 'for work', summary,
    kind: 'reimbursement', hasReceipt: true, receiptFiles: ['r.pdf'], created, reporter: alice, vendor: `V${key}`,
  });
  const others = [hw('H-1', 420, 'Second monitor', '2026-12-01T00:00:00Z')];
  const work = evaluateRequest(hw('H-2', 380, 'Monitor dock and arm', '2026-12-02T00:00:00Z'), index, retriever, { others });
  assert.equal(work.checks.find((x) => x.id === 'annual-allowance'), undefined, 'the home-office allowance does not cover work monitors');
  const home = evaluateRequest(hw('H-3', 300, 'Home office chair', '2026-12-02T00:00:00Z'), index, retriever, { others: [hw('H-0', 350, 'Home office desk', '2026-11-01T00:00:00Z')] });
  assert.equal(home.checks.find((x) => x.id === 'annual-allowance').status, 'warn');
});

test('a blocked request goes to whoever the policy says approves exceptions', () => {
  assert.equal(index.exceptionApprover.role, 'Finance Controller');
  const edited = DEFAULT_POLICY_PAGES.map((p) => ({ ...p, body: p.body.replace(/exception approved by the Finance Controller/g, 'exception approved by the VP Finance') }));
  const idx = buildPolicyIndex(edited);
  assert.equal(idx.exceptionApprover.role, 'VP Finance');
  const r = evaluateRequest({ issueKey: 'F-5', amount: 9000, currency: 'USD', category: { key: 'travel', label: 'Travel' }, justification: 'trip', kind: 'reimbursement', hasReceipt: true, receiptFiles: ['r.pdf'] }, idx, createRetriever(idx.chunks));
  assert.equal(r.verdict, 'blocked');
  assert.equal(r.approver, 'VP Finance');
});

test('a category saved by name is restored, so Spend Control and the review agree', () => {
  const out = withKnownFacts({ amount: null, category: null }, { amount: 1100, currency: 'GBP', category: 'Meals' }, index.matrix);
  assert.equal(out.category.key, 'meals');
  assert.equal(out.amount, 1100);
});

test('citation links use Confluence Cloud heading anchors', () => {
  assert.equal(anchorFor('Training and conferences'), 'Training-and-conferences');
});

test('two people buying the same thing from the same vendor is not blocked as a duplicate', () => {
  const mine = { issueKey: 'F-2', amount: 340, currency: 'USD', vendor: 'Dell', created: '2026-12-02T10:00:00Z', reporter: bob };
  const theirs = { issueKey: 'F-1', amount: 340, currency: 'USD', vendor: 'Dell', created: '2026-12-01T10:00:00Z', reporter: alice };
  const dup = findDuplicates(mine, [theirs]);
  assert.equal(dup.matches.filter((m) => m.strength >= 2).length, 0);
  assert.equal(dup.matches[0].sameRequester, false);
  // A different person's purchase never counts toward a split either.
  assert.equal(findDuplicates({ ...mine, amount: 300 }, [{ ...theirs, amount: 300 }], { limit: 500 }).split, null);
  // The same person resubmitting it still is a duplicate.
  assert.equal(findDuplicates(mine, [{ ...theirs, reporter: bob }]).matches[0].strength, 3);
});

import { changeStillRelevant } from '../src/core/recheck.js';

test('a policy edit from before every current request is not shown as news', () => {
  const change = { at: '2026-12-17T10:00:00Z', flips: [] };
  assert.equal(changeStillRelevant(change, [{ checkedAt: '2026-12-17T11:00:00Z' }]), null);
  assert.equal(changeStillRelevant(change, [{ checkedAt: '2026-12-17T09:00:00Z' }, { checkedAt: '2026-12-17T11:00:00Z' }]), change);
  assert.equal(changeStillRelevant(change, []), change);
  assert.equal(changeStillRelevant(null, []), null);
});
