// The Daylight check: one engagement request in, one verdict out, with every reason cited.
// It works per person: the speaker's fee, and each diner's share of the meal, are checked
// against the federal Sunshine Act, the law of the state that person is licensed or practises
// in, and the company's Confluence HCP policy. It also keeps each clinician's running total for
// the year, and says when a new payment makes earlier small payments reportable after the fact.
import { isValidNpi, namesMatch } from './npi.js';
import { productFor } from './export.js';
import { tierFor, mealLimitFor } from './policy.js';
import { checkStateRules, formatMoney as $ } from './statelaw.js';
import { reportabilityImpact } from './ledger.js';
import { programYearOf, thresholdsFor } from './thresholds.js';
import { SERVICE_NATURES, NATURE_KEY, FORMS } from './nature.js';

export const VERDICT = { BLOCK: 'Blocked', REVIEW: 'Needs compliance review', CLEAR: 'Clear to proceed' };
const RANK = { block: 3, review: 2, info: 1, pass: 0 };
const OIG = 'OIG Special Fraud Alert on speaker programs (Nov 2020)';

/**
 * @param {object} args
 * @param {object} args.engagement output of extractEngagement
 * @param {object|null} args.hcp parsed NPPES record for the main HCP, or null if the registry could not be reached
 * @param {Object<string,object>} [args.registry] parsed NPPES records for roster NPIs, keyed by NPI
 * @param {Array} args.records ledger records (all clinicians)
 * @param {object} args.policy output of parseHcpPolicy
 */
