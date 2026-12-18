// State laws that go further than the federal Sunshine Act. Each law says whether it follows
// the clinician's license state or the state where they practise (Vermont's gift ban turns on
// where the clinician practises; Massachusetts covers anyone it licenses, wherever they work). Values are defaults that a compliance team can override
// on the Confluence policy page (see policy.js). Every finding names its source so a reviewer
// can check it. This is a decision aid, not legal advice.

export const STATE_RULES = {
  VT: {
    name: 'Vermont',
    citation: '18 V.S.A. § 4631a (gift ban) and § 4632 (disclosure)',
    basis: 'practice',
    appliesTo: ['drug', 'device', 'biologic'],
    coversNonFederal: true,
    summary: 'Gifts to health care providers who practise in Vermont are banned, meals included, unless an exception applies (such as food at an accredited education event paid through the organiser). The ban reaches more people than the federal law, pharmacists and hospitals included. Allowed payments are disclosed to the Attorney General each year.',
    giftBan: true,
    mealBan: true,
    mealExceptionEducationEvent: true,
    disclosure: { to: 'Vermont Attorney General', due: '04-01', note: 'annual report of allowable expenditures and gifts' },
  },
  MN: {
    name: 'Minnesota',
    citation: 'Minn. Stat. § 151.461',
    basis: 'license',
    appliesTo: ['drug', 'biologic'],
    summary: 'One drug maker may not give a Minnesota practitioner gifts worth more than $50 a year in total, meals included. Samples, publications and educational materials are not gifts. Pay for services counts as a gift unless it is for a genuine research project; honoraria and expenses count unless the practitioner is faculty at a professional or educational conference.',
    giftAnnualCap: 50,
    giftCountsMeals: true,
    servicesCountAsGifts: true,
  },
  MA: {
    name: 'Massachusetts',
    citation: 'M.G.L. c. 111N and 105 CMR 970.000',
    basis: 'license',
    appliesTo: ['drug', 'device', 'biologic'],
    summary: 'Covers anyone Massachusetts licenses, wherever they work (device makers: Class II and III devices). No meals at entertainment or recreation, none without an informational presentation, none for spouses or guests. Meals outside the office are reported quarterly, and each payment of $50 or more is disclosed.',
    entertainmentBan: true,
    giftBan: true,
    mealNeedsPresentation: true,
    disclosureThreshold: 50,
    disclosure: { to: 'Massachusetts Department of Public Health', due: '07-01', note: 'each payment of $50 or more' },
    offsiteMealQuarterlyReport: true,
    federalDisclosureExempt: '105 CMR 970.009(6)',
  },
  NJ: {
    name: 'New Jersey',
    citation: 'N.J.A.C. 13:45J-1.2, 1.4 and 1.6',
    basis: 'license',
    appliesTo: ['drug', 'biologic'],
    summary: 'Meals to prescribers must be modest (the state sets the per-meal value and adjusts it). A prescriber may take at most $10,000 a year in total, from all drug makers together, for promotional speaking, advisory boards and consulting; research, royalties and speaking at education events are outside that cap.',
    // Modest meal values under N.J.A.C. 13:45J-1.2, set each year by the Division of Consumer
    // Affairs. Latest published notice: 2024, $19 breakfast or lunch, $40 dinner (56 N.J.R. 521(b)).
    mealCaps: { breakfastLunch: 19, dinner: 40, asOf: 'the 2024 notice' },
    mealCapIndexed: true,
    servicesAnnualCap: 10000,
    servicesCapNatures: ['speakerPromo', 'consulting', 'honoraria'],
    entertainmentBan: true,
  },
  CT: {
    name: 'Connecticut',
    citation: 'Conn. Gen. Stat. § 21a-70e',
    basis: 'license',
    badgeOnly: true,
    appliesTo: ['drug', 'device', 'biologic'],
    summary: 'Makers must adopt and follow a code at least as strict as the PhRMA or AdvaMed code.',
    codeRequired: true,
  },
  NV: {
    name: 'Nevada',
    citation: 'NRS 639.570',
    basis: 'license',
    badgeOnly: true,
    appliesTo: ['drug'],
    summary: 'Drug makers must adopt a marketing code and certify compliance each year.',
    codeRequired: true,
  },
  CA: {
    name: 'California',
    citation: 'Cal. Health & Safety Code §§ 119400-119402',
    basis: 'license',
    badgeOnly: true,
    appliesTo: ['drug', 'device', 'biologic'],
    summary: 'Makers must set and publish an annual dollar limit on gifts, promotional items and activities per health care professional, and keep to it.',
    companyAnnualLimitRequired: true,
  },
};

