// Pulls the facts out of an engagement request written in plain words, the way field teams
// actually write them: "Dr. Maria Lopez (NPI 1234567893), speaker program Feb 12 in Boston.
// Honorarium $2,500 for 2 hours, dinner $1,080 for 9 attendees, flight $460."
// One request becomes one Open Payments line per payment.
import { classifyNature } from './nature.js';

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MONEY_RE = /(?:USD\s*|US\$\s*|\$\s*)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k\b)?|(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(?:USD|dollars)\b/gi;

export function findNpi(text) {
  const m = String(text || '').match(/\bNPI[:#\s-]*([12]\d{9})\b/i) || String(text || '').match(/\b([12]\d{9})\b/);
  return m ? m[1] : null;
}

export function findHcpName(text) {
  const s = String(text || '');
  const m =
    s.match(/\b(?:Dr\.?|Doctor)\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][a-zA-Z'-]+)?)/) ||
    s.match(/\b([A-Z][a-zA-Z'-]+\s+[A-Z][a-zA-Z'-]+),?\s+(?:MD|DO|NP|PA-C|PA|DNP|DDS|DMD|FNP|CNM|CRNA)\b/);
  return m ? m[1].trim() : null;
}

/**
 * Finds the one clinician the company already knows (its ledger, or the demo records) whose
 * first and last name appear together in the text, so "a $40 lunch for Jordan Ellis" needs no NPI.
 * @param {string} text
 * @param {Array<{npi:string, firstName?:string, lastName?:string}>} known
 * @returns {object|null} the match, or null when none or more than one clinician fits
 */
export function matchKnownName(text, known) {
  const s = ' ' + String(text || '').toLowerCase().replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const hits = new Map();
  for (const k of known || []) {
    const first = String(k?.firstName || '').toLowerCase().trim();
    const last = String(k?.lastName || '').toLowerCase().trim();
    if (!k?.npi || !first || !last) continue;
    if (s.includes(` ${first} ${last} `) || s.includes(` dr ${last} `)) hits.set(String(k.npi), k);
  }
  return hits.size === 1 ? [...hits.values()][0] : null;
}

/** Known clinicians whose names match a name search (last name required, first name and state optional). */
export function searchKnown(known, { firstName, lastName, state } = {}) {
  const f = String(firstName || '').toLowerCase().trim();
  const l = String(lastName || '').toLowerCase().trim();
  const st = String(state || '').toUpperCase().trim();
  if (!l) return [];
  const seen = new Set();
  return (known || []).filter((k) => {
    if (!k?.npi || seen.has(String(k.npi))) return false;
    if (String(k.lastName || '').toLowerCase() !== l) return false;
    if (f && String(k.firstName || '').toLowerCase() !== f) return false;
    if (st && k.practiceState !== st && !(k.licenseStates || []).includes(st)) return false;
    seen.add(String(k.npi));
    return true;
  });
}

export function findDate(text, fallbackYear, today = null) {
  const s = String(text || '');
  let m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?/i);
  if (m) {
    let y = m[3] ? Number(m[3]) : fallbackYear;
    let d = new Date(Date.UTC(y, MONTHS[m[1].toLowerCase().slice(0, 3)], Number(m[2])));
    // A plan with no year ("Mar 3") means the next Mar 3, not one already past.
    if (!m[3] && today && d.getTime() < today.getTime() - 86400000) d = new Date(Date.UTC(y + 1, d.getUTCMonth(), d.getUTCDate()));
    return d.toISOString().slice(0, 10);
  }
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}

function attendeesIn(s) {
  const m = s.match(/\bfor\s+(\d{1,3})\s*(?:attendees|people|guests|hcps|clinicians|doctors|physicians|participants|staff|pax)?\b/i) || s.match(/\b(\d{1,3})\s+(?:attendees|people|guests|hcps|clinicians|participants)\b/i);
  return m ? Number(m[1]) : null;
}

function hoursIn(s) {
  const m = s.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  if (m) return Number(m[1]);
  if (/half[- ]day/i.test(s)) return 4;
  if (/full[- ]day/i.test(s)) return 8;
  return null;
}

// A clause like "Honorarium $2,500 for 2 hours" says little on its own; the rest of the request
// ("speaker program", "advisory board", "accredited CME") tells what the money is for.
function classifyInContext(clause, whole) {
  const c = classifyNature(clause);
  const ctx = whole.toLowerCase();
  // The sentence the amount sits in.
  // Titles like "Dr." are masked so they do not end a sentence.
  const sentenceOf = () => {
    const masked = whole.replace(/\b(Dr|Mr|Mrs|Ms|St|Jr|Sr|Inc|No|vs)\./g, '$1\u2024');
    const probe = clause.replace(/\b(Dr|Mr|Mrs|Ms|St|Jr|Sr|Inc|No|vs)\./g, '$1\u2024').slice(0, 20);
    return (masked.split(/(?<=[.;!?])\s/).find((x) => x.includes(probe)) || '').replace(/\u2024/g, '.');
  };
  if (!c.key) {
    // "Speaker program dinner, $60 a head" is a meal, even inside a speaker program.
    const sentence = sentenceOf();
    if (/\b(dinner|lunch|breakfast|meals?|food|catering|catered|coffee|snacks?|a head|per head)\b/i.test(sentence) && !/\b(fee|honorari\w*|stipend|retainer)\b/i.test(sentence)) {
      const word = sentence.match(/\b(dinner|lunch|breakfast|meals?|food|catering|catered|coffee|snacks?)\b/i);
      const m = classifyNature(word ? word[0] : 'meal');
      if (m.key === 'food') return { ...m, inferredFromContext: true };
    }
  }
  if (!c.key || c.key === 'honoraria') {
    let key = null;
    if (/\b(accredited|cme|continuing (medical )?education)\b/.test(ctx) && /\b(speak|faculty|lectur|present|talk)/.test(ctx)) key = 'speakerCme';
    else if (/\b(speaker program|speaker bureau|speaking engagement|dinner program|promotional (talk|program))\b/.test(ctx)) key = 'speakerPromo';
    else if (/\b(advisory board|ad[- ]?boards?|consult\w*|advisory panel)\b/.test(ctx)) key = 'consulting';
    if (key) {
      const k = classifyNature(key === 'consulting' ? 'consulting fee' : key === 'speakerCme' ? 'accredited CME faculty' : 'speaker program fee');
      return { ...k, matched: c.matched || k.matched, inferredFromContext: true };
    }
    if (!c.key) {
      // Last try: the sentence the amount sits in.
      const sentence = sentenceOf();
      if (sentence && sentence !== clause) return { ...classifyNature(sentence), inferredFromContext: true };
    }
  }
  return c;
}

/**
 * @returns {Array<{amount:number,text:string,natureKey:string|null,nature:string|null,form:string,attendees:number|null,perPerson:number,hours:number|null}>}
 */
export function extractLines(text) {
  const raw = String(text || '').replace(/\s+/g, ' ');
  // Hide the dots in titles so "Dr. Lopez" is not read as a sentence end (same length, so indexes hold).
  const s = raw.replace(/\b(Dr|Mr|Mrs|Ms|St|Jr|Sr|Inc|No|vs)\./g, '$1\u2024');
  const lines = [];
  // Clause boundaries: sentence ends, semicolons, " plus ", " and " before a money amount, " + ".
  const hits = [...s.matchAll(MONEY_RE)];
  let prevEnd = 0;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const whole = h[1] || h[4];
    const cents = h[2] || h[5];
    let amount = Number(whole.replace(/,/g, '') + (cents ? '.' + cents : ''));
    if (h[3]) amount *= 1000;
    const start = h.index;
    const end = start + h[0].length;
    // The clause runs from the previous boundary to the next one.
    const left = s.slice(prevEnd, start);
    const lb = Math.max(left.lastIndexOf('. '), left.lastIndexOf('; '), left.lastIndexOf(', '), left.lastIndexOf(' + '), left.lastIndexOf(' plus '), left.lastIndexOf('\n'));
    const nextStart = i + 1 < hits.length ? hits[i + 1].index : s.length;
    const right = s.slice(end, nextStart);
    const rbm = right.search(/[.;,+]\s|(?:^|\s)(?:plus|and)\s|$/);
    const clause = (left.slice(lb >= 0 ? lb + 1 : 0) + h[0] + right.slice(0, rbm >= 0 ? rbm : right.length)).replace(/^[\s,.;+]+|[\s,.;+]+$/g, '').replace(/^(?:and|plus)\s+/i, '').trim();
    prevEnd = end;
    const c = classifyInContext(clause.replace(/\u2024/g, '.'), s.replace(/\u2024/g, '.'));
    const sentenceOf = () => (s.split(/(?<=[.;!?])\s/).find((x) => x.includes(h[0])) || s);
    let attendees = c.key === 'food' ? attendeesIn(clause) : null;
    let rate = null;
    // "$95 per person, 4 attendees": the amount is a rate, not the total.
    if (/^\s*(?:\/\s*|per |a |each\b)\s*(?:person|head|attendee|guest|pp\b)|^\s*(?:pp|each)\b/i.test(right)) {
      const n = attendeesIn(clause) ?? attendeesIn(sentenceOf());
      if (n) { rate = { per: 'person', value: amount }; attendees = n; amount = Math.round(amount * n * 100) / 100; }
    }
    // "3 hrs @ $350/hr": hourly rate times hours.
    let hoursHere = null;
    if (/^\s*(?:\/\s*|per |an |a )\s*(?:hr|hour)s?\b/i.test(right)) {
      hoursHere = hoursIn(clause.replace(/\$?\d[\d,.]*\s*(?:\/|per|an|a)\s*(?:hr|hour)s?\b/i, '')) ?? hoursIn(sentenceOf().replace(/\$?\d[\d,.]*\s*(?:\/|per|an|a)\s*(?:hr|hour)s?\b/i, ''));
      if (hoursHere) { rate = { per: 'hour', value: amount }; amount = Math.round(amount * hoursHere * 100) / 100; }
    }
    lines.push({
      rate,
      amount,
      text: clause.replace(/\u2024/g, '.'),
      natureKey: c.key,
      nature: c.nature,
      form: c.form,
      formKey: c.formKey,
      attendees,
      perPerson: attendees ? Math.round((amount / attendees) * 100) / 100 : amount,
      hours: hoursHere ?? (c.key && ['consulting', 'speakerPromo', 'speakerCme', 'honoraria'].includes(c.key) ? hoursIn(clause) ?? hoursIn(s) : null),
    });
  }
  return lines;
}

/**
 * The sign-in sheet: who ate. Written after "Attendees:" (or "Sign-in sheet:", "Roster:"),
 * one person per line or separated by semicolons, e.g. "Dr. Priya Raman, NPI 1900000039".
 * People without an NPI (office staff, a pharmacist) still count when the meal is divided.
 */
export function extractRoster(text) {
  const s = String(text || '');
  const m = s.match(/\b(?:attendees|attendee list|sign[- ]in sheet|roster|who attended)\s*[:\-]\s*([\s\S]*)$/i);
  if (!m) return null;
  const entries = m[1]
    .split(/\n|;|\s\|\s/)
    .map((x) => x.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s*/, '').trim())
    .filter((x) => x && !/^(total|end)\b/i.test(x));
  const people = [];
  for (const e of entries) {
    const staff = e.match(/^(\d{1,2})\s+(?:office |clinic |front desk |practice )?(?:staff|nurses|medical assistants|non[- ]clinical)/i);
    if (staff) {
      for (let i = 0; i < Number(staff[1]); i++) people.push({ name: `Staff member ${i + 1}`, npi: null, note: 'no NPI' });
      continue;
    }
    const npi = (e.match(/\b([12]\d{9})\b/) || [])[1] || null;
    const name = e.replace(/\(?\s*NPI[:#\s]*[12]\d{9}\s*\)?/i, '').replace(/\b[12]\d{9}\b/, '').replace(/[,\s]+$/, '').replace(/^,\s*/, '').trim();
    if (!name && !npi) continue;
    people.push({ name: name || null, npi, note: npi ? '' : 'no NPI' });
  }
  return people.length ? people : null;
}

/** The whole request: who, when, what, and the context flags that state laws care about. */
/**
 * Payment lines handed over already structured (Rovo's model reads the request and fills them in).
 * Each: {what, amount, hours?, attendees?, perPerson?}. The rules still decide the nature of payment.
 */
export function structuredLines(list, wholeText = '') {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const x of list.slice(0, 20)) {
    const what = String(x?.what || x?.description || '').slice(0, 300).trim();
    const attendees = Number(x?.attendees) > 0 ? Math.round(Number(x.attendees)) : null;
    const hours = Number(x?.hours) > 0 ? Number(x.hours) : null;
    let amount = Number(x?.amount);
    if (!(amount > 0) && Number(x?.perPerson) > 0 && attendees) amount = Number(x.perPerson) * attendees;
    if (!(amount > 0) || !what) continue;
    amount = Math.round(amount * 100) / 100;
    const c = classifyInContext(what, wholeText || what);
    const att = c.key === 'food' ? attendees ?? attendeesIn(what) : null;
    out.push({
      amount,
      text: what,
      natureKey: c.key,
      nature: c.nature,
      form: c.form,
      formKey: c.formKey,
      attendees: att,
      perPerson: att ? Math.round((amount / att) * 100) / 100 : amount,
      hours: c.key && ['consulting', 'speakerPromo', 'speakerCme', 'honoraria'].includes(c.key) ? hours ?? hoursIn(what) : null,
      structured: true,
    });
  }
  return out.length ? out : null;
}

export function extractEngagement(text, { today = new Date(), lines: given = null } = {}) {
  const full = String(text || '');
  const cut = full.search(/\b(?:attendees|attendee list|sign[- ]in sheet|roster|who attended)\s*[:\-]/i);
  const s = cut >= 0 ? full.slice(0, cut) : full;
  const roster = extractRoster(full);
  const todayD = today instanceof Date ? today : new Date(today);
  const year = todayD.getUTCFullYear();
  const fromModel = structuredLines(given, s);
  const lower = s.toLowerCase();
  return {
    rawText: full,
    roster,
    npi: findNpi(s),
    hcpName: findHcpName(s),
    date: findDate(s, year, todayD),
    lines: fromModel || extractLines(s),
    linesFrom: fromModel ? 'agent' : 'text',
    productType: /\b(device|implant|catheter|stent|diagnostic kit)\b/i.test(s) ? 'device' : /\bbiologic/i.test(s) ? 'biologic' : null,
    flags: {
      alcohol: /\b(wine|beer|cocktails?|alcohol|open bar|bar tab|spirits|champagne)\b/i.test(s.replace(/\b(no|without|zero|non)[- ](alcohol|alcoholic|wine|beer|drinks?)\b|\balcohol[- ]free\b|\bnon-?alcoholic\b/gi, '')),
      presentation: /\b(presentation|in-service|inservice|detail(ing)?|slide deck|lunch and learn|speaker program|educational talk|product talk)\b/i.test(s),
      educationEvent:
        /\b(accredited|cme|continuing medical education|ce credit)\b/i.test(s) &&
        /\b(paid|funded|routed|grant(ed)?)\b[^.]{0,40}\b(through|via|to|by)\s+(the\s+)?(accredited\s+)?(organi[sz]er|provider|sponsor|cme provider)|\b(cme|education(al)?|ime)\s+grant\b|independent medical education/i.test(s),
      writtenAgreement: /\b(agreement|contract)\b.{0,30}\b(signed|attached|executed|on file)\b|\b(signed|executed)\b.{0,20}\b(agreement|contract)\b/i.test(s),
      needsAssessment: /\bneeds assessment\b/i.test(s),
      spouse: /\b(spouse|wife|husband|guest of|plus one|plus-one)\b/i.test(lower),
      offsite: /\b(restaurant|hotel|steakhouse|bistro|grill|venue|off-site|offsite)\b/i.test(s),
    },
    tierHint: (s.match(/\btier\s*[1-4]\b/i) || [''])[0] || (/\b(department chair|guideline author|national expert|kol)\b/i.test(s) ? 'national' : ''),
    travel: (() => {
      const m = s.match(/\b(?:in|to)\s+([A-Z][a-zA-Z .'-]+?),\s*([A-Z]{2})\b/);
      return m ? { city: m[1].trim(), state: m[2] } : null;
    })(),
  };
}