export function evaluateEngagement({ engagement, hcp, registry = {}, records = [], policy, today = new Date(), requestKey = null }) {
  const checks = [];
  const add = (area, status, text, extra = {}) => checks.push({ area, status, text, ...extra });
  const e = engagement;
  const key = requestKey || 'NEW';
  const date = e.date || (today instanceof Date ? today : new Date(today)).toISOString().slice(0, 10);
  const year = programYearOf(date);
  const th = thresholdsFor(year);
  const lines = (e.lines || []).filter((l) => l.amount > 0);
  const total = round(lines.reduce((a, l) => a + l.amount, 0));
  const productType = e.productType || policy?.productType || 'drug';
  const flags = e.flags || {};
  const allText = lines.map((l) => l.text).join(' ') + ' ' + (e.rawText || '');

  // ---------- People ----------
  const people = [];
  const byNpi = new Map();
  const addPerson = (p) => {
    if (p.npi && byNpi.has(p.npi)) return byNpi.get(p.npi);
    people.push(p);
    if (p.npi) byNpi.set(p.npi, p);
    return p;
  };
  const main = e.npi || e.hcpName ? addPerson({ role: 'main', name: e.hcpName, npi: e.npi, hcp }) : null;
  for (const r of e.roster || []) addPerson({ role: 'diner', name: r.name, npi: r.npi, hcp: r.npi ? registry[r.npi] ?? null : null, note: r.note });
  if (main && e.roster && !e.roster.some((r) => r.npi && r.npi === main.npi)) main.ateMeal = false;
  for (const p of people) p.ateMeal = p.ateMeal ?? true;

  // Identity, for everyone with an NPI.
  for (const p of people) {
    p.identity = identity(p);
    p.covered = p.hcp?.found ? !!p.hcp.coveredType : null;
    p.label = p.hcp?.found ? displayName(p.hcp) : p.name || (p.npi ? `NPI ${p.npi}` : 'Unnamed attendee');
  }
  if (main) {
    const id = main.identity;
    add('Identity', id.status, id.text, { citation: id.citation });
    if (main.hcp?.found) {
      if (main.covered) add('Coverage', 'pass', `${main.hcp.coveredLabel}: a federal covered recipient, so payments go to CMS Open Payments. Residents in training are not covered; the registry can't show residency.`, { citation: '42 CFR 403.902' });
      else add('Coverage', 'info', `${main.hcp.specialty || 'This clinician type'} is not a federal covered recipient, so CMS reporting does not apply. State laws can still apply.`, { citation: '42 CFR 403.902' });
    }
  } else if (!e.roster) add('Identity', 'review', 'The request names no clinician. Add the name and NPI.');
  for (const p of people.filter((x) => x.role === 'diner' && x.npi)) {
    if (p.identity.status === 'block') add(`Attendee: ${p.label}`, 'block', p.identity.text, { citation: p.identity.citation, who: p.npi });
  }

  // ---------- Lines and payments per person ----------
  if (!lines.length) add('Classification', 'review', 'No payment amount was found in the request.');
  for (const l of lines.filter((x) => x.natureKey === 'patientItem'))
    add('Open Payments', 'info', `"${l.text}" is an item for patients, so it is not a payment to the clinician and is left out of the ledger.`, { citation: '42 CFR 403.904(h)(4)' });
  if (flags.educationEvent)
    add('Open Payments', 'info', 'This goes through an education provider. It stays reportable unless the provider picks the faculty and the company does not learn who they are; only then is it an indirect payment the company need not report.', { citation: '42 CFR 403.904(h)(1)' });
  for (const l of lines) if (!l.natureKey) add('Classification', 'review', `Could not tell what "${l.text}" pays for. Pick a CMS nature of payment.`);
  if (lines.length)
    add('Classification', 'pass', `${lines.length} payment${lines.length > 1 ? 's' : ''}, $${$(total)} in total: ${lines.map((l) => `${shortNature(l.nature) || 'unclassified'} $${$(l.amount)}`).join('; ')}.`, { citation: 'CMS Natures of Payment' });

  const payments = []; // one per recipient per line: what would go into the ledger and the CMS file
  lines.forEach((l, i) => {
    const lineId = `${key}-${i + 1}`;
    if (l.natureKey === 'food') {
      const diners = people.filter((p) => p.ateMeal);
      const count = Math.max(l.attendees || 0, diners.length || 0) || 1;
      l.attendees = count;
      l.perPerson = round(l.amount / count);
      for (const p of diners) payments.push(payment(p, l, l.perPerson, `${lineId}${p.npi ? '-' + p.npi.slice(-4) : ''}`));
      if (!diners.length && main) payments.push(payment(main, l, l.perPerson, lineId));
    } else if (main) payments.push(payment(main, l, l.amount, lineId));
  });

  // ---------- Fair market value (main HCP's services) ----------
  const tier = policy && main ? tierFor(policy, main.hcp || {}, e.tierHint) : null;
  for (const l of lines.filter((x) => SERVICE_NATURES.has(x.natureKey))) {
    if (!tier) { add('Fair market value', 'review', `No rate card tier matches ${main?.hcp?.specialty || 'this clinician'}. Set the tier by hand.`); continue; }
    if (!l.hours) { add('Fair market value', 'review', `Add the hours for "${l.text}" so the rate can be checked against ${tier.tier} ($${$(tier.hourly)}/hour).`, cite(tier)); continue; }
    const rate = round(l.amount / l.hours);
    if (rate > tier.hourly) add('Fair market value', 'review', `$${$(l.amount)} for ${l.hours} hours is $${$(rate)}/hour, above ${tier.tier} at $${$(tier.hourly)}/hour. Compliance must approve it with a written justification.`, cite(tier));
    else add('Fair market value', 'pass', `$${$(rate)}/hour is within ${tier.tier} ($${$(tier.hourly)}/hour).`, cite(tier));
    if (tier.maxHours && l.hours > tier.maxHours) add('Fair market value', 'review', `${l.hours} hours is more than the ${tier.maxHours} hours ${tier.tier} allows per engagement.`, cite(tier));
  }

  // ---------- Meals and company rules ----------
  let signInAsked = false;
  for (const l of lines.filter((x) => x.natureKey === 'food')) {
    const lim = policy ? mealLimitFor(policy, allText) : null;
    if (lim && !lim.assumed && l.perPerson > lim.perPerson) add('Meals', 'block', `The meal is $${$(l.perPerson)} a person ($${$(l.amount)} for ${l.attendees}), over the $${$(lim.perPerson)} limit for ${lim.setting.toLowerCase()}. Bring it under the limit before booking.`, { ...cite(lim), citation: `${cite(lim).citation}; ${OIG}` });
    else if (lim?.assumed && l.perPerson > lim.perPerson) add('Meals', 'review', `The meal is $${$(l.perPerson)} a person, over the strictest meal limit ($${$(lim.perPerson)}, ${lim.setting.toLowerCase()}). The request doesn't say where it is, so name the setting (office, restaurant, advisory meeting) to check it.`, cite(lim));
    else if (lim?.assumed) add('Meals', 'pass', `$${$(l.perPerson)} a person is within every meal limit in your policy.`, cite(lim));
    else if (lim) add('Meals', 'pass', `$${$(l.perPerson)} a person ($${$(l.amount)} for ${l.attendees}) is within the $${$(lim.perPerson)} limit for ${lim.setting.toLowerCase()}.`, cite(lim));
    if (!l.attendees && !e.roster && !signInAsked && (signInAsked = true)) add('Meals', 'review', 'Add the sign-in sheet. CMS divides the cost by everyone who ate and reports a share for each covered clinician among them.', { citation: '42 CFR 403.904(g)(1)' });
  }
  if (flags.spouse) add('Meals', 'block', 'Spouses and guests may not be paid for.', { citation: 'PhRMA Code (2022); 105 CMR 970.006' });
  if (flags.alcohol && policy?.alcoholBanned && lines.some((l) => ['food', 'speakerPromo'].includes(l.natureKey)))
    add('Company policy', 'block', 'No alcohol at speaker programs or in-office presentations. The PhRMA Code bars paying for it too.', { ...cite(policy.alcoholBanned), citation: `Policy: ${policy.alcoholBanned.heading}; PhRMA Code (2022); ${OIG}` });
  if (lines.some((l) => l.natureKey === 'entertainment') && policy?.entertainmentBanned) add('Company policy', 'block', 'Entertainment and recreation are never allowed.', cite(policy.entertainmentBanned));
  if (lines.some((l) => l.natureKey === 'gift') && policy && !policy.giftsAllowed && !/patient/i.test(allText))
    add('Company policy', 'block', 'Gifts are not allowed. Educational items for patients are the only exception.', cite(policy.giftAnnualLimit || {}));
  if (lines.some((l) => SERVICE_NATURES.has(l.natureKey)) && policy?.needsAgreement) {
    if (!flags.writtenAgreement) add('Documentation', 'review', 'Attach the signed written agreement before the engagement.', cite(policy.needsAgreement));
    if (!flags.needsAssessment) add('Documentation', 'review', 'Attach the needs assessment that shows why this HCP and this engagement are needed.', cite(policy.needsAgreement));
  }
  if (policy?.approvalOver && lines.some((l) => l.amount > policy.approvalOver.amount))
    add('Company policy', 'review', `A single payment over $${$(policy.approvalOver.amount)} needs Compliance approval.`, cite(policy.approvalOver));

  // ---------- Per person: annual limits, state law, Open Payments ----------
  const roster = [];
  let anyLaw = false;
  for (const p of people) {
    const mine = payments.filter((x) => x.npi === p.npi && (p.npi || x.person === p));
    const share = round(mine.reduce((a, x) => a + x.amount, 0));
    const row = { name: p.label, npi: p.npi, role: p.role, type: p.hcp?.found ? p.hcp.coveredLabel || p.hcp.specialty : (p.note && p.note !== 'no NPI' ? p.note : ''), covered: p.covered, states: statesOf(p), share, federal: '', worst: 'pass', notes: [] };
    const area = p.role === 'main' ? null : `Attendee: ${p.label}`;
    const push = (areaName, status, text, extra = {}) => {
      if (area) {
        row.notes.push({ status, text, citation: extra.citation || '' });
        if (RANK[status] >= 2) add(area, status, text, { ...extra, who: p.npi });
      } else add(areaName, status, text, extra);
      if (RANK[status] > RANK[row.worst]) row.worst = status;
    };
    if (p.identity?.status === 'block') row.worst = 'block';

    const validNpi = p.npi && isValidNpi(p.npi) ? p.npi : null;
    let impact = null;
    if (validNpi && mine.length) {
      impact = reportabilityImpact(records, validNpi, mine.map((x) => ({ id: x.id, date, amount: x.amount, natureKey: x.natureKey })), year);
      mine.forEach((x) => (x.reportable = p.covered === false ? false : !!impact.newLines.find((r) => r.id === x.id)?.reportable));
      if (policy?.annualCap && p.role === 'main') {
        const cap = policy.annualCap.amount;
        const newCounted = mine.filter((x) => !(policy.annualCapExcludesResearch && x.natureKey === 'research')).reduce((a, x) => a + x.amount, 0);
        const after = round((policy.annualCapExcludesResearch ? impact.before.nonResearch : impact.before.total) + newCounted);
        if (after > cap) push('Annual limits', 'block', `This takes ${p.label} to $${$(after)} this year, over the $${$(cap)} annual limit per HCP.`, cite(policy.annualCap));
        else push('Annual limits', after > cap * 0.8 ? 'review' : 'pass', `${p.label} would be at $${$(after)} of the $${$(cap)} annual limit for ${year}.`, cite(policy.annualCap));
      }
      if (policy?.giftAnnualLimit) {
        const giftsNew = mine.filter((x) => x.natureKey === 'gift').reduce((a, x) => a + x.amount, 0);
        if (giftsNew && impact.before.gifts + giftsNew > policy.giftAnnualLimit.amount)
          push('Annual limits', 'block', `Patient education items would reach $${$(impact.before.gifts + giftsNew)} this year, over the $${$(policy.giftAnnualLimit.amount)} declared limit.`, cite(policy.giftAnnualLimit));
      }
    }

    // State law, payment by payment, for this person's states.
    // Lines in this request add up: each line is checked on top of the ones before it, and a
    // running cap keeps only its latest (highest) finding.
    const seen = new Set();
    const capFinding = new Map();
    const run = { gifts: impact ? impact.before.gifts : 0, services: impact ? impact.before.servicesPromo : 0 };
    const stateFindings = [];
    for (const x of mine) {
      const findings = checkStateRules(
        {
          licenseStates: p.hcp?.licenseStates || [],
          practiceState: p.hcp?.practiceState || '',
          natureKey: x.natureKey,
          amount: x.amount,
          perPersonMeal: x.amount,
          text: x.text || allText,
          covered: p.covered === true,
          productType,
          educationEvent: flags.educationEvent,
          presentation: flags.presentation,
          alcohol: flags.alcohol,
          policyBansAlcohol: !!policy?.alcoholBanned,
          offsite: flags.offsite,
          writtenAgreement: flags.writtenAgreement,
          ytd: { gifts: run.gifts, services: run.services },
        },
        policy?.stateOverrides || {}
      );
      if (['gift', 'entertainment', 'food'].includes(x.natureKey)) run.gifts = round(run.gifts + x.amount);
      if (['consulting', 'speakerPromo', 'honoraria'].includes(x.natureKey)) {
        run.services = round(run.services + x.amount);
        run.gifts = round(run.gifts + x.amount); // only Minnesota reads services as gifts
      }
      for (const f of findings) {
        if (f.rule) capFinding.set(`${f.state}|${f.rule}`, f);
        else stateFindings.push(f);
      }
    }
    for (const f of [...stateFindings, ...capFinding.values()]) {
      {
        if (seen.has(f.text) || (f.state === 'ALL' && p.role !== 'main')) continue;
        seen.add(f.text);
        anyLaw = anyLaw || f.state !== 'ALL';
        push(f.state === 'ALL' ? 'Industry code' : `State law: ${f.stateName}`, f.severity, f.text, { citation: f.citation });
      }
    }

    // Federal reporting for this person.
    if (p.covered === false) row.federal = 'Not a covered recipient';
    else if (!validNpi) row.federal = p.npi ? 'Fix the NPI' : 'No NPI: counted in the split only';
    else if (impact) {
      const rep = mine.filter((x) => x.reportable);
      row.federal = rep.length ? `Reportable: $${$(rep.reduce((a, x) => a + x.amount, 0))}` : `Under $${$(th.small)}: not reportable yet`;
      if (impact.crossesAggregate && impact.flips.length) {
        const sum = impact.flips.reduce((a, r) => a + Number(r.amount), 0);
        const text = `This takes ${p.label}'s ${year} total to $${$(impact.after.total)}, past the $${$(th.aggregate)} aggregate threshold. ${impact.flips.length} earlier small payment${impact.flips.length === 1 ? '' : 's'} ($${$(sum)}) ${impact.flips.length === 1 ? 'is' : 'are'} now reportable too: ${impact.flips.map((r) => r.id).join(', ')}.`;
        add('Open Payments', 'review', text, { citation: '42 CFR 403.904(h)(2)', flips: impact.flips.map((r) => r.id), who: validNpi });
        row.notes.push({ status: 'review', text, citation: '42 CFR 403.904(h)(2)' });
        row.federal += ` (+$${$(sum)} earlier)`;
        if (RANK.review > RANK[row.worst]) row.worst = 'review';
      }
    }
    if (p.role !== 'main' || e.roster) roster.push(row);
  }

  if (main?.hcp?.found && !anyLaw) add('State law', 'pass', `No extra state gift or disclosure law applies in ${statesOf(main).join(', ') || 'the listed states'}.`);
  const rep = payments.filter((x) => x.reportable);
  if (rep.length) add('Open Payments', 'info', `${rep.length} line${rep.length > 1 ? 's' : ''}, $${$(rep.reduce((a, x) => a + x.amount, 0))}, will be reportable to CMS for program year ${year}, due by March 31, ${year + 1}.`, { citation: `42 CFR 403.904; PY${year} thresholds $${$(th.small)} / $${$(th.aggregate)}` });
  if (!th.published) add('Open Payments', 'review', `CMS has not published thresholds for ${year} yet; these use ${th.basedOn}'s.`);

  checks.sort((a, b) => RANK[b.status] - RANK[a.status]);
  const worst = checks.reduce((m, c) => Math.max(m, RANK[c.status]), 0);
  return {
    verdict: worst === 3 ? VERDICT.BLOCK : worst === 2 ? VERDICT.REVIEW : VERDICT.CLEAR,
    verdictKey: worst === 3 ? 'block' : worst === 2 ? 'review' : 'clear',
    programYear: year,
    date,
    total,
    npi: main?.npi || null,
    hcp: main?.hcp || null,
    hcpName: main ? main.label : null,
    tier: tier ? tier.tier : null,
    lines: lines.map((l, i) => ({ ...l, id: `${key}-${i + 1}` })),
    payments: payments.map(({ person, ...x }) => x),
    roster: roster.length ? roster : null,
    checks,
    counts: { block: checks.filter((c) => c.status === 'block').length, review: checks.filter((c) => c.status === 'review').length },
  };

  function payment(p, l, amount, id) {
    return {
      id,
      person: p,
      npi: p.npi,
      name: p.hcp?.found ? p.hcp.name : p.name,
      hcp: p.hcp?.found ? slimHcp(p.hcp) : null,
      date,
      amount: round(amount),
      natureKey: l.natureKey,
      nature: l.nature || NATURE_KEY[l.natureKey] || '',
      form: l.form || FORMS.cash,
      context: l.text,
      travel: l.natureKey === 'travel' ? e.travel : null,
      product: policy ? productFor(allText, policy.products) : null,
      reportable: null,
    };
  }
}

