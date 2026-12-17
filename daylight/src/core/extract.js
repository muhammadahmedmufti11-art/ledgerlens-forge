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

export function findDate(text, fallbackYear) {
  const s = String(text || '');
  let m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?/i);
  if (m) {
    const y = m[3] ? Number(m[3]) : fallbackYear;
    const d = new Date(Date.UTC(y, MONTHS[m[1].toLowerCase().slice(0, 3)], Number(m[2])));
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
  if (!c.key || c.key === 'honoraria') {
    let key = null;
    if (/\b(accredited|cme|continuing (medical )?education)\b/.test(ctx) && /\b(speak|faculty|lectur|present)/.test(ctx)) key = 'speakerCme';
    else if (/\b(speaker program|speaker bureau|speaking engagement|dinner program|promotional (talk|program))\b/.test(ctx)) key = 'speakerPromo';
    else if (/\b(advisory board|consult\w*|advisory panel)\b/.test(ctx)) key = 'consulting';
    if (key) {
      const k = classifyNature(key === 'consulting' ? 'consulting fee' : key === 'speakerCme' ? 'accredited CME faculty' : 'speaker program fee');
      return { ...k, matched: c.matched || k.matched, inferredFromContext: true };
    }
    if (!c.key) {
      // Last try: the sentence the amount sits in.
      const sentence = whole.split(/(?<=[.;!?])\s/).find((x) => x.includes(clause.slice(0, 20))) || '';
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
    const rbm = right.search(/[.;,+]\s|\s(?:plus|and)\s|$/);
    const clause = (left.slice(lb >= 0 ? lb + 1 : 0) + h[0] + right.slice(0, rbm >= 0 ? rbm : right.length)).replace(/^[\s,.;+]+|[\s,.;+]+$/g, '').trim();
    prevEnd = end;
    const c = classifyInContext(clause.replace(/\u2024/g, '.'), s.replace(/\u2024/g, '.'));
    const attendees = c.key === 'food' ? attendeesIn(clause) : null;
    lines.push({
      amount,
      text: clause.replace(/\u2024/g, '.'),
      natureKey: c.key,
      nature: c.nature,
      form: c.form,
      formKey: c.formKey,
      attendees,
      perPerson: attendees ? Math.round((amount / attendees) * 100) / 100 : amount,
      hours: c.key && ['consulting', 'speakerPromo', 'speakerCme', 'honoraria'].includes(c.key) ? hoursIn(clause) ?? hoursIn(s) : null,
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
export function extractEngagement(text, { today = new Date() } = {}) {
  const full = String(text || '');
  const cut = full.search(/\b(?:attendees|attendee list|sign[- ]in sheet|roster|who attended)\s*[:\-]/i);
  const s = cut >= 0 ? full.slice(0, cut) : full;
  const roster = extractRoster(full);
  const year = (today instanceof Date ? today : new Date(today)).getUTCFullYear();
  const lower = s.toLowerCase();
  return {
    rawText: full,
    roster,
    npi: findNpi(s),
    hcpName: findHcpName(s),
    date: findDate(s, year),
    lines: extractLines(s),
    productType: /\b(device|implant|catheter|stent|diagnostic kit)\b/i.test(s) ? 'device' : /\bbiologic/i.test(s) ? 'biologic' : null,
    flags: {
      alcohol: /\b(wine|beer|cocktails?|alcohol|open bar|bar tab|spirits|champagne)\b/i.test(s),
      presentation: /\b(presentation|in-service|inservice|detail(ing)?|slide deck|lunch and learn|speaker program|educational talk|product talk)\b/i.test(s),
      educationEvent: /\b(accredited|cme|continuing medical education|ce credit)\b/i.test(s),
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
