// Pulls the facts a finance reviewer needs out of a Jira / JSM request:
// amount, currency, category, vendor, date, cost centre, justification and receipt evidence.
// Deterministic first; the optional Forge LLM pass only fills gaps (see adapters/llm.js).
import { adfToText, slug } from './text.js';

const CURRENCY_WORDS = { usd: 'USD', dollars: 'USD', $: 'USD', eur: 'EUR', euros: 'EUR', '€': 'EUR', gbp: 'GBP', pounds: 'GBP', '£': 'GBP', pkr: 'PKR', rupees: 'PKR', rs: 'PKR' };
// ISO codes recognised in request text (the policy's exchange-rate table decides which convert).
const CODES = 'USD|EUR|GBP|PKR|INR|CAD|AUD|CHF|JPY|AED|SGD';
for (const c of CODES.split('|')) CURRENCY_WORDS[c.toLowerCase()] = c;

// Keyword hints used when a request doesn't name a matrix category outright.
export const CATEGORY_HINTS = {
  travel: ['flight', 'airfare', 'hotel', 'lodging', 'uber', 'lyft', 'taxi', 'train', 'mileage', 'airbnb', 'trip', 'travel'],
  meals: ['meal', 'dinner', 'lunch', 'breakfast', 'restaurant', 'catering', 'food', 'coffee', 'client dinner', 'entertainment'],
  software: ['software', 'saas', 'subscription', 'license', 'licence', 'seat', 'figma', 'notion', 'slack', 'github', 'jetbrains', 'adobe', 'zoom', 'api credits'],
  hardware: ['laptop', 'monitor', 'keyboard', 'macbook', 'headset', 'headphones', 'webcam', 'camera', 'microphone', 'mouse', 'charger', 'adapter', 'docking station', 'hardware', 'equipment', 'dock', 'phone', 'ipad', 'tablet', 'speaker'],
  training: ['course', 'training', 'conference', 'certification', 'workshop', 'book', 'udemy', 'coursera', 'ticket'],
  'office-supplies': ['office supplies', 'stationery', 'printer', 'paper', 'desk', 'chair', 'supplies'],
  marketing: ['ads', 'advertising', 'sponsorship', 'campaign', 'swag', 'event booth', 'marketing'],
  'professional-services': ['contractor', 'consultant', 'agency', 'legal', 'lawyer', 'audit', 'freelance', 'professional services'],
  gifts: ['gift', 'flowers', 'hamper', 'present'],
};

function money(text) {
  // Prefer explicitly labelled amounts ("Amount: $1,240.50", "Total 980 EUR").
  const labelled = text.match(new RegExp(`(?:amount|total|cost|price|sum|spend|budget)\\s*(?:of|is|:|=|-)?\\s*((?:${CODES}|Rs\\.?|\\$|€|£)\\s*[\\d,]+(?:\\.\\d{1,2})?(?:\\s*[kK])?(?:\\s*(?:${CODES}))?|[\\d,]+(?:\\.\\d{1,2})?\\s*(?:${CODES}|dollars|euros|pounds))`, 'i'));
  const any = text.match(new RegExp(`((?:${CODES}|Rs\\.?|\\$|€|£)\\s*[\\d,]+(?:\\.\\d{1,2})?(?:\\s*[kK]\\b)?|[\\d,]+(?:\\.\\d{1,2})?\\s*(?:${CODES}|dollars|euros|pounds)\\b)`, 'i'));
  const m = labelled || any;
  if (!m) return null;
  const raw = m[1];
  const num = raw.match(/[\d,]+(?:\.\d{1,2})?/);
  if (!num) return null;
  let value = Number(num[0].replace(/,/g, ''));
  if (/\d\s*[kK]\b/.test(raw)) value *= 1000;
  const cur = (raw.match(new RegExp(`${CODES}|Rs|\\$|€|£|dollars|euros|pounds`, 'i')) || ['USD'])[0].toLowerCase();
  return { value, currency: CURRENCY_WORDS[cur.replace('.', '')] || 'USD', raw: raw.trim() };
}

function field(text, names) {
  for (const n of names) {
    const re = new RegExp(`(?:^|\\n|\\|)\\s*${n}\\s*[:=\\-|]\\s*([^\\n|]{2,80})`, 'i');
    const m = text.match(re);
    if (m) return m[1].trim().replace(/[.;,]+$/, '');
  }
  return '';
}

