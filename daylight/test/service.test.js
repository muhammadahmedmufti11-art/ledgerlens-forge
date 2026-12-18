// The whole path with fakes for Jira, the NPI registry, Confluence and storage: request text in,
// verdict, ledger, desk and Open Payments export out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/core/service.js';
import { parseNppes } from '../src/core/npi.js';
import { demoLookup, DEMO_NPIS } from '../src/data/demo-registry.js';
import { demoRequests, demoHistoryRecords } from '../src/data/demo-requests.js';
import { parseHcpPolicy } from '../src/core/policy.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { commentAdf } from '../src/core/report.js';
import { summarize } from '../src/core/review.js';
import { csvToRoster } from '../src/core/roster.js';

const NOW = new Date('2026-12-17T10:00:00Z');
const WHEN = 'Dec 24 2026';

function fakeStore() {
  const pay = new Map();
  const req = new Map();
  return {
    pay,
    req,
    listPayments: async () => [...pay.values()],
    paymentsFor: async (npi) => [...pay.values()].filter((p) => p.npi === npi),
    listRequests: async () => [...req.values()],
    getRequest: async (k) => req.get(k) || null,
    async recordRequest(issueKey, result, status) {
      const prev = req.get(issueKey);
      for (const k of prev?.paymentKeys || []) pay.delete(k);
      const keep = ['planned', 'paid'].includes(status) ? (result.payments || []).filter((p) => p.npi && p.hcp) : [];
      const keys = keep.map((p) => {
        const k = `${p.npi}:${p.id}`;
        pay.set(k, { ...p, issueKey, status });
        return k;
      });
      const rec = { issueKey, status, verdictKey: result.verdictKey, verdict: result.verdict, total: result.total, counts: result.counts, paymentKeys: keys, at: NOW.toISOString() };
      req.set(issueKey, rec);
      return rec;
    },
  };
}

function fakeJira(issues) {
  const reader = {
    getIssue: async (k) => {
      if (!issues[k]) throw Object.assign(new Error('nope'), { status: 404 });
      return { key: k, fields: { summary: issues[k].summary, labels: [] } };
    },
    requestText: async (issue) => ({ text: `${issues[issue.key].summary}\n${issues[issue.key].text}`, rosterFile: null }),
  };
  return { asUser: reader, asApp: reader };
}

const nppes = {
  lookupMany: async (npis) => Object.fromEntries(npis.map((n) => [n, demoLookup(n) ? { ...parseNppes(demoLookup(n), n), demo: true } : { npi: n, found: false }])),
  lookupNpi: async (n) => (demoLookup(n) ? { ...parseNppes(demoLookup(n), n), demo: true } : null),
  demoClinicians: () => Object.keys(DEMO_NPIS).map((n) => ({ ...parseNppes(demoLookup(n), n), demo: true })),
};
const loadPolicy = async () => ({ policy: parseHcpPolicy(DEFAULT_POLICY_PAGES[0]), source: 'sample' });

function setup({ withHistory = true } = {}) {
  const reqs = demoRequests(WHEN);
  const issues = Object.fromEntries(reqs.map((r, i) => [`HCP-${i + 1}`, r]));
  const store = fakeStore();
  if (withHistory) for (const p of demoHistoryRecords(NOW)) store.pay.set(`${p.npi}:${p.id}`, p);
  const svc = createService({ jira: fakeJira(issues), nppes, loadPolicy, store, now: () => NOW });
  return { svc, store };
}

test('every demo request gets the verdict the video promises', async () => {
  const { svc } = setup();
  const got = {};
  for (let i = 1; i <= 5; i++) got[`HCP-${i}`] = (await svc.checkIssue(`HCP-${i}`)).verdictKey;
  assert.deepEqual(got, { 'HCP-1': 'block', 'HCP-2': 'block', 'HCP-3': 'clear', 'HCP-4': 'review', 'HCP-5': 'block' });
});

test('recording a request feeds the ledger, desk and export; re-checking does not double count', async () => {
  const { svc, store } = setup();
  const r = await svc.checkIssue('HCP-3');
  await store.recordRequest('HCP-3', r, 'planned');
  const again = await svc.checkIssue('HCP-3');
  assert.equal(again.verdictKey, 'clear');
  await store.recordRequest('HCP-3', again, 'paid');
  const led = await svc.hcpLedger('1900000054', 2026);
  assert.equal(led.total, 1045);
  assert.ok(led.aggregateReached);
  const d = await svc.desk(2026);
  assert.equal(d.totals.hcps, 3); // Whitfield, plus Ellis and Okafor from earlier this year
  assert.equal(d.totals.clear, 1);
  const x = await svc.exportYear(2026);
  assert.ok(x.rows >= 3, x.csv);
  // A planned request counts in the ledger but stays out of the CMS file until it is paid.
  const r4 = await svc.checkIssue('HCP-4');
  await store.recordRequest('HCP-4', r4, 'planned');
  const okafor = await svc.hcpLedger('1900000021', 2026);
  assert.ok(okafor.total > 7000, 'planned consulting fee counts toward the year');
  const x2 = await svc.exportYear(2026);
  assert.equal(x2.rows, x.rows);
  assert.ok(x2.plannedLeftOut >= 1);
  assert.match(x.csv, /Covered_Recipient_NPI/);
  assert.match(x.csv, /1900000054/);
});

