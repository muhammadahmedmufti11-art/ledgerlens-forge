import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicyIndex, parseMoney } from '../src/core/policy.js';
import { createRetriever } from '../src/core/retrieve.js';
import { extractRequest } from '../src/core/extract.js';
import { evaluateRequest, summarize, approverFor, VERDICT } from '../src/core/rules.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { adfToText } from '../src/core/text.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const retriever = createRetriever(index.chunks);

const adf = (s) => ({ type: 'doc', version: 1, content: s.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) });
const issue = (key, summary, desc, extra = {}) => ({ key, fields: { summary, description: adf(desc), created: '2026-12-10T10:00:00.000+0000', attachment: [], labels: [], reporter: { accountId: 'u1', displayName: 'Sara Khan' }, ...extra } });

test('parses money in many formats', () => {
  assert.equal(parseMoney('USD 1,500'), 1500);
  assert.equal(parseMoney('$2.5k'), 2500);
  assert.equal(parseMoney('€ 350.50'), 350.5);
  assert.equal(parseMoney('No limit'), Infinity);
  assert.equal(parseMoney('—'), null);
});

test('builds matrix, chunks and escalation tiers from policy pages', () => {
  assert.equal(index.matrix.length, 9);
  const travel = index.matrix.find((r) => r.key === 'travel');
  assert.deepEqual([travel.autoApproveUpTo, travel.hardLimit, travel.receiptOver, travel.approver], [1500, 8000, 25, 'Department Head']);
  assert.ok(index.chunks.length > 10);
  assert.deepEqual(index.escalations.map((e) => [e.threshold, e.approver]), [[10000, 'CFO'], [50000, 'CEO and CFO']]);
});

test('retrieval finds the right clause', () => {
  assert.equal(retriever.search('how much can I spend on a hotel in London per night')[0].heading, 'Travel');
  assert.equal(retriever.search('client dinner alcohol limit')[0].heading, 'Meals and entertainment');
  assert.equal(retriever.search('can I split a purchase into two requests')[0].heading, 'Splitting purchases');
  assert.equal(retriever.search('new saas subscription security review')[0].heading, 'Software and subscriptions');
});

test('ADF flattening keeps lines', () => {
  assert.equal(adfToText(adf('a\nb')).trim(), 'a\nb');
});

test('small meal with receipt is ready for the line manager', () => {
  const req = extractRequest(issue('FIN-1', 'Client lunch with Acme', 'Amount: $86.40\nCategory: Meals\nVendor: Nando\'s\nPurpose: quarterly review lunch with Acme Corp procurement team\nDate: 2026-12-09', { attachment: [{ filename: 'receipt-nandos.jpg', mimeType: 'image/jpeg' }] }), index.matrix);
  const r = evaluateRequest(req, index, retriever);
  assert.equal(r.verdict, VERDICT.READY);
  assert.equal(r.approver, 'Line manager');
});

test('software over manager limit escalates to IT Director', () => {
  const req = extractRequest(issue('FIN-2', 'Figma organization plan renewal', 'We need to renew Figma for the design team.\nAmount: USD 4,200\nVendor: Figma Inc\nPurpose: design team of 9 needs shared libraries for the Q1 product launch'), index.matrix);
  assert.equal(req.category.key, 'software');
  const r = evaluateRequest(req, index, retriever);
  assert.equal(r.verdict, VERDICT.ESCALATE);
  assert.equal(r.approver, 'IT Director');
  assert.ok(r.checks.find((c) => c.id === 'approver').citations.length > 0);
});

test('missing receipt and purpose means needs info', () => {
  const req = extractRequest(issue('FIN-3', 'Uber rides', 'Uber to airport $64'), index.matrix);
  const r = evaluateRequest(req, index, retriever);
  assert.equal(r.verdict, VERDICT.NEEDS_INFO);
  assert.deepEqual(r.missing.sort(), ['justification', 'receipt']);
});

test('over the hard cap is blocked', () => {
  const req = extractRequest(issue('FIN-4', 'Conference ticket', 'Category: Training\nAmount: $2,899\nVendor: re:Invent\nPurpose: AWS conference for the platform team lead', { attachment: [{ filename: 'invoice.pdf', mimeType: 'application/pdf' }] }), index.matrix);
  const r = evaluateRequest(req, index, retriever);
  assert.equal(r.verdict, VERDICT.BLOCKED);
});

test('large spend hits the CFO tier', () => {
  const req = extractRequest(issue('FIN-5', 'Brand agency retainer', 'Category: Professional services\nAmount: USD 18,000\nVendor: Northwind Studio\nPurpose: Q1 brand refresh agreed in the marketing plan', { attachment: [{ filename: 'SOW-northwind.pdf', mimeType: 'application/pdf' }] }), index.matrix);
  const r = evaluateRequest(req, index, retriever);
  assert.equal(r.verdict, VERDICT.ESCALATE);
  assert.equal(r.approver, 'CFO');
});

