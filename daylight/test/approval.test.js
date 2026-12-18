// Compliance sign-off: segregation of duties, approver groups, approvals pinned to the request as
// approved, and a workflow validator that fails closed. Also the demo set-up fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { APPROVED_LABEL, checkApproval, labelAdds, contentChangedAfter, requestFingerprint, validateBooking } from '../src/core/approval.js';
import { createService } from '../src/core/service.js';
import { parseNppes } from '../src/core/npi.js';
import { demoLookup, DEMO_NPIS } from '../src/data/demo-registry.js';
import { demoRequests, demoDate, usDay, ordinaryWeekday } from '../src/data/demo-requests.js';
import { parseHcpPolicy } from '../src/core/policy.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';

const REPORTER = 'acc-field-rep';
const COMPLIANCE = 'acc-compliance';
const OTHER = 'acc-other';

const labelChange = (id, created, accountId, from, to) => ({ id: String(id), created, author: { accountId, displayName: accountId }, items: [{ field: 'labels', fieldId: 'labels', fromString: from, toString: to }] });
const descChange = (id, created, accountId) => ({ id: String(id), created, author: { accountId }, items: [{ field: 'description', fieldId: 'description', fromString: 'old', toString: 'new' }] });
const approvedBy = (accountId, id = 10, created = '2026-12-18T10:00:00.000+0000') => labelChange(id, created, accountId, 'daylight-review', `daylight-review ${APPROVED_LABEL}`);

const base = (over = {}) => ({
  labels: ['daylight-review', APPROVED_LABEL],
  reporterId: REPORTER,
  creatorId: REPORTER,
  histories: [approvedBy(COMPLIANCE)],
  stored: null,
  settings: {},
  fingerprint: 'fp-1',
  total: 2400,
  isInGroups: async () => false,
  ...over,
});

test('approval: no label means no sign-off', async () => {
  const a = await checkApproval(base({ labels: ['daylight-review'] }));
  assert.equal(a.ok, false);
  assert.equal(a.reason, 'missing');
  assert.match(a.message, /needs compliance review \(\$2,400\)/);
});

test('approval: the requester cannot approve their own request', async () => {
  const a = await checkApproval(base({ histories: [approvedBy(REPORTER)] }));
  assert.equal(a.ok, false);
  assert.equal(a.reason, 'self');
  // Nor can whoever created it, if the reporter field was changed to someone else.
  const b = await checkApproval(base({ reporterId: OTHER, histories: [approvedBy(REPORTER)] }));
  assert.equal(b.reason, 'self');
});

test('approval: someone else signs off, and the request as approved is pinned', async () => {
  const a = await checkApproval(base());
  assert.equal(a.ok, true);
  assert.deepEqual(a.capture, { historyId: '10', fingerprint: 'fp-1', by: COMPLIANCE, at: '2026-12-18T10:00:00.000+0000' });
});

test('approval: a label Daylight cannot trace to a person is refused', async () => {
  const a = await checkApproval(base({ histories: [] }));
  assert.equal(a.ok, false);
  assert.equal(a.reason, 'untraced');
});

test('approval: when approver groups are set, only their members can sign off', async () => {
  const settings = { approverGroups: ['compliance-team'] };
  const no = await checkApproval(base({ settings, isInGroups: async () => false }));
  assert.equal(no.ok, false);
  assert.equal(no.reason, 'not-approver');
  assert.match(no.message, /compliance-team/);
  let asked;
  const yes = await checkApproval(base({ settings, isInGroups: async (id, groups) => ((asked = [id, groups]), true) }));
  assert.equal(yes.ok, true);
  assert.deepEqual(asked, [COMPLIANCE, ['compliance-team']]);
  // A named account works without a group lookup; the requester still cannot approve even if listed.
  assert.equal((await checkApproval(base({ settings: { approverAccountIds: [COMPLIANCE] } }))).ok, true);
  assert.equal((await checkApproval(base({ settings: { approverAccountIds: [REPORTER] }, histories: [approvedBy(REPORTER)] }))).reason, 'self');
});

test('approval: a change to the request after sign-off voids it', async () => {
  const stored = { historyId: '10', fingerprint: 'fp-1' };
  assert.equal((await checkApproval(base({ stored }))).ok, true);
  const changed = await checkApproval(base({ stored, fingerprint: 'fp-2' }));
  assert.equal(changed.ok, false);
  assert.equal(changed.reason, 'stale');
  assert.match(changed.message, /^Approval no longer matches the request; ask Compliance to re-approve/);
  // First seen after an edit: Daylight cannot know what was approved, so the approval does not count.
  const editedAfter = await checkApproval(base({ histories: [approvedBy(COMPLIANCE), descChange(11, '2026-12-18T11:00:00.000+0000', REPORTER)] }));
  assert.equal(editedAfter.reason, 'stale');
  // Edits before the sign-off are fine: the approver saw them.
  const editedBefore = await checkApproval(base({ histories: [descChange(9, '2026-12-18T09:00:00.000+0000', REPORTER), approvedBy(COMPLIANCE)] }));
  assert.equal(editedBefore.ok, true);
  // Re-approval (label removed and added again) pins the new version.
  const again = [
    approvedBy(COMPLIANCE),
    descChange(11, '2026-12-18T11:00:00.000+0000', REPORTER),
    labelChange(12, '2026-12-18T12:00:00.000+0000', COMPLIANCE, `daylight-review ${APPROVED_LABEL}`, 'daylight-review'),
    labelChange(13, '2026-12-18T12:05:00.000+0000', COMPLIANCE, 'daylight-review', `daylight-review ${APPROVED_LABEL}`),
  ];
  const re = await checkApproval(base({ stored, fingerprint: 'fp-2', histories: again }));
  assert.equal(re.ok, true);
  assert.equal(re.capture.historyId, '13');
  assert.equal(labelAdds(again).length, 2);
  assert.equal(contentChangedAfter(again, labelAdds(again)[1]), false);
});

