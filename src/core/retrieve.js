// BM25 retrieval over policy clause chunks, with heading boost and query expansion
// for finance vocabulary. Small enough to run inside a Forge function on every call.
import { tokenize, truncate } from './text.js';

const SYNONYMS = {
  meal: ['food', 'dinner', 'lunch', 'breakfast', 'entertain', 'restaurant'],
  travel: ['flight', 'airfare', 'hotel', 'lodg', 'mileage', 'taxi', 'uber', 'train', 'trip'],
  software: ['saa', 'subscription', 'licen', 'tool', 'app'],
  hardware: ['laptop', 'equipment', 'monitor', 'device', 'computer'],
  vendor: ['supplier', 'contractor', 'purchase order', 'po'],
  receipt: ['invoice', 'proof', 'documentat'],
  approval: ['approver', 'approve', 'sign-off', 'authoris', 'authoriz'],
  gift: ['present', 'gratuity', 'hospitality'],
  training: ['course', 'conference', 'certificat', 'learning', 'education'],
  reimburse: ['refund', 'pay back', 'claim', 'expense'],
};

function expand(tokens) {
  const out = new Set(tokens);
  for (const t of tokens) {
    for (const [k, vs] of Object.entries(SYNONYMS)) {
      const all = [k, ...vs];
      if (all.some((v) => t.startsWith(v) || v.startsWith(t))) all.forEach((v) => tokenize(v).forEach((x) => out.add(x)));
    }
  }
  return [...out];
}

export function createRetriever(chunks, { k1 = 1.4, b = 0.75 } = {}) {
  const docs = chunks.map((c) => {
    const body = tokenize(c.text);
    const head = tokenize(c.heading + ' ' + c.pageTitle);
    const tf = new Map();
    for (const t of body) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of head) tf.set(t, (tf.get(t) || 0) + 2); // headings count double
    return { chunk: c, tf, len: body.length + head.length * 2 };
  });
  const N = docs.length || 1;
  const avg = docs.reduce((s, d) => s + d.len, 0) / N || 1;
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));

  return {
    size: docs.length,
    search(query, { k = 4, minScore = 0.5 } = {}) {
      const q = expand(tokenize(query));
      if (!q.length) return [];
      const scored = docs.map((d) => {
        let s = 0;
        for (const t of q) {
          const f = d.tf.get(t);
          if (!f) continue;
          s += idf(t) * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avg)));
        }
        return { d, s };
      });
      return scored
        .filter((x) => x.s >= minScore)
        .sort((a, b2) => b2.s - a.s)
        .slice(0, k)
        .map(({ d, s }) => ({ ...d.chunk, score: Math.round(s * 100) / 100 }));
    },
  };
}

/** Compact, citation-ready rendering of hits for the Rovo agent. */
export function formatCitations(hits, maxChars = 600) {
  return hits.map((h, i) => ({
    ref: `[${i + 1}]`,
    page: h.pageTitle,
    section: h.heading,
    url: h.url,
    excerpt: truncate(h.text, maxChars),
    score: h.score,
  }));
}

/**
 * "Page › Section" with no level repeated: "Approval Matrix › Approval matrix › Training"
 * reads "Approval Matrix › Training". Adjacent levels that match without regard to capitals,
 * and a section that only repeats the page title, are dropped.
 */
export function breadcrumb(page, section) {
  const parts = [page, ...String(section || '').split('›')].map((s) => String(s || '').trim()).filter(Boolean);
  return parts.filter((s, i) => i === 0 || s.toLowerCase() !== parts[i - 1].toLowerCase()).join(' › ');
}