// Industry codes that apply everywhere a company has adopted them (most have).
export const CODE_BASELINE = {
  name: 'PhRMA Code / AdvaMed Code',
  citation: 'PhRMA Code on Interactions with Health Care Professionals (2022); AdvaMed Code of Ethics',
  entertainmentBan: true,
  nonEducationalGiftBan: true,
  alcoholAtSpeakerProgramsBan: true,
  spouseGuestMealsBan: true,
};

const SEVERITY = { block: 3, review: 2, info: 1 };

/**
 * Checks one proposed transfer of value against the state rules for the given states.
 * @param {object} ctx
 * @param {string[]} ctx.states license and practice states of the clinician
 * @param {string} ctx.natureKey see nature.js NATURE_KEY
 * @param {number} ctx.amount value per covered recipient
 * @param {number} [ctx.perPersonMeal] meal value per attendee
 * @param {string} [ctx.productType] drug | device | biologic
 * @param {boolean} [ctx.educationEvent] accredited education event paid through the organiser
 * @param {boolean} [ctx.presentation] an informational presentation goes with the meal
 * @param {boolean} [ctx.alcohol]
 * @param {boolean} [ctx.writtenAgreement]
 * @param {object} [ctx.ytd] this company's year-to-date totals for this clinician: {gifts, services}
 * @param {object} [overrides] per-state values from the Confluence policy page, e.g. {NJ:{mealCaps:{breakfastLunch:19,dinner:40}}}
 */
