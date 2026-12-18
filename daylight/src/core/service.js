// Puts the pieces together: request text in, verdict out, ledger kept. No Forge imports here,
// so it runs in tests with fakes for Jira, the NPI registry, Confluence and storage.
import { extractEngagement, matchKnownName, searchKnown } from './extract.js';
import { evaluateEngagement } from './review.js';
import { ledgerFor } from './ledger.js';
import { thresholdsFor, cycleFor, phaseOn, programYearOf } from './thresholds.js';
import { toOpenPaymentsRows, toCsv } from './export.js';
import { STATE_RULES } from './statelaw.js';

export function createService({ jira, nppes, loadPolicy, store, now = () => new Date() }) {
  async function checkText(text, { key = null, lines = null } = {}) {
    const today = now();
    const engagement = extractEngagement(text, { today, lines });
    const ledger = await store.listPayments();
    if (!engagement.npi) {
      // "A $40 lunch for Jordan Ellis": a clinician the company already pays is found by name.
      const hit = matchKnownName(text.split(/\b(?:attendees|attendee list|sign[- ]in sheet|roster|who attended)\s*[:\-]/i)[0], knownClinicians(ledger));
      if (hit) {
        engagement.npi = String(hit.npi);
        engagement.npiFrom = 'name';
      }
    }
    const npis = [engagement.npi, ...(engagement.roster || []).map((r) => r.npi)].filter(Boolean);
    const [registry, policyInfo] = await Promise.all([nppes.lookupMany(npis), loadPolicy()]);
    // A request's own earlier payments are replaced, not added to, when it is checked again.
    const records = ledger.filter((p) => !key || p.issueKey !== key);
    const result = evaluateEngagement({
      engagement,
      hcp: engagement.npi ? registry[engagement.npi] ?? null : undefined,
      registry,
      records,
      policy: policyInfo.policy,
      today,
      requestKey: key,
    });
    return { ...result, npiFrom: engagement.npiFrom || null, linesFrom: engagement.linesFrom, policySource: policyInfo.source, policyNote: policyInfo.note || null, policyUrl: policyInfo.policy?.url || '', demoRegistry: Object.values(registry).some((h) => h?.demo) };
  }

  async function checkIssue(issueKey, { asApp = false } = {}) {
    const j = asApp ? jira.asApp : jira.asUser;
    const issue = await j.getIssue(issueKey);
    const { text, rosterFile } = await j.requestText(issue);
    const result = await checkText(text, { key: issueKey });
    return { ...result, issueKey, summary: issue.fields?.summary || '', labels: issue.fields?.labels || [], reporterId: issue.fields?.reporter?.accountId || null, creatorId: issue.fields?.creator?.accountId || null, rosterFile, recorded: (await store.getRequest(issueKey)) || null };
  }

  /** Clinicians already in the spend ledger, plus the demo records. */
  function knownClinicians(ledger) {
    const out = [];
    for (const p of ledger || []) if (p?.hcp?.lastName) out.push({ ...p.hcp, npi: String(p.npi), inLedger: true });
    for (const h of nppes.demoClinicians?.() || []) out.push(h);
    return out;
  }

  /** Name search that looks at clinicians the company already knows before the national registry. */
  async function findKnown(query) {
    const ledger = await store.listPayments();
    return searchKnown(knownClinicians(ledger), query).map((h) => ({
      npi: h.npi,
      name: h.name,
      credential: h.credential,
      specialty: h.specialty,
      practiceState: h.practiceState,
      licenseStates: h.licenseStates,
      coveredLabel: h.coveredLabel,
      inYourLedger: !!h.inLedger,
      demo: !!h.demo,
    }));
  }

  async function hcpLedger(npi, year = programYearOf(now())) {
    const rows = await store.paymentsFor(String(npi));
    const l = ledgerFor(rows, npi, year);
    const hcp = await nppes.lookupNpi(npi);
    const states = [...new Set([...(hcp?.licenseStates || []), hcp?.practiceState].filter(Boolean))];
    return {
      npi: String(npi),
      hcp,
      programYear: year,
      thresholds: l.thresholds,
      total: l.total,
      reportableTotal: l.reportableTotal,
      aggregateReached: l.aggregateReached,
      toAggregate: Math.max(0, Math.round((l.thresholds.aggregate - l.total) * 100) / 100),
      gifts: l.gifts,
      services: l.services,
      payments: l.rows.map((r) => ({ id: r.id, issueKey: r.issueKey, date: r.date, amount: r.amount, nature: r.nature, reportable: r.reportable, small: r.small, status: r.status })),
      stateRules: states.filter((s) => STATE_RULES[s]).map((s) => ({ state: s, name: STATE_RULES[s].name, summary: STATE_RULES[s].summary, citation: STATE_RULES[s].citation })),
    };
  }

  /** Everything the Sunshine Desk shows, for one program year. */
  async function desk(year = programYearOf(now())) {
    const [payments, requests] = await Promise.all([store.listPayments(), store.listRequests()]);
    const inYear = payments.filter((p) => programYearOf(p.date) === year);
    const th = thresholdsFor(year);
    const byNpi = new Map();
    for (const p of inYear) {
      if (!byNpi.has(p.npi)) byNpi.set(p.npi, []);
      byNpi.get(p.npi).push(p);
    }
    const hcps = [...byNpi.entries()].map(([npi, rows]) => {
      const l = ledgerFor(rows, npi, year);
      const h = rows.find((r) => r.hcp)?.hcp || {};
      return {
        npi,
        name: h.name || rows[0].name || npi,
        type: h.coveredLabel || h.specialty || '',
        states: [...new Set([...(h.licenseStates || []), h.practiceState].filter(Boolean))],
        total: l.total,
        reportable: l.reportableTotal,
        aggregateReached: l.aggregateReached,
        pctOfAggregate: Math.min(100, Math.round((l.total / th.aggregate) * 100)),
        unreported: l.rows.filter((r) => !r.reportable).length,
        count: l.count,
        gifts: l.gifts,
        servicesPromo: l.servicesPromo,
      };
    }).sort((a, b) => b.total - a.total);
    const reportableRows = hcps.reduce((a, h) => a + h.reportable, 0);
    const stateCounts = {};
    for (const h of hcps) for (const s of h.states) if (STATE_RULES[s]) stateCounts[s] = (stateCounts[s] || 0) + 1;
    const reqs = requests.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const cyc = cycleFor(year);
    return {
      programYear: year,
      thresholds: th,
      cycle: cyc,
      phase: phaseOn(year, now()),
      submissionDaysLeft: Math.max(0, Math.round((Date.parse(cyc.submission.end) - now().getTime()) / 86400000)),
      totals: {
        paid: Math.round(inYear.reduce((a, p) => a + Number(p.amount), 0) * 100) / 100,
        reportable: Math.round(reportableRows * 100) / 100,
        hcps: hcps.length,
        nearAggregate: hcps.filter((h) => !h.aggregateReached && h.pctOfAggregate >= 60).length,
        blocked: reqs.filter((r) => r.verdictKey === 'block').length,
        review: reqs.filter((r) => r.verdictKey === 'review').length,
        clear: reqs.filter((r) => r.verdictKey === 'clear').length,
      },
      hcps,
      states: Object.entries(stateCounts).map(([s, n]) => {
        const r = STATE_RULES[s];
        const who = hcps.filter((h) => h.states.includes(s)).map((h) => {
          if (r.servicesAnnualCap) return { name: h.name, used: h.servicesPromo, cap: r.servicesAnnualCap, label: 'speaking, advisory and consulting pay (your company only)' };
          if (r.giftAnnualCap) return { name: h.name, used: h.gifts, cap: r.giftAnnualCap, label: 'gifts and meals' };
          if (r.mealBan) return { name: h.name, used: null, cap: null, label: 'no meals outside accredited education events' };
          return { name: h.name, used: null, cap: null, label: '' };
        });
        return { state: s, name: r.name, hcps: n, summary: r.summary, citation: r.citation, who };
      }).sort((a, b) => b.hcps - a.hcps),
      requests: reqs.slice(0, 50),
    };
  }

  /** CMS Open Payments lines for the year: only payments that are reportable today. */
  async function exportYear(year = programYearOf(now())) {
    // The CMS file holds only money already paid. Research payments go in a separate CMS file.
    const all = (await store.listPayments()).filter((p) => programYearOf(p.date) === year && p.hcp?.coveredType && p.status === 'paid');
    const payments = all;
    const research = all.filter((p) => p.natureKey === 'research');
    const byNpi = new Map();
    for (const p of payments) (byNpi.get(p.npi) || byNpi.set(p.npi, []).get(p.npi)).push(p);
    const rows = [];
    for (const [npi, list] of byNpi) {
      const l = ledgerFor(list, npi, year);
      for (const r of l.rows) if (r.natureKey !== 'research') rows.push({ ...list.find((x) => x.id === r.id), reportable: r.reportable });
    }
    const { policy } = await loadPolicy();
    const out = toOpenPaymentsRows(rows.sort((a, b) => String(a.date).localeCompare(String(b.date))), { products: policy?.products || [], productType: policy?.productType || 'drug' });
    const productMissing = out.filter((r) => !r.Related_Product_Indicator).length;
    return { programYear: year, rows: out.length, recipients: new Set(out.map((r) => r.Covered_Recipient_NPI)).size, total: Math.round(out.reduce((a, r) => a + Number(r.Total_Amount_of_Payment_USDollars), 0) * 100) / 100, csv: toCsv(out), due: cycleFor(year).submission.end, researchLeftOut: research.length, productMissing, plannedLeftOut: (await store.listPayments()).filter((p) => programYearOf(p.date) === year && p.status === 'planned').length };
  }

  return { checkText, checkIssue, hcpLedger, findKnown, desk, exportYear };
}
