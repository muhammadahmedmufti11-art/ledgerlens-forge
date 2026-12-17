// Text helpers shared by the policy parser, retriever and extractor.
// Pure functions only: no Forge imports, so they run under plain Node tests.

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&ndash;': '-',
  '&mdash;': '-',
  '&rsquo;': "'",
  '&lsquo;': "'",
  '&ldquo;': '"',
  '&rdquo;': '"',
  '&hellip;': '...',
  '&pound;': '£',
  '&euro;': '€',
};

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&[a-z]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
}

/** Strip Confluence storage-format / HTML tags and collapse whitespace. */
export function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<ac:parameter[\s\S]*?<\/ac:parameter>/gi, ' ')
      .replace(/<ac:plain-text-body[\s\S]*?<\/ac:plain-text-body>/gi, ' ')
      .replace(/<(br|\/p|\/li|\/h[1-6]|\/tr|\/td|\/th)[^>]*>/gi, ' $& ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Flatten Atlassian Document Format (Jira descriptions/comments) to plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  const { type, text, content, attrs } = node;
  if (type === 'text') return text || '';
  if (type === 'hardBreak') return '\n';
  if (type === 'mention') return attrs?.text || '';
  if (type === 'emoji') return attrs?.text || '';
  if (type === 'inlineCard' || type === 'blockCard') return attrs?.url || '';
  const inner = adfToText(content || []);
  const blockTypes = new Set([
    'paragraph', 'heading', 'listItem', 'tableRow', 'codeBlock', 'blockquote', 'panel', 'rule',
  ]);
  if (type === 'tableCell' || type === 'tableHeader') return inner + ' | ';
  return blockTypes.has(type) ? inner + '\n' : inner;
}

const STOP = new Set(
  ('a an and are as at be by can do does for from has have how i if in is it its may must of on or our ' +
    'should that the their this to under we what when which who will with within without you your per any ' +
    'all not no than then there these they be been being was were')
    .split(' ')
);

/** Lowercase word tokens with a light suffix stemmer (good enough for policy prose). */
export function tokenize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9$£€.\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[-.]+|[-.]+$/g, ''))
    .filter((w) => w && !STOP.has(w))
    .map(stem);
}

export function stem(w) {
  if (w.length <= 4 || /\d/.test(w)) return w;
  return w
    .replace(/(ies)$/, 'y')
    .replace(/(sses)$/, 'ss')
    .replace(/([^s])s$/, '$1')
    .replace(/(ing|ed)$/, '')
    .replace(/(ment|ness|tion|sion)$/, '');
}

export function slug(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function truncate(s, n) {
  s = String(s || '');
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…';
}