function identity(p) {
  const n = p.npi;
  const h = p.hcp;
  if (!n) return { status: p.role === 'main' ? 'review' : 'info', text: 'No NPI given. Add it so the payment is reported against the right clinician.' };
  if (!isValidNpi(n)) return { status: 'block', text: `NPI ${n} fails the NPI check digit, so it is mistyped.`, citation: 'CMS NPI standard (Luhn check digit with prefix 80840)' };
  if (h === null || h === undefined) return { status: 'review', text: `The NPI registry could not be reached, so NPI ${n} is checked for typos only.` };
  if (!h.found) return { status: 'block', text: `NPI ${n} is not in the national NPI registry.`, citation: 'CMS NPPES registry' };
  if (!h.active) return { status: 'block', text: `NPI ${n} is deactivated in the national registry.`, citation: 'CMS NPPES registry' };
  if (namesMatch(p.name, h) === false) return { status: 'block', text: `The request names ${p.name}, but NPI ${n} belongs to ${h.name}${h.credential ? ', ' + h.credential : ''}.`, citation: 'CMS NPPES registry' };
  return {
    status: 'pass',
    text: `NPI ${n} is ${h.name}${h.credential ? ', ' + h.credential : ''}, ${h.specialty || 'specialty not listed'}, practising in ${h.practiceState || 'an unlisted state'}. License states (${h.licenseStates.join(', ') || 'none'}) are as the clinician reported them to the registry, not a license check.`,
    citation: 'CMS NPPES registry',
  };
}

