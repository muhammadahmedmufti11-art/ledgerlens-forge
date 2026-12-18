import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/core/service.js';
import { createAutopilot, autopilotProjects } from '../src/core/autopilot.js';
import { buildStats } from '../src/core/stats.js';
import { buildPolicyIndex } from '../src/core/policy.js';
import { createRetriever } from '../src/core/retrieve.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { DEMO_REQUESTS, LIVE_REQUEST } from '../demo/requests.js';
import { createMockJira } from './mock-jira.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const loadPolicy = async () => ({ index, retriever: createRetriever(index.chunks), source: 'sample', note: null });

function mockStore(settings = null) {
  const claims = new Set();
  const records = {};
  return {
    records,
    async getSettings() { return settings; },
    async claim(k) { if (claims.has(k)) return false; claims.add(k); return true; },
    async putRecord(r) { records[r.issueKey] = r; },
  };
}

function setup(settings = { projects: ["FIN"] }) {
  const jira = createMockJira([...DEMO_REQUESTS, LIVE_REQUEST]);
  jira.links = [];
  jira.linkIssues = async (type, from, to) => { jira.links.push([type, from, to]); };
  const store = mockStore(settings);
  const service = createService({ jira, loadPolicy, llmExtract: null });
  const created = Date.parse(jira.issues[9].fields.created);
  const ap = createAutopilot({ service, jira, store, now: () => created + 6000 });
  return { jira, store, ap, service };
}

test('Autopilot catches the third part of a split purchase, links it and comments as the app', async () => {
  const { jira, store, ap } = setup();
  const out = await ap.run('FIN-10', 'FIN');
  assert.equal(out.reviewed, true);
  assert.equal(out.record.verdict, 'escalate');
  assert.equal(out.record.approver, 'IT Director');
  assert.equal(out.record.split.total, 1140); // 420 + 380 + 340; the resubmitted monitor counts once
  assert.deepEqual(out.record.split.issues.sort(), ['FIN-6', 'FIN-7']);
  assert.deepEqual(jira.links.map((l) => l.join(' ')).sort(), ['Relates FIN-10 FIN-6', 'Relates FIN-10 FIN-7']);
  assert.equal(out.record.seconds, 6);
  assert.equal(jira.comments.length, 1);
  const text = JSON.stringify(jira.comments[0].body);
  assert.match(text, /Autopilot reviewed this request when it was raised/);
  // The comment makes no timing claim; the measured figure stays in the record only.
  assert.doesNotMatch(text, /\d+ seconds|\d+ ?s after/);
  assert.match(text, /part of a possible split purchase with FIN-6/);
  assert.ok(jira.issues[9].fields.labels.includes('lens-escalate'));
  assert.ok(store.records['FIN-10']);
});

test('Autopilot links a resubmitted request as a duplicate of the original', async () => {
  const { jira, ap } = setup();
  const out = await ap.run('FIN-8', 'FIN');
  assert.equal(out.record.verdict, 'blocked');
  assert.equal(out.record.duplicateOf, 'FIN-6');
  assert.deepEqual(jira.links[0], ['Duplicate', 'FIN-8', 'FIN-6']);
});

test('Autopilot runs once per issue and only in switched-on projects', async () => {
  const { jira, ap } = setup();
  await ap.run('FIN-1', 'FIN');
  const again = await ap.run('FIN-1', 'FIN');
  assert.equal(again.skipped, 'Already reviewed');
  assert.equal(jira.comments.length, 1);
  const off = setup({ projects: ['OPS'] });
  assert.match((await off.ap.run('FIN-2', 'FIN')).skipped, /off/);
  assert.deepEqual(autopilotProjects(null, 'ops, fin'), ['OPS', 'FIN']);
  assert.deepEqual(autopilotProjects(null, ''), []); // off until a project admin turns it on
});

