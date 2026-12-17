// Turns checked requests into the Spend Control page: headline tiles, chart data and the
// list of requests that need a person. Amounts are in the policy currency (USD in the sample).

// Industry benchmark for the "hours saved" tile: GBTA, "How much do expense reports really
// cost a company?" (survey data from 2015): about 20 minutes to process one report by hand.
export const MINUTES_PER_MANUAL_CHECK = 20;

const VERDICT_ORDER = ['blocked', 'needs_info', 'escalate', 'ready'];
const VERDICT_NAME = { blocked: 'Outside policy', needs_info: 'Missing information', escalate: 'Needs senior approval', ready: 'Ready for approval' };

function median(nums) {
  const a = nums.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
}

const sum = (rows) => Math.round(rows.reduce((s, r) => s + (r.usdAmount || 0), 0) * 100) / 100;

/**
 * @param {object[]} results rows from service.audit()
 * @param {object[]} records Autopilot records from the store
 */
export function buildStats(results, records = []) {
  const dupes = results.filter((r) => r.duplicateOf?.length);
  const overCap = results.filter((r) => r.overCap && !r.duplicateOf?.length);
  const splitRows = results.filter((r) => r.split);
  // Count each split group once, keeping only the largest group a request belongs to
  // ({6,7,10} replaces {6,7}). A duplicate never starts a group.
  const groupList = [];
  for (const r of splitRows.filter((x) => !x.duplicateOf?.length)) {
    const set = new Set([r.issueKey, ...r.split.issues]);
    if (groupList.some((g) => [...set].every((k) => g.set.has(k)))) continue;
    for (let i = groupList.length - 1; i >= 0; i--) if ([...groupList[i].set].every((k) => set.has(k))) groupList.splice(i, 1);
    groupList.push({ set, issues: [...set].sort(), total: r.split.total, limit: r.split.limit });
  }
  const groups = groupList.map(({ set, ...g }) => g);
  const senior = results.filter((r) => r.verdict === 'escalate');
  const autoRecords = records.filter((r) => Number.isFinite(r.seconds));

  const tiles = {
    checked: results.length,
    heldUsd: sum([...dupes, ...overCap]),
    duplicates: { count: dupes.length, usd: sum(dupes) },
    overCap: { count: overCap.length, usd: sum(overCap) },
    splits: { count: groups.length, usd: Math.round(groups.reduce((s, g) => s + g.total, 0) * 100) / 100 },
    senior: { count: senior.length, usd: sum(senior) },
    autopilot: { count: records.length, medianSeconds: median(autoRecords.map((r) => r.seconds)) },
    hoursSaved: Math.round((results.length * MINUTES_PER_MANUAL_CHECK) / 6) / 10,
    unconverted: results.filter((r) => r.amount != null && r.usdAmount == null).length,
  };

  const byVerdict = VERDICT_ORDER.map((v) => {
    const rows = results.filter((r) => r.verdict === v);
    const usd = Math.round(rows.reduce((sum, r) => sum + (r.usdAmount || 0), 0));
    return { verdict: VERDICT_NAME[v], label: `${VERDICT_NAME[v]} (${rows.length})`, count: rows.length, usd };
  }).filter((x) => x.count);

  const cat = new Map();
  for (const r of results) {
    if (r.usdAmount == null) continue;
    const c = r.category || 'Uncategorised';
    const row = cat.get(c) || { category: c, held: 0, senior: 0, ready: 0 };
    if (r.verdict === 'blocked' || r.verdict === 'needs_info') row.held += r.usdAmount;
    else if (r.verdict === 'escalate') row.senior += r.usdAmount;
    else row.ready += r.usdAmount;
    cat.set(c, row);
  }
  const byCategory = [];
  for (const row of [...cat.values()].sort((a, b) => b.held + b.senior + b.ready - (a.held + a.senior + a.ready))) {
    if (row.held) byCategory.push({ category: row.category, type: 'Held', usd: Math.round(row.held) });
    if (row.senior) byCategory.push({ category: row.category, type: 'Senior approval', usd: Math.round(row.senior) });
    if (row.ready) byCategory.push({ category: row.category, type: 'Ready', usd: Math.round(row.ready) });
  }

  const recordFor = new Map(records.map((r) => [r.issueKey, r]));
  const attention = results
    .filter((r) => r.open !== false && r.verdict !== 'ready')
    .sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || (b.usdAmount || 0) - (a.usdAmount || 0))
    .map((r) => ({
      issueKey: r.issueKey,
      summary: r.summary,
      verdict: r.verdict,
      verdictLabel: r.verdictLabel,
      amount: r.amount,
      currency: r.currency,
      approver: r.verdict === 'escalate' ? r.approver : null,
      // An escalation tier names the final approver, so show it beside the first finding.
      why: [r.problems[0], r.escalation].filter((x, i, a) => x && a.indexOf(x) === i).join(' '),
      autopilotSeconds: recordFor.get(r.issueKey)?.seconds ?? null,
    }));

  return { tiles, byVerdict, byCategory, splitGroups: groups, attention };
}
