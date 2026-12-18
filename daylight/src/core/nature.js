// Classifies a line of spend into the CMS Open Payments "Nature of Payment" and
// "Form of Payment" values (cms.gov/OpenPayments/Natures-of-Payment, PY2021 onward).
// Rules first: they are explainable and testable. The LLM is only asked when no rule fits.

export const NATURES = [
  'Acquisitions',
  'Charitable contribution',
  'Compensation for non-consulting services (e.g., faculty/speaker at an event other than a continuing education program)',
  'Compensation for serving as faculty or as a speaker for a medical education program',
  'Consulting fee',
  'Current or prospective ownership or investment interest',
  'Debt forgiveness',
  'Education',
  'Entertainment',
  'Food and beverage',
  'Gift',
  'Grant',
  'Honoraria',
  'Long-term medical supply or device loan',
  'Research',
  'Royalty or license',
  'Space rental or facility fees',
  'Travel and lodging',
];

export const FORMS = {
  cash: 'Cash or cash equivalent',
  inkind: 'In-kind items and services',
  stock: 'Stock, stock option, or any other ownership interest',
  dividend: 'Dividend, profit or other return on investment',
};

// Short keys used across the app; NATURE_NAME maps them back to the CMS wording.
export const NATURE_KEY = {
  acquisitions: NATURES[0],
  charitable: NATURES[1],
  speakerPromo: NATURES[2],
  speakerCme: NATURES[3],
  consulting: NATURES[4],
  ownership: NATURES[5],
  debt: NATURES[6],
  education: NATURES[7],
  entertainment: NATURES[8],
  food: NATURES[9],
  gift: NATURES[10],
  grant: NATURES[11],
  honoraria: NATURES[12],
  loan: NATURES[13],
  research: NATURES[14],
  royalty: NATURES[15],
  space: NATURES[16],
  travel: NATURES[17],
};

// Order matters: the first rule that matches wins, so specific phrases come before general ones.
const RULES = [
  { key: 'debt', re: /\b(debt|loan) (forgiv|waiv|cancel)|forgiv\w* (the |a )?(debt|loan)|write[- ]?off (of )?(the )?(balance|debt)/i },
  { key: 'loan', re: /\b(device|equipment|supply|unit|scanner|pump|monitor)s?\b.{0,40}\bloan|\bloan(ed|er)?\b.{0,40}\b(device|unit|equipment|scanner|pump|monitor)|evaluation unit/i },
  { key: 'acquisitions', re: /\bacqui(re|sition)|buy[- ]?out|earn[- ]?out|purchase of (the |their )?(practice|company|clinic)/i },
  { key: 'ownership', re: /\b(equity|shares?|stock options?|ownership|investment interest|warrants?)\b/i, form: 'stock' },
  { key: 'royalty', re: /\broyalt(y|ies)|licen[cs]e fee|licensing (fee|payment)/i },
  { key: 'research', re: /\b(clinical (trial|study)|investigator|research (fee|payment|study|grant)|study site|principal investigator|\bPI\b|protocol)/i },
  { key: 'grant', re: /\bgrant\b/i },
  { key: 'charitable', re: /\b(charit|donat|sponsor(ship)? of (a |the )?(gala|walk|run|fundraiser))/i },
  { key: 'space', re: /\b(space|room|facility|booth|exhibit) (rental|fee|hire)|rent(al)? of (the |their )?(space|room|facility)/i },
  { key: 'travel', re: /\b(flight|airfare|hotel|lodging|accommodation|uber|lyft|taxi|mileage|train|travel)\b/i, form: 'inkind' },
  { key: 'speakerCme', re: /\b(accredited|cme|ce credit|continuing (medical )?education|grand rounds)\b/i, needs: /\b(speak|faculty|lectur|present|talk|keynote)/i },
  { key: 'speakerPromo', re: /\b(speaker (program|bureau|fee|event)|speaking (fee|engagement)|promotional (talk|program|event)|faculty fee|keynote|lectur\w*|present(ing|ation) (at|to)|webinar host)/i },
  { key: 'consulting', re: /\b(consult\w*|advisory (board|panel|council|meeting)|ad[- ]?boards?\b|advisor\b|adviser\b|kol (meeting|panel)|expert (panel|input|review))/i },
  { key: 'honoraria', re: /\bhonorari(a|um)\b/i },
  { key: 'patientItem', re: /\bfor (patient|patients)\b|patient (education|handout|use|leaflet|brochure)|patient[- ]education/i, form: 'inkind' },
  { key: 'education', re: /\b(textbook|journal subscription|course fee|tuition|training course|educational (item|material)|medical textbook|conference registration|registration fee)/i, form: 'inkind' },
  { key: 'entertainment', re: /\b(tickets?|concert|game|golf|theat(er|re)|show|spa|sporting|ski|box seats?|entertain\w*)\b/i, form: 'inkind' },
  { key: 'food', re: /\b(meal|lunch|dinner|breakfast|coffee|catering|catered|food|beverage|drinks?|restaurant|snacks?)\b/i, form: 'inkind' },
  { key: 'gift', re: /\b(gift|gift card|voucher|present|flowers|hamper|wine|swag|pen|tablet|ipad|headphones)\b/i, form: 'inkind' },
];

/**
 * @param {string} text a description of one payment or line item
 * @returns {{key:string|null,nature:string|null,form:string,confidence:'rule'|'none',matched?:string}}
 */
export function classifyNature(text) {
  const s = String(text || '');
  for (const r of RULES) {
    const m = s.match(r.re);
    if (!m) continue;
    if (r.needs && !r.needs.test(s)) continue;
    let form = r.form || 'cash';
    if (/\bgift card|voucher\b/i.test(s)) form = 'cash'; // CMS treats gift cards as cash equivalents
    return { key: r.key, nature: NATURE_KEY[r.key], form: FORMS[form], formKey: form, confidence: 'rule', matched: m[0] };
  }
  return { key: null, nature: null, form: FORMS.cash, formKey: 'cash', confidence: 'none' };
}

/** Natures that pay for a service, so a fair-market-value check applies. */
export const SERVICE_NATURES = new Set(['consulting', 'speakerPromo', 'speakerCme', 'honoraria']);