test('a blocked request keeps nothing in the ledger', async () => {
  const { svc, store } = setup();
  const r = await svc.checkIssue('HCP-5');
  await store.recordRequest('HCP-5', r, 'blocked');
  assert.equal([...store.pay.values()].filter((p) => p.issueKey === 'HCP-5').length, 0);
});

test('free text works without an issue, and the comment and summary render', async () => {
  const { svc } = setup();
  const r = await svc.checkText('Can I take Dr. Daniel Okafor (NPI 1900000021) to dinner in Newark on Dec 28 2026? About $60 a head, no presentation.');
  assert.ok(['block', 'review'].includes(r.verdictKey));
  const adf = commentAdf(r);
  assert.equal(adf.type, 'doc');
  assert.ok(JSON.stringify(adf).includes('not legal advice'));
  assert.ok(summarize(r).length > 20);
});

test('the sign-in sheet CSV becomes an attendee list', () => {
  const lines = csvToRoster('Name,NPI,Role\n"Dr. Grace Chen",1900000062,MD\nLisa Park,,PharmD\n');
  assert.equal(lines, 'Dr. Grace Chen, MD, NPI 1900000062\nLisa Park, PharmD');
});

test('judge round 3 probes: caps add up across lines, meals read right, Minnesota services, example is clean', async () => {
  const { svc } = setup();
  const v = async (t) => svc.checkText(t);
  const nonPass = (r) => (r.checks || []).filter((c) => c.status !== 'pass');

  const a = await v('Lunch and learn for Dr. Samuel Whitfield (NPI 1900000054) on Jan 8 2027 at the clinic in Austin, TX.\nLunch $180 for 6 attendees, no alcohol.\nSigned agreement attached.');
  assert.equal(a.verdictKey, 'clear');

  const b = await v('Speaker program for Dr. Daniel Okafor (NPI 1900000021) on Dec 24 2026. Speaker fee $2,000 for 2 hours. Consulting fee $1,400 for 2 hours. Signed agreement attached. Needs assessment attached.');
  const nj = nonPass(b).filter((c) => c.area === 'State law: New Jersey');
  assert.equal(nj.length, 1);
  assert.equal(nj[0].status, 'block');
  assert.match(nj[0].text, /\$10,400/);

  const c = await v('Dr. Jordan Ellis (NPI 1900000047) on Dec 24 2026. Coffee $10 for 1 person. Lunch $20 for 1 person in office.');
  assert.ok(nonPass(c).some((x) => x.area === 'State law: Minnesota' && x.status === 'block' && /\$55\.50/.test(x.text)));

  const d = await v('Speaker program dinner for Dr. Daniel Okafor (NPI 1900000021) at a restaurant in Newark on Dec 24 2026, $60 a head for 5 people. Presentation on Cardivex.');
  assert.ok(nonPass(d).some((x) => /modest dinner to \$40/.test(x.text)));

  const f = await v('Consulting fee $600 for 2 hours for Jordan Ellis (NPI 1900000047) on Dec 24 2026, advisory input on dosing. Signed agreement attached. Needs assessment attached.');
  assert.ok(nonPass(f).some((x) => x.area === 'State law: Minnesota' && x.status === 'block' && /genuine research/.test(x.text)));
});

test('a what-if by name finds the clinician the company already pays, with no NPI given', async () => {
  const { svc } = setup();
  const r = await svc.checkText('If I add a $40 lunch for Jordan Ellis in Minnesota on Dec 24 2026, what becomes reportable?', { lines: [{ amount: 40, nature: 'Food and beverage' }] });
  assert.equal(r.npiFrom, 'name');
  assert.equal(r.npi, '1900000047');
  const text = JSON.stringify(summarize(r));
  assert.match(text, /Minn/);
  const found = await svc.findKnown({ firstName: 'Jordan', lastName: 'Ellis', state: 'MN' });
  assert.equal(found.length, 1);
  assert.equal(found[0].npi, '1900000047');
  assert.equal((await svc.findKnown({ lastName: 'Nobody' })).length, 0);
});