const nppes = {
  lookupMany: async (npis) => Object.fromEntries(npis.map((n) => [n, demoLookup(n) ? { ...parseNppes(demoLookup(n), n), demo: true } : { npi: n, found: false }])),
  lookupNpi: async (n) => (demoLookup(n) ? { ...parseNppes(demoLookup(n), n), demo: true } : null),
  demoClinicians: () => Object.keys(DEMO_NPIS).map((n) => ({ ...parseNppes(demoLookup(n), n), demo: true })),
};
const store = { listPayments: async () => [], paymentsFor: async () => [], listRequests: async () => [], getRequest: async () => null };
const svc = createService({ jira: {}, nppes, loadPolicy: async () => ({ policy: parseHcpPolicy(DEFAULT_POLICY_PAGES[0]), source: 'sample' }), store, now: () => new Date('2026-12-17T10:00:00Z') });

test('fingerprint: follows amounts, lines and recipients, not wording', async () => {
  const t = 'Consulting fee for Dr. Daniel Okafor NPI 1900000021 on Dec 28 2026: $2,400 for 4 hours, payer strategy review. Signed contract attached. Needs assessment attached.';
  const fp = requestFingerprint(await svc.checkText(t));
  assert.equal(requestFingerprint(await svc.checkText(t.replace('payer strategy review', 'review of payer strategy'))), fp);
  assert.notEqual(requestFingerprint(await svc.checkText(t.replace('$2,400', '$4,800'))), fp);
  assert.notEqual(requestFingerprint(await svc.checkText(t.replace('Daniel Okafor NPI 1900000021', 'Samuel Whitfield NPI 1900000054'))), fp);
  assert.notEqual(requestFingerprint(await svc.checkText(`${t} Dinner $300 for 4 attendees.`)), fp);
});

test('validator: fails closed, refuses Blocked, and needs a valid sign-off for review', async () => {
  const deps = (r, approval = { ok: true }) => ({ checkIssue: async () => r, approvalFor: async () => approval });
  const clear = { verdictKey: 'clear', total: 100, lines: [{}] };
  assert.equal((await validateBooking({}, deps(clear))).result, false);
  assert.equal((await validateBooking({ issue: {} }, deps(clear))).result, false);
  assert.equal((await validateBooking({ issue: { key: 'HCP-3' } }, deps(clear))).result, true);
  assert.equal((await validateBooking({ issue: { id: '10003' } }, deps(clear))).result, true);
  const blocked = await validateBooking({ issue: { key: 'HCP-1' } }, deps({ verdictKey: 'block', total: 6170, lines: [{}] }));
  assert.equal(blocked.result, false);
  assert.match(blocked.errorMessage, /Blocked \(\$6,170\)/);
  const review = { verdictKey: 'review', total: 2400, lines: [{}] };
  assert.equal((await validateBooking({ issue: { key: 'HCP-4' } }, deps(review, { ok: true }))).result, true);
  const stale = await validateBooking({ issue: { key: 'HCP-4' } }, deps(review, { ok: false, message: 'Approval no longer matches the request; ask Compliance to re-approve.' }));
  assert.equal(stale.result, false);
  assert.match(stale.errorMessage, /no longer matches/);
  assert.equal((await validateBooking({ issue: { key: 'HCP-9' } }, deps({ verdictKey: 'clear', lines: [] }))).result, false);
  const down = await validateBooking({ issue: { key: 'HCP-4' } }, { checkIssue: async () => { throw new Error('Jira is down'); }, approvalFor: async () => ({ ok: true }) });
  assert.equal(down.result, false);
});

test('demo: five requests, with the Okafor consulting request fourth, dated on an ordinary weekday', () => {
  const reqs = demoRequests('Dec 28 2026');
  assert.equal(reqs.length, 5);
  assert.equal(reqs[3].summary, 'Consulting: Dr. Daniel Okafor, payer strategy');
  // Set up on Dec 18, a week out would be Christmas Day: the demo moves to the next ordinary weekday.
  const d = demoDate(new Date('2026-12-18T10:00:00Z'));
  assert.equal(usDay(d), 'Dec 28 2026');
  for (let i = 0; i < 400; i += 3) {
    const day = demoDate(new Date(Date.UTC(2026, 0, 1) + i * 86400000));
    assert.ok(![0, 6].includes(day.getUTCDay()), usDay(day));
    assert.notEqual(day.toISOString().slice(5, 10), '12-25');
  }
  assert.equal(usDay(ordinaryWeekday(new Date('2027-01-08T00:00:00Z'))), 'Jan 8 2027');
});