function hasWord(text, w) {
  return new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?($|[^a-z])`).test(text);
}

function detectCategory(text, matrix) {
  const lower = text.toLowerCase();
  const explicit = field(text, ['category', 'expense type', 'type of expense', 'spend category']);
  const rows = matrix || [];
  if (explicit) {
    const s = slug(explicit);
    const row = rows.find((r) => r.key === s || r.key.includes(s) || s.includes(r.key));
    if (row) return { key: row.key, label: row.category, how: 'stated' };
  }
  // Score each matrix category (or hint group) by keyword hits.
  let best = null;
  for (const row of rows) {
    const hintKey = Object.keys(CATEGORY_HINTS).find((k) => row.key.includes(k) || k.includes(row.key.split('-')[0]));
    const words = [row.category.toLowerCase(), ...(hintKey ? CATEGORY_HINTS[hintKey] : [])];
    const hits = words.filter((w) => hasWord(lower, w)).length;
    if (hits && (!best || hits > best.hits)) best = { key: row.key, label: row.category, how: 'inferred', hits };
  }
  if (best) return { key: best.key, label: best.label, how: best.how };
  for (const [k, words] of Object.entries(CATEGORY_HINTS)) {
    if (words.some((w) => hasWord(lower, w))) return { key: k, label: k, how: 'inferred' };
  }
  return explicit ? { key: slug(explicit), label: explicit, how: 'stated' } : null;
}

function vendor(text) {
  const v = field(text, ['vendor', 'supplier', 'merchant', 'payee', 'company']);
  if (v) return v;
  const m = text.match(/\b(?:from|at)\s+([A-Z][A-Za-z0-9&'.-]+(?:\s+[A-Z][A-Za-z0-9&'.-]+){0,3})/);
  return m ? m[1].replace(/[.,]$/, '') : '';
}

function date(text) {
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const m = text.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(20\d{2})\b/i);
  if (m) {
    const mon = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase().slice(0, 3)) / 3 + 1;
    return `${m[3]}-${String(mon).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  }
  return '';
}

// "Need a new webcam, $340, for customer calls" gives the purpose "customer calls".
function purposeFromProse(text) {
  const m = text.match(/\b(?:for|to support|needed for|so (?:that )?(?:I|we) can)\s+((?:the |our |my |a |an )?[a-z][a-z0-9'’ &/-]{5,80})/i);
  if (!m) return '';
  const p = m[1].trim().replace(/[ ,]+$/, '');
  if (/^(approval|reimbursement|payment|review|the amount|a total)\b/i.test(p)) return '';
  return p;
}

/**
 * @param {object} issue Jira REST issue ({key, fields:{summary, description, attachment, reporter, created, labels}})
 * @param {Array} matrix approval matrix rows from policy.js
 */
export function extractRequest(issue, matrix = []) {
  const f = issue.fields || {};
  const description = typeof f.description === 'string' ? f.description : adfToText(f.description);
  // Form fields (Amount, Category, Vendor...) come first, so they win over the description.
  const structured = issue.structured || { text: '', used: [] };
  const text = `${f.summary || ''}\n${structured.text ? `${structured.text}\n` : ''}${description}`;
  const attachments = (f.attachment || []).map((a) => ({ filename: a.filename, mimeType: a.mimeType, size: a.size }));
  const receiptFiles = attachments.filter((a) => /receipt|invoice|bill|\.pdf$|image\//i.test(`${a.filename} ${a.mimeType}`));
  const justification = field(text, ['business purpose', 'purpose', 'justification', 'reason', 'business reason', 'why']) || purposeFromProse(text);
  const amt = money(text);
  // Purchase requests (approval before buying) don't have receipts yet; reimbursements must.
  const purchaseWords = /\b(renew(?:al)?|purchase request|request to (?:buy|purchase)|(?:need|want|would like) (?:to (?:buy|purchase|order|get)|a|an|new)|please (?:buy|order|approve)|buy|approval to|pre-?approval|quote|subscribe|upgrade|order|retainer|purchase order|PO)\b/i;
  const reimburseWords = /\b(reimburse\w*|expense claim|claim|paid|spent|bought|purchased|receipt)\b/i;
  const kind = reimburseWords.test(text) || receiptFiles.length ? 'reimbursement' : purchaseWords.test(text) ? 'purchase' : 'reimbursement';
  return {
    kind,
    issueKey: issue.key,
    summary: f.summary || '',
    reporter: f.reporter ? { accountId: f.reporter.accountId, displayName: f.reporter.displayName } : null,
    created: f.created || '',
    amount: amt ? amt.value : null,
    currency: amt ? amt.currency : null,
    amountText: amt ? amt.raw : '',
    category: detectCategory(text, matrix),
    vendor: vendor(text),
    expenseDate: date(text),
    costCenter: field(text, ['cost cent(?:er|re)', 'department', 'budget code', 'gl code']),
    // A longer description usually explains the spend; the check marks this for the approver to confirm.
    justification: justification || (description.trim().split(/\s+/).length >= 12 ? '(described in request)' : ''),
    hasReceipt: receiptFiles.length > 0 || /receipt attached|invoice attached/i.test(text),
    receiptFiles: receiptFiles.map((a) => a.filename),
    labels: f.labels || [],
    fieldsUsed: structured.used,
    text,
  };
}