export function checkStateRules(ctx, overrides = {}) {
  const findings = [];
  const product = ctx.productType || 'drug';
  const nk = ctx.natureKey;
  const isMeal = nk === 'food';
  const isGiftLike = nk === 'gift' || nk === 'entertainment' || isMeal;
  const up = (a) => (a || []).map((x) => String(x).toUpperCase()).filter(Boolean);
  const licenseStates = up(ctx.licenseStates || ctx.states);
  const practiceStates = up(ctx.practiceState ? [ctx.practiceState] : ctx.states);
  const states = [...new Set([...licenseStates, ...practiceStates])];
  const add = (state, severity, text, rule, tag) =>
    findings.push({ state, stateName: rule?.name || state, severity, text, citation: rule?.citation || '', ...(tag ? { rule: tag } : {}) });

  for (const st of states) {
    const base = STATE_RULES[st];
    if (!base) continue;
    const ov = overrides[st] || {};
    const r = { ...base, ...ov, mealCaps: base.mealCaps || ov.mealCaps ? { ...(base.mealCaps || {}), ...(ov.mealCaps || {}) } : undefined, overridden: !!ov.mealCaps || ov.mealPerPersonCap != null };
    if (!r.appliesTo.includes(product)) continue;
    const inScope = r.basis === 'practice' ? practiceStates.includes(st) : r.basis === 'license' ? licenseStates.includes(st) : true;
    if (!inScope) continue;
    if (r.badgeOnly) {
      add(st, 'info', r.companyAnnualLimitRequired ? `${r.name}: your declared annual limit per clinician applies (checked under Annual limits).` : `${r.name}: your compliance code must be on file and certified.`, r);
      continue;
    }

    if (r.giftBan && (nk === 'gift' || nk === 'entertainment')) add(st, 'block', `${r.name} bans gifts and entertainment for clinicians licensed there.`, r);
    if (r.entertainmentBan && nk === 'entertainment' && !r.giftBan) add(st, 'block', `${r.name} bans entertainment and recreation.`, r);
    if (r.mealBan && isMeal) {
      if (r.mealExceptionEducationEvent && ctx.educationEvent) add(st, 'info', `${r.name} allows this meal only because it is part of an accredited education event paid through the organiser. Keep the agenda on file.`, r);
      else add(st, 'block', `${r.name} bans meals for clinicians who practise there, unless they are part of an accredited education event paid through the organiser.`, r);
    }
    if (r.mealNeedsPresentation && isMeal && !ctx.presentation) add(st, 'block', `${r.name} allows a meal only with an informational presentation. None is recorded.`, r);
    if (r.offsiteMealQuarterlyReport && isMeal && ctx.offsite) add(st, 'info', `${r.name} needs this meal outside the office in the quarterly report: place, products, total and amount per person.`, r);
    if ((r.mealCaps || r.mealPerPersonCap) && isMeal) {
      const per = Number(ctx.perPersonMeal ?? ctx.amount) || 0;
      const kind = mealKind(ctx.text);
      const caps = r.mealCaps || {};
      const cap = kind === 'dinner' ? caps.dinner ?? r.mealPerPersonCap : caps.breakfastLunch ?? r.mealPerPersonCap;
      const label = kind === 'dinner' ? 'dinner' : kind === 'breakfast' || kind === 'lunch' ? kind : 'meal (lunch value used; say if it is dinner)';
      const source = caps.asOf && !r.overridden ? `, from ${caps.asOf}; Compliance can set this year's figure on the policy page` : r.overridden ? ', as set on your policy page' : '';
      if (cap && per > cap) add(st, 'block', `${r.name} limits a modest ${label} to $${fmt(cap)} a person${source}. This one is $${fmt(per)} a person.`, r);
    }
    if (r.giftAnnualCap && isGiftLike && (r.giftCountsMeals || !isMeal)) {
      const after = (Number(ctx.ytd?.gifts) || 0) + (Number(ctx.amount) || 0);
      if (after > r.giftAnnualCap) add(st, 'block', `${r.name} caps gifts from one drug maker at $${fmt(r.giftAnnualCap)} a year per practitioner, meals included. Your company would reach $${fmt(after)} this year.`, r, 'giftCap');
      else if (after > r.giftAnnualCap * 0.8) add(st, 'review', `${r.name} caps gifts from one drug maker at $${fmt(r.giftAnnualCap)} a year. Your company would reach $${fmt(after)}.`, r, 'giftCap');
    }
    // Minnesota: pay for services is a gift unless it is for genuine research; speaking counts
    // unless the practitioner is faculty at a professional or educational conference.
    if (r.servicesCountAsGifts && ['consulting', 'speakerPromo', 'honoraria', 'speakerCme'].includes(nk)) {
      if (nk === 'speakerCme' || ctx.educationEvent) add(st, 'info', `${r.name} allows honoraria for faculty at a professional or educational conference. Keep the agenda showing their faculty role.`, r);
      else add(st, 'block', `${r.name} counts pay for services as a gift unless it is for a genuine research project, and gifts are capped at $${fmt(r.giftAnnualCap)} a year. This $${fmt(ctx.amount)} is over that. Move it to a research agreement or drop it.`, r, 'giftCap');
    }
    if (r.servicesAnnualCap && (r.servicesCapNatures || []).includes(nk) && !ctx.educationEvent) {
      const after = (Number(ctx.ytd?.services) || 0) + (Number(ctx.amount) || 0);
      if (after > r.servicesAnnualCap) add(st, 'block', `${r.name} caps a prescriber's promotional speaking, advisory and consulting pay at $${fmt(r.servicesAnnualCap)} a year from all drug makers together. Your company alone would reach $${fmt(after)}.`, r, 'servicesCap');
      else add(st, after > r.servicesAnnualCap * 0.5 ? 'review' : 'info', `${r.name} caps this prescriber at $${fmt(r.servicesAnnualCap)} a year from all drug makers together. Your company would be at $${fmt(after)}; only the prescriber knows the rest, so get their written attestation.`, r, 'servicesCap');
    }
    if (r.disclosureThreshold && (Number(ctx.amount) || 0) >= r.disclosureThreshold) {
      if (r.federalDisclosureExempt && ctx.covered) add(st, 'info', `${r.name} does not need this disclosed again: it goes to CMS, and the state gets CMS's data.`, { ...r, citation: r.federalDisclosureExempt });
      else add(st, 'info', `Reportable to ${r.disclosure.to} (${r.disclosure.note}).`, r);
    }
    else if (r.disclosure && !r.disclosureThreshold && !findings.some((f) => f.state === st && f.severity === 'block'))
      add(st, 'info', `Include in the yearly report to ${r.disclosure.to}.`, r);
  }

  // Industry code baseline, everywhere.
  const b = CODE_BASELINE;
  if (nk === 'entertainment' && !findings.some((f) => f.severity === 'block' && /entertain/i.test(f.text)))
    findings.push({ state: 'ALL', stateName: 'Industry code', severity: 'block', text: 'The PhRMA and AdvaMed codes bar entertainment and recreation for clinicians.', citation: b.citation });
  if (nk === 'gift' && !findings.some((f) => f.severity === 'block' && /gift/i.test(f.text)))
    findings.push({ state: 'ALL', stateName: 'Industry code', severity: 'review', text: 'The industry codes bar gifts that are not educational or for patients. Confirm what the item is for.', citation: b.citation });
  if (ctx.alcohol && ['food', 'speakerPromo'].includes(nk) && !ctx.policyBansAlcohol)
    findings.push({ state: 'ALL', stateName: 'Industry code', severity: 'block', text: 'The PhRMA Code bars paying for alcohol at speaker programs.', citation: b.citation + '; OIG Special Fraud Alert on speaker programs (Nov 2020)' });

  findings.sort((a, b2) => SEVERITY[b2.severity] - SEVERITY[a.severity]);
  return findings;
}

function mealKind(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(dinner|supper|evening)\b/.test(t)) return 'dinner';
  if (/\bbreakfast\b/.test(t)) return 'breakfast';
  if (/\b(lunch|luncheon|lunch and learn)\b/.test(t)) return 'lunch';
  return '';
}

function fmt(n) {
  const v = Number(n) || 0;
  return v % 1 === 0 ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export { fmt as formatMoney };