function statesOf(p) {
  return [...new Set([...(p.hcp?.licenseStates || []), p.hcp?.practiceState].filter(Boolean))];
}
function slimHcp(h) {
  const { npi, name, firstName, lastName, credential, specialty, licenseStates, practiceState, practiceCity, practiceAddress, practiceZip, coveredType, coveredLabel, taxonomyCode } = h;
  return { npi, name, firstName, lastName, credential, specialty, licenseStates, practiceState, practiceCity, practiceAddress, practiceZip, coveredType, coveredLabel, taxonomyCode };
}
export function displayName(h) {
  if (!h?.found) return '';
  return h.coveredType === 'Physician' && h.lastName ? `Dr. ${h.firstName} ${h.lastName}`.trim() : `${h.name}${h.credential ? ', ' + h.credential : ''}`;
}
function cite(x) {
  return x && (x.heading || x.url) ? { citation: x.heading ? `Policy: ${x.heading}` : '', url: x.url || '' } : { citation: '' };
}
export function shortNature(n) {
  return String(n || '')
    .replace(/ \(e\.g\..*\)$/, '')
    .replace(/^Compensation for serving as faculty or as a speaker for a medical education program$/, 'CME faculty/speaker')
    .replace(/^Compensation for non-consulting services$/, 'Speaker fee (non-consulting services)');
}
function round(n) {
  return Math.round(n * 100) / 100;
}

/** Plain-text summary for a Jira comment, a Rovo answer or an MCP tool result. */
export function summarize(result) {
  const head = `${result.verdict}: ${result.hcpName || (result.roster ? `meal for ${result.roster.length} people` : 'unknown HCP')}${result.npi ? ` (NPI ${result.npi})` : ''}, $${$(result.total)} on ${result.date}.`;
  const body = result.checks.filter((c) => c.status !== 'pass').map((c) => `- [${c.status.toUpperCase()}] ${c.area}: ${c.text}${c.citation ? ` (${c.citation})` : ''}`);
  const passes = result.checks.filter((c) => c.status === 'pass').length;
  const roster = result.roster
    ? ['Per person:', ...result.roster.map((r) => `- ${r.name}${r.npi ? ` (NPI ${r.npi})` : ''}: $${$(r.share)}; ${r.states.join('/') || 'no state'}; federal: ${r.federal || 'n/a'}; ${r.worst === 'pass' ? 'OK' : r.worst.toUpperCase()}`)]
    : [];
  return [head, ...body, passes ? `${passes} other check${passes > 1 ? 's' : ''} passed.` : '', ...roster].filter(Boolean).join('\n');
}
