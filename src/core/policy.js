// Turns Confluence policy pages (storage format) into:
//   1. clause chunks, each tied to a page, heading and URL anchor, for retrieval and citation;
//   2. an approval matrix (rows of category / limit / approver / receipt threshold) for rule checks.
import { htmlToText, decodeEntities, slug } from './text.js';

/**
 * @param {{id:string,title:string,url?:string,body:string}} page storage-format body
 * @returns {Array<{id:string,pageId:string,pageTitle:string,heading:string,text:string,url:string}>}
 */
export function chunkPolicyPage(page) {
  const html = String(page.body || '');
  // Split on h1-h4 boundaries, keeping the heading text with its section.
  const parts = html.split(/(?=<h[1-4][^>]*>)/i);
  const chunks = [];
  let idx = 0;
  for (const part of parts) {
    const hm = part.match(/^<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    const heading = hm ? htmlToText(hm[1]) : page.title;
    const bodyHtml = hm ? part.slice(hm[0].length) : part;
    // Tables are summarised as text rows so the clause text still mentions the limits.
    const text = htmlToText(bodyHtml);
    if (!text) continue;
    // Long sections are split into ~120-word windows so citations stay precise.
    const words = text.split(' ');
    for (let start = 0; start < words.length; start += 110) {
      const piece = words.slice(start, start + 130).join(' ');
      chunks.push({
        id: `${page.id}#${idx++}`,
        pageId: String(page.id),
        pageTitle: page.title,
        heading,
        text: piece,
        url: page.url ? `${page.url}#${anchorFor(heading)}` : '',
      });
      if (start + 130 >= words.length) break;
    }
  }
  return chunks;
}

// Confluence Cloud heading anchors are the heading text with spaces turned into hyphens
// ("Training and conferences" -> #Training-and-conferences). If a site uses another style,
// the link still opens the right page.
export function anchorFor(heading) {
  return encodeURIComponent(String(heading).trim().replace(/\s+/g, '-'));
}

const MONEY = /(?:(USD|EUR|GBP|PKR|\$|€|£)\s*)?(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k|K)?(?:\s*(USD|EUR|GBP|PKR))?/;

export function parseMoney(s) {
  if (s == null) return null;
  const str = String(s);
  if (/no\s*limit|unlimited|n\/a/i.test(str)) return Infinity;
  const m = str.match(MONEY);
  if (!m) return null;
  let v = Number(m[2].replace(/[,\s]/g, '') + (m[3] ? '.' + m[3] : ''));
  if (m[4]) v *= 1000;
  return Number.isFinite(v) ? v : null;
}

/**
 * Finds the first table whose header row names a category column and an amount/limit column.
 * Expected columns (any order, case-insensitive, extra columns ignored):
 *   Category | Auto-approve up to | Approver | Max (hard limit) | Receipt required over | Notes
 */
export function parseApprovalMatrix(page) {
  const html = String(page.body || '');
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  for (const t of tables) {
    const rows = (t.match(/<tr[\s\S]*?<\/tr>/gi) || []).map((r) =>
      (r.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((c) => htmlToText(c.replace(/^<t[hd][^>]*>|<\/t[hd]>$/gi, '')))
    );
    if (rows.length < 2) continue;
    const header = rows[0].map((h) => h.toLowerCase());
    const col = (re) => header.findIndex((h) => re.test(h));
    const cCat = col(/categor|type|expense/);
    const cAuto = col(/auto|self|without approval|manager|up to/);
    const cApprover = header.findIndex((h, i) => i !== cAuto && /approver|approved by|sign[- ]?off/.test(h));
    const cMax = col(/max|hard limit|cap|ceiling/);
    const cReceipt = col(/receipt/);
    const cNotes = col(/note|condition|rule/);
    if (cCat < 0 || (cAuto < 0 && cMax < 0)) continue;
    const out = [];
    for (const r of rows.slice(1)) {
      const category = (r[cCat] || '').trim();
      if (!category) continue;
      out.push({
        category,
        key: slug(category),
        autoApproveUpTo: cAuto >= 0 ? parseMoney(r[cAuto]) : null,
        approver: cApprover >= 0 ? (r[cApprover] || '').trim() : '',
        hardLimit: cMax >= 0 ? parseMoney(r[cMax]) : null,
        receiptOver: cReceipt >= 0 ? parseMoney(r[cReceipt]) : null,
        notes: cNotes >= 0 ? (r[cNotes] || '').trim() : '',
        source: { pageId: String(page.id), pageTitle: page.title, url: page.url || '' },
      });
    }
    if (out.length) return out;
  }
  return [];
}

/** Escalation tiers: "Amounts above X go to Y" sentences anywhere in the policy. */
export function parseEscalations(pages) {
  const out = [];
  for (const p of pages) {
    const text = htmlToText(p.body);
    const re = /(?:above|over|exceed(?:s|ing)?|more than)\s+((?:USD|EUR|GBP|\$|€|£)?\s*[\d,.]+\s*[kK]?)[^.]{0,80}?(?:requires?|needs?|go(?:es)? to|must be approved by|escalat\w* to)\s+(?:approval (?:from|by) )?(?:the )?([A-Z][A-Za-z&/ ]{2,40}?)(?=[.,;(]|\s+(?:before|within|in writing)\b|$)/g;
    let m;
    while ((m = re.exec(text))) {
      const amount = parseMoney(m[1]);
      if (amount != null && Number.isFinite(amount)) {
        out.push({ threshold: amount, approver: m[2].trim(), sentence: m[0].trim(), source: { pageId: String(p.id), pageTitle: p.title, url: p.url || '' } });
      }
    }
  }
  return out.sort((a, b) => a.threshold - b.threshold);
}

/**
 * Build the in-memory policy index from a list of pages.
 * The page whose title mentions "matrix" (or the first page with a usable table) supplies the matrix.
 */
export function buildPolicyIndex(pages) {
  const clean = pages.filter((p) => p && p.body);
  const chunks = clean.flatMap(chunkPolicyPage);
  const ordered = [...clean].sort((a, b) => Number(/matrix/i.test(b.title)) - Number(/matrix/i.test(a.title)));
  let matrix = [];
  for (const p of ordered) {
    matrix = parseApprovalMatrix(p);
    if (matrix.length) break;
  }
  return {
    pages: clean.map((p) => ({ id: String(p.id), title: decodeEntities(p.title), url: p.url || '', version: p.version ?? null, updated: p.updated ?? null })),
    chunks,
    matrix,
    escalations: parseEscalations(clean),
    rates: parseExchangeRates(clean),
    conflicts: findPolicyConflicts(chunks, matrix),
    annualCaps: findAnnualCaps(chunks, matrix),
    exceptionApprover: findExceptionApprover(chunks),
  };
}

// A cap stated in prose: "covered up to USD 2,000", "may not exceed USD 100", "capped at USD 500".
const CAP_PHRASE = /(?:up to|not exceed|no more than|capped at|maximum of|limited to)\s+((?:USD|EUR|GBP|\$|€|£)\s*[\d,]+(?:\.\d+)?\s*[kK]?)(\s*per\s+\w+(?:\s+per\s+\w+)?)?/gi;

/**
 * Finds prose clauses that state a different limit for a category than the approval matrix.
 * Per-person and per-night limits are a different kind of limit, so they are left alone.
 * @returns {Array<{category:string,key:string,proseAmount:number,matrixAmount:number,matrixField:string,
 *   prose:{pageTitle:string,heading:string,url:string,sentence:string}, matrix:{pageTitle:string,url:string}}>}
 */
export function findPolicyConflicts(chunks, matrix) {
  const out = [];
  if (!matrix?.length) return out;
  const matrixPage = matrix[0].source.pageId;
  for (const row of matrix) {
    const word = row.category.toLowerCase().replace(/s$/, '');
    const known = [row.autoApproveUpTo, row.hardLimit].filter((v) => v != null && Number.isFinite(v));
    if (!known.length) continue;
    for (const c of chunks) {
      if (c.pageId === matrixPage) continue;
      if (!c.heading.toLowerCase().includes(word)) continue;
      CAP_PHRASE.lastIndex = 0;
      let m;
      while ((m = CAP_PHRASE.exec(c.text))) {
        const unit = (m[2] || '').toLowerCase();
        if (/per (person|night|head|guest|attendee|day)/.test(unit)) continue;
        const amount = parseMoney(m[1]);
        if (amount == null || known.includes(amount)) continue;
        const sentence = (c.text.split(/(?<=\.)\s+/).find((x) => x.includes(m[0])) || m[0]).trim();
        if (out.some((o) => o.key === row.key && o.proseAmount === amount)) continue;
        out.push({
          category: row.category,
          key: row.key,
          proseAmount: amount,
          proseUnit: unit.trim(),
          matrixAmount: row.hardLimit ?? row.autoApproveUpTo,
          matrixField: row.hardLimit != null ? 'maximum' : 'line-manager limit',
          prose: { pageTitle: c.pageTitle, heading: c.heading, url: c.url, sentence },
          matrix: { pageTitle: row.source.pageTitle, url: row.source.url },
        });
      }
    }
  }
  return out;
}

/**
 * Yearly allowances stated in prose for a matrix category ("covered up to USD 2,000 per year").
 * A per-request cap can't see these, so they are checked against the requester's year to date.
 * @returns {Record<string, {amount:number, sentence:string, pageTitle:string, heading:string, url:string}>}
 */
export function findAnnualCaps(chunks, matrix) {
  const out = {};
  for (const row of matrix || []) {
    const word = row.category.toLowerCase().replace(/s$/, '');
    for (const c of chunks) {
      if (!c.heading.toLowerCase().includes(word)) continue;
      CAP_PHRASE.lastIndex = 0;
      let m;
      while ((m = CAP_PHRASE.exec(c.text))) {
        const unit = (m[2] || '').toLowerCase();
        if (!/per (year|annum)/.test(unit) || /per (recipient|person|head)/.test(unit)) continue;
        const amount = parseMoney(m[1]);
        if (amount == null || out[row.key]) continue;
        const sentence = (c.text.split(/(?<=\.)\s+/).find((x) => x.includes(m[0])) || m[0]).trim();
        out[row.key] = { amount, sentence, appliesTo: allowanceSubjects(sentence), pageTitle: c.pageTitle, heading: c.heading, url: c.url };
      }
    }
  }
  return out;
}

const GENERIC = new Set(['equipment', 'item', 'items', 'expense', 'expenses', 'cost', 'costs', 'spend', 'purchase', 'purchases', 'the', 'a', 'an', 'all', 'any', 'and', 'or', 'of', 'for', 'relevant', 'employee', 'employees']);

/**
 * What a yearly allowance covers, from the start of its sentence: "Home office equipment is
 * reimbursed up to..." covers home office items only; "Courses, certifications and conference
 * tickets ... are covered up to..." covers each of those. Each entry is a list of words that must
 * all appear in a request for the allowance to apply to it.
 */
export function allowanceSubjects(sentence) {
  const subject = String(sentence).split(/\b(?:is|are|may|will|can)\b/i)[0];
  return subject
    .split(/,|\band\b|\bor\b/i)
    .map((item) =>
      item
        .toLowerCase()
        .replace(/[^a-z\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !GENERIC.has(w) && !/^(relevant|employee|role)/.test(w))
        .map((w) => w.replace(/(ies)$/, 'y').replace(/s$/, ''))
    )
    .filter((words) => words.length && words.length <= 3);
}

/** True when a yearly allowance's subject is named in the request text. */
export function allowanceApplies(cap, text) {
  if (!cap?.appliesTo?.length) return true;
  const t = String(text || '').toLowerCase();
  return cap.appliesTo.some((words) => words.every((w) => t.includes(w)));
}

/** Who approves exceptions to a cap, as the policy names them ("a written exception approved by the Finance Controller"). */
export function findExceptionApprover(chunks) {
  for (const c of chunks || []) {
    const m = c.text.match(/exception[^.]{0,60}?approved by (?:the )?([A-Z][A-Za-z&/ ]{2,40}?)(?=[.,;(]|\s+(?:before|within|in writing)\b|$)/);
    if (m) return { role: m[1].trim(), pageTitle: c.pageTitle, heading: c.heading, url: c.url, sentence: m[0] };
  }
  return null;
}

/**
 * Reads an exchange-rate table ("Currency | Rate to USD") from any policy page.
 * @returns {Record<string, number>} e.g. { GBP: 1.27 } meaning 1 GBP = 1.27 in the policy currency
 */
export function parseExchangeRates(pages) {
  const rates = {};
  for (const page of pages) {
    const tables = String(page.body || '').match(/<table[\s\S]*?<\/table>/gi) || [];
    for (const t of tables) {
      const rows = (t.match(/<tr[\s\S]*?<\/tr>/gi) || []).map((r) =>
        (r.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map((c) => htmlToText(c.replace(/^<t[hd][^>]*>|<\/t[hd]>$/gi, '')).trim())
      );
      if (rows.length < 2) continue;
      const header = rows[0].map((h) => h.toLowerCase());
      const cCur = header.findIndex((h) => /currency/.test(h));
      const cRate = header.findIndex((h, i) => i !== cCur && /rate|value|equals|in usd/.test(h));
      if (cCur < 0 || cRate < 0) continue;
      for (const r of rows.slice(1)) {
        const code = ((r[cCur] || '').toUpperCase().match(/\b[A-Z]{3}\b/) || [])[0];
        const rate = parseFloat(String(r[cRate] || '').replace(/[^0-9.]/g, ''));
        if (code && rate > 0) rates[code] = rate;
      }
    }
  }
  return rates;
}