test('a failed issue link does not stop the review', async () => {
  const { jira, ap } = setup();
  jira.linkIssues = async () => { throw new Error('no such link type'); };
  const out = await ap.run('FIN-8', 'FIN');
  assert.equal(out.reviewed, true);
  assert.deepEqual(out.record.links, []);
  assert.equal(jira.comments.length, 1);
});

test('Spend Control numbers add up on the demo data', async () => {
  const { service, ap } = setup();
  await ap.run('FIN-10', 'FIN');
  const audit = await service.audit('FIN');
  const s = buildStats(audit.results, [{ issueKey: 'FIN-10', seconds: 6 }]);
  assert.equal(s.tiles.checked, 10);
  assert.equal(s.tiles.duplicates.count, 1);
  assert.equal(s.tiles.duplicates.usd, 420);
  assert.equal(s.tiles.overCap.count, 1); // the $2,899 conference ticket
  assert.equal(s.tiles.heldUsd, 3319);
  assert.equal(s.tiles.splits.count, 1);
  assert.equal(s.tiles.splits.usd, 1140);
  assert.deepEqual(s.splitGroups[0].issues, ['FIN-10', 'FIN-6', 'FIN-7']);
  assert.equal(s.tiles.autopilot.medianSeconds, 6);
  assert.equal(s.attention[0].verdict, 'blocked');
  assert.ok(s.byVerdict.reduce((n, v) => n + v.count, 0) === 10);
  assert.ok(s.byCategory.some((r) => r.category === 'Hardware'));
});

test('Autopilot assigns the request to the approver an admin mapped, and keeps policy evidence', async () => {
  const { jira, store, ap } = setup({ projects: ['FIN'], approvers: { 'IT Director': 'acc-it-director' } });
  jira.assigned = [];
  jira.assignIssue = async (k, id) => { jira.assigned.push([k, id]); };
  const out = await ap.run('FIN-10', 'FIN');
  assert.deepEqual(jira.assigned, [['FIN-10', 'acc-it-director']]);
  assert.equal(out.record.assignedTo, 'acc-it-director');
  assert.match(JSON.stringify(jira.comments[0].body), /"type":"mention","attrs":\{"id":"acc-it-director"\}/);
  assert.ok(out.record.evidence.some((e) => e.check === 'split' && e.page));
  assert.equal(store.records['FIN-10'].reviewedBy, 'autopilot');
});

test('free-text requests are read without a template', async () => {
  const { extractRequest } = await import('../src/core/extract.js');
  const r = extractRequest({ key: 'X-1', fields: { summary: 'Need a new Dell webcam, $340, for customer calls' } }, index.matrix);
  assert.equal(r.kind, 'purchase');
  assert.equal(r.category.label, 'Hardware');
  assert.equal(r.justification, 'customer calls');
  assert.equal(r.amount, 340);
});

test('A catch-up review says so, and claims no speed', async () => {
  const { jira, store, ap } = setup();
  const out = await ap.run('FIN-1', 'FIN', { catchUp: true });
  assert.equal(out.reviewed, true);
  assert.equal(out.record.seconds, null);
  assert.equal(out.record.catchUp, true);
  const text = JSON.stringify(jira.comments[0].body);
  assert.match(text, /reviewed this open request when it was switched on/);
  assert.doesNotMatch(text, /seconds after it was raised/);
  const stats = buildStats([], Object.values(store.records));
  assert.equal(stats.tiles.autopilot.medianSeconds, null);
});

test('Claims are keyed by issue id, so a re-made project gets reviewed again', async () => {
  const { store, ap } = setup();
  const first = await ap.run('FIN-6', 'FIN', { issueId: '10001' });
  assert.equal(first.reviewed, true);
  assert.equal(first.record.issueId, '10001');
  const again = await ap.run('FIN-6', 'FIN', { issueId: '10001' });
  assert.equal(again.skipped, 'Already reviewed');
  const remade = await ap.run('FIN-6', 'FIN', { issueId: '20001' });
  assert.equal(remade.reviewed, true);
  assert.equal(store.records['FIN-6'].issueId, '20001');
});
