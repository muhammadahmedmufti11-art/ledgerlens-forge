// Runs the full LedgerLens flow on the demo requests against a mock Jira and the sample policy.
// Usage: npm run simulate
import { createService } from '../src/core/service.js';
import { buildPolicyIndex } from '../src/core/policy.js';
import { createRetriever } from '../src/core/retrieve.js';
import { summarize } from '../src/core/rules.js';
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { createMockJira } from '../test/mock-jira.js';

const index = buildPolicyIndex(DEFAULT_POLICY_PAGES);
const loadPolicy = async () => ({ index, retriever: createRetriever(index.chunks), source: 'sample', note: null });
const svc = createService({ jira: createMockJira(), loadPolicy, llmExtract: null });

const t = await svc.triage('FIN', 20);
console.log(`\nTriage of ${t.count} open requests in FIN\n`);
for (const r of t.requests) {
  const amt = r.amount == null ? '?' : `${r.currency} ${r.amount}`;
  console.log(`${r.issueKey.padEnd(6)} ${r.verdict.padEnd(22)} ${amt.padEnd(12)} ${(r.category || '-').padEnd(22)} ${r.summary}`);
}
for (const key of ['FIN-8', 'FIN-2']) {
  console.log('\n' + summarize(await svc.check(key)));
}
const s = await svc.searchPolicy('How much can I spend on a hotel in London?');
console.log('\nPolicy search: hotel in London');
s.passages.slice(0, 2).forEach((p) => console.log(`${p.ref} ${p.page} > ${p.section}: ${p.excerpt.slice(0, 160)}...`));