test('duplicate and split purchases are caught', () => {
  const a = extractRequest(issue('FIN-6', 'Monitor', 'Category: Hardware\nAmount: $420\nVendor: Dell\nPurpose: second monitor for data work\nDate: 2026-12-01', { attachment: [{ filename: 'receipt.pdf', mimeType: 'application/pdf' }] }), index.matrix);
  const b = extractRequest(issue('FIN-7', 'Monitor arm and dock', 'Category: Hardware\nAmount: $380\nVendor: Dell\nPurpose: dock for the new monitor\nDate: 2026-12-05', { attachment: [{ filename: 'receipt.pdf', mimeType: 'application/pdf' }] }), index.matrix);
  const c = extractRequest(issue('FIN-8', 'Monitor', 'Category: Hardware\nAmount: $420\nVendor: Dell Inc.\nPurpose: second monitor for data work\nDate: 2026-12-02', { attachment: [{ filename: 'receipt.pdf', mimeType: 'application/pdf' }] }), index.matrix);
  const split = evaluateRequest(b, index, retriever, { others: [a] });
  assert.ok(split.split, 'split purchase detected');
  assert.equal(split.verdict, VERDICT.ESCALATE);
  const dup = evaluateRequest(c, index, retriever, { others: [a, b] });
  assert.equal(dup.verdict, VERDICT.BLOCKED);
  assert.equal(dup.duplicates[0].issueKey, 'FIN-6');
  assert.match(summarize(dup), /Possible duplicate of FIN-6/);
});

test('info-panel macro text is kept, matrix without an up-to column does not escalate everything', () => {
  const idx = buildPolicyIndex([{ id: 'p', title: 'Policy', body: '<h2>Meals</h2><ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Note</ac:parameter><ac:rich-text-body><p>Alcohol is never reimbursed.</p></ac:rich-text-body></ac:structured-macro><table><tr><th>Category</th><th>Maximum</th></tr><tr><td>Meals</td><td>USD 200</td></tr></table>' }]);
  assert.ok(idx.chunks.some((c) => /Alcohol is never reimbursed/.test(c.text)));
  const req = extractRequest(issue('M-1', 'Lunch', 'Category: Meals\nAmount: $50\nPurpose: team lunch with new hire on first day'), idx.matrix);
  const r = evaluateRequest(req, idx, createRetriever(idx.chunks));
  assert.equal(r.verdict, VERDICT.READY);
});

test('keyword hints match whole words only', () => {
  const req = extractRequest(issue('K-1', 'Stripe fee', 'Amount: $30\nPayment fees for uploads'), index.matrix);
  assert.equal(req.category, null);
  const trip = extractRequest(issue('K-2', 'Trip to London', 'Amount: $300\nflight to London'), index.matrix);
  assert.equal(trip.vendor, '');
  assert.equal(trip.category.key, 'travel');
});

test('foreign currency gets a warning', () => {
  const req = extractRequest(issue('C-1', 'Taxi', 'Amount: PKR 5,000\nCategory: Travel\nPurpose: client visit in Islamabad'), index.matrix);
  const r = evaluateRequest(req, index, retriever);
  const cur = r.checks.find((c) => c.id === 'currency');
  assert.equal(cur.status, 'info');
  assert.match(cur.message, /PKR 5,000 to USD 18 at the policy rate/);
  assert.equal(r.verdict, 'ready', 'USD 18 is inside the travel line-manager limit');
  // A currency the policy has no rate for is still flagged for a human.
  const req2 = extractRequest(issue('C-2', 'Taxi', 'Amount: CHF 500\nCategory: Travel\nPurpose: client visit in Zurich'), index.matrix);
  assert.equal(req2.currency, 'CHF');
  assert.equal(evaluateRequest(req2, index, retriever).checks.find((c) => c.id === 'currency').status, 'warn');
});

test('summarize keeps each finding next to its own policy link', () => {
  const text = summarize({
    issueKey: 'FIN-3', verdict: 'needs_info', verdictLabel: 'Missing information',
    request: { amount: 64, currency: 'USD', category: 'Travel', vendor: 'Uber' },
    checks: [
      { status: 'fail', message: 'No business purpose given.', citations: [{ page: 'Expense and Spend Policy', section: 'General principles', url: 'https://x/policy#general' }] },
      { status: 'pass', message: 'Under the cap.', citations: [{ page: 'Approval Matrix', section: 'Approval matrix', url: 'https://x/matrix' }] },
      { status: 'fail', message: 'A receipt is required over USD 25.', citations: [{ page: 'Expense and Spend Policy', section: 'Receipts and invoices', url: 'https://x/policy#receipts' }] },
    ],
  });
  assert.match(text, /- A receipt is required over USD 25\. \[Policy: Expense and Spend Policy, Receipts and invoices: https:\/\/x\/policy#receipts\]/);
  assert.doesNotMatch(text, /matrix/);
});

test('approverFor matches a role whatever its capitals', () => {
  assert.equal(approverFor({ 'Finance controller': 'acc-1' }, 'Finance Controller'), 'acc-1');
  assert.equal(approverFor({ CFO: 'acc-2' }, 'CFO'), 'acc-2');
  assert.equal(approverFor({}, 'CFO'), null);
});
