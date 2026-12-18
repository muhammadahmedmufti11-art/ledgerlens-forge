// Reads the company's HCP interaction policy from a Confluence page (storage format) into
// rules Daylight can check: the fair-market-value rate card, meal limits per setting, the annual
// cap per HCP, the gift limit and the single-payment approval threshold. Each rule keeps the
// heading it came from so findings can cite and link the clause.
import { htmlToText } from './text.js';

export function parseMoney(s) {
  const m = String(s ?? '').replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*(k)?/i);
  if (!m) return null;
  return Number(m[1]) * (m[2] ? 1000 : 1);
}

function sections(html) {
  const parts = String(html || '').split(/(?=<h[1-4][^>]*>)/i);
  return parts.map((p) => {
    const hm = p.match(/^<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    return { heading: hm ? htmlToText(hm[1]) : '', html: hm ? p.slice(hm[0].length) : p };
  });
}

function tableRows(html) {
  const t = String(html).match(/<table[\s\S]*?<\/table>/i);
  if (!t) return [];
  return (t[0].match(/<tr[\s\S]*?<\/tr>/gi) || []).map((r) =>
    (r.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((c) => htmlToText(c.replace(/^<t[hd][^>]*>|<\/t[hd]>$/gi, '')))
  );
}

export function anchorFor(heading) {
  return encodeURIComponent(String(heading).trim().replace(/\s+/g, '-'));
}

/**
 * @param {{id:string,title:string,url?:string,body:string}} page
 */
export function parseHcpPolicy(page) {
  const policy = {
    pageId: String(page.id),
    pageTitle: page.title,
    url: page.url || '',
    rateCard: [],
    products: [],
    productType: 'drug',
    meals: [],
    annualCap: null,
    annualCapExcludesResearch: false,
    giftAnnualLimit: null,
    giftsAllowed: true,
    approvalOver: null,
    alcoholBanned: false,
    entertainmentBanned: false,
    needsAgreement: false,
    clauses: [],
    stateOverrides: {},
  };
  const link = (h) => (page.url ? `${page.url}#${anchorFor(h)}` : '');
  for (const s of sections(page.body)) {
    const text = htmlToText(s.html);
    if (text) policy.clauses.push({ heading: s.heading || page.title, text, url: link(s.heading) });
    const rows = tableRows(s.html);
    if (rows.length > 1) {
      const head = rows[0].map((h) => h.toLowerCase());
      const ci = (re) => head.findIndex((h) => re.test(h));
      const cRate = ci(/hourly|rate/);
      const cSpec = ci(/specialt/);
      const cMeal = ci(/per person|max/);
      const cSet = ci(/setting|venue/);
      if (cRate >= 0 && cSpec >= 0) {
        const cTier = ci(/tier/);
        const cHours = ci(/hours/);
        for (const r of rows.slice(1)) {
          policy.rateCard.push({
            tier: r[cTier] || '',
            specialties: (r[cSpec] || '').split(/,|;/).map((x) => x.trim()).filter(Boolean),
            hourly: parseMoney(r[cRate]),
            maxHours: cHours >= 0 ? Number(String(r[cHours]).match(/\d+/)?.[0]) || null : null,
            heading: s.heading,
            url: link(s.heading),
          });
        }
      } else if (cMeal >= 0 && cSet >= 0) {
        for (const r of rows.slice(1)) policy.meals.push({ setting: r[cSet], perPerson: parseMoney(r[cMeal]), heading: s.heading, url: link(s.heading) });
      }
    }
    let m;
    if ((m = text.match(/more than \$?([\d,]+(?:\.\d+)?k?) per (?:calendar )?year in total/i))) {
      policy.annualCap = { amount: parseMoney(m[1]), heading: s.heading, url: link(s.heading) };
      policy.annualCapExcludesResearch = /excluding research/i.test(text);
    }
    if ((m = text.match(/single payment over \$?([\d,]+k?)/i))) policy.approvalOver = { amount: parseMoney(m[1]), heading: s.heading, url: link(s.heading) };
    if (/gifts are not allowed/i.test(text)) policy.giftsAllowed = false;
    if ((m = text.match(/up to \$?([\d,]+) per HCP per (?:calendar )?year/i))) policy.giftAnnualLimit = { amount: parseMoney(m[1]), heading: s.heading, url: link(s.heading) };
    if (/no alcohol/i.test(text)) policy.alcoholBanned = { heading: s.heading, url: link(s.heading) };
    if (/entertainment[^.]*never allowed/i.test(text)) policy.entertainmentBanned = { heading: s.heading, url: link(s.heading) };
    if (/need a signed written agreement/i.test(text)) policy.needsAgreement = { heading: s.heading, url: link(s.heading) };
    // Optional state overrides written as "State override: NJ meal limit $15.50".
    // Optional state overrides: "State override: NJ lunch limit $19, dinner limit $40" (or "meal limit $X" for both).
    for (const o of text.matchAll(/state override:\s*([A-Z]{2})\b([^.<\n]*)/gi)) {
      const st = o[1].toUpperCase();
      const body = o[2];
      const prev = policy.stateOverrides[st] || {};
      const caps = { ...(prev.mealCaps || {}) };
      const num = (re) => { const x = body.match(re); return x ? Number(x[1]) : null; };
      const both = num(/meal limit\s+\$?(\d+(?:\.\d+)?)/i);
      const lunch = num(/(?:breakfast(?: and|\/| or)? )?lunch limit\s+\$?(\d+(?:\.\d+)?)/i);
      const dinner = num(/dinner limit\s+\$?(\d+(?:\.\d+)?)/i);
      if (both != null) { caps.breakfastLunch = both; caps.dinner = both; }
      if (lunch != null) caps.breakfastLunch = lunch;
      if (dinner != null) caps.dinner = dinner;
      if (Object.keys(caps).length) policy.stateOverrides[st] = { ...prev, mealCaps: caps };
    }
    if ((m = text.match(/Products?:\s*([a-z ,]+)/i))) {
      const p = m[1].toLowerCase();
      policy.productType = /device/.test(p) ? 'device' : /biolog/.test(p) ? 'biologic' : 'drug';
    }
    // "Product list: Name (therapeutic area, NDC 12345-678); Other (area)"
    if ((m = text.match(/Product list:\s*([^.<]+(?:\.\d[^.<]*)*)/i))) {
      policy.products = m[1].split(/;\s*/).map((x) => {
        const n = x.match(/^\s*([A-Za-z][\w-]*(?: [A-Z][\w-]*)?)\s*(?:\(([^)]*)\))?/);
        if (!n) return null;
        const inner = n[2] || '';
        const ndc = (inner.match(/NDC\s*([\d-]+)/i) || [])[1] || '';
        const area = inner.replace(/,?\s*NDC\s*[\d-]+/i, '').trim();
        return { name: n[1].trim(), area, ndc };
      }).filter(Boolean);
    }
  }
  return policy;
}

/** Picks the rate-card tier for a clinician from their specialty, credential and covered type. */
export function tierFor(policy, hcp = {}, hint = '') {
  const card = policy.rateCard || [];
  if (!card.length) return null;
  const h = String(hint || '').toLowerCase();
  const explicit = card.find((t) => h && h.includes(String(t.tier).toLowerCase().split(':')[0].trim()));
  if (explicit) return explicit;
  const type = String(hcp.coveredType || '').toLowerCase();
  if (type && type !== 'physician') {
    const ap = card.find((t) => t.specialties.some((s) => type.includes(s.toLowerCase()) || s.toLowerCase().includes(type)));
    if (ap) return ap;
  }
  const spec = String(hcp.specialty || '').toLowerCase();
  if (/chair|guideline|national|principal investigator|kol/.test(h)) return card[0];
  let best = null;
  for (const t of card) {
    if (t.specialties.some((s) => spec && (spec.includes(s.toLowerCase()) || s.toLowerCase().includes(spec)))) {
      if (!best || (t.hourly || 0) > (best.hourly || 0)) best = t;
    }
  }
  return best;
}

/** The meal limit for a setting, matched by words in the request. */
export function mealLimitFor(policy, text) {
  const s = String(text || '').toLowerCase();
  const meals = policy.meals || [];
  const pick = (re) => meals.find((m) => re.test(String(m.setting).toLowerCase()));
  if (/advisory/.test(s)) return pick(/advisory/) || null;
  if (/speaker|dinner program|restaurant|hotel|tavern|\bbar\b|caf[eé]|bistro|grill|steakhouse|brasserie|trattoria|kitchen/.test(s)) return pick(/speaker/) || null;
  if (/travel|per diem/.test(s)) return pick(/travel/) || null;
  if (/office|in-service|lunch and learn|clinic|practice/.test(s)) return pick(/office/) || null;
  // Setting not named: use the strictest limit, and say so.
  const strictest = meals.filter((m) => m.perPerson > 0).sort((a, b) => a.perPerson - b.perPerson)[0];
  return strictest ? { ...strictest, assumed: true } : null;
}
