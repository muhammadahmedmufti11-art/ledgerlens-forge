// CMS Open Payments reporting thresholds (42 CFR 403.904(i)(1)), published each year by CMS.
// A payment below the small-payment threshold is excluded from reporting UNLESS the total paid
// to that covered recipient in the program year reaches the aggregate threshold. When it does,
// every small payment from that year becomes reportable, including ones made months earlier.
export const CMS_THRESHOLDS = {
  2025: { small: 13.46, aggregate: 134.54 },
  2026: { small: 13.82, aggregate: 138.13 },
  2027: { small: 14.31, aggregate: 143.01 },
};

export function thresholdsFor(programYear) {
  const y = Number(programYear);
  if (CMS_THRESHOLDS[y]) return { year: y, ...CMS_THRESHOLDS[y], published: true };
  // Unknown year: use the nearest published year and say so, rather than guess a number.
  const years = Object.keys(CMS_THRESHOLDS).map(Number).sort((a, b) => a - b);
  const near = y > years[years.length - 1] ? years[years.length - 1] : years[0];
  return { year: y, ...CMS_THRESHOLDS[near], published: false, basedOn: near };
}

/** Program year of a payment date (calendar year). */
export function programYearOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  return Number.isNaN(d.getTime()) ? new Date().getUTCFullYear() : d.getUTCFullYear();
}

/**
 * The yearly Open Payments cycle for data collected in programYear.
 * Collection Jan 1 - Dec 31; submission Feb 1 - Mar 31 of the next year;
 * recipient review and dispute Apr 1 - May 15; correction May 16 - May 30; publication by Jun 30.
 */
export function cycleFor(programYear) {
  const y = Number(programYear);
  const n = y + 1;
  const d = (yy, m, dd) => `${yy}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return {
    programYear: y,
    collection: { start: d(y, 1, 1), end: d(y, 12, 31) },
    submission: { start: d(n, 2, 1), end: d(n, 3, 31) },
    review: { start: d(n, 4, 1), end: d(n, 5, 15) },
    correction: { start: d(n, 5, 16), end: d(n, 5, 30) },
    publication: { by: d(n, 6, 30) },
  };
}

/** Which phase of programYear's cycle `today` falls in, and days left in it. */
export function phaseOn(programYear, today = new Date()) {
  const c = cycleFor(programYear);
  const t = (today instanceof Date ? today : new Date(today)).toISOString().slice(0, 10);
  const order = [
    ['collection', c.collection],
    ['submission', c.submission],
    ['review', c.review],
    ['correction', c.correction],
  ];
  for (const [name, w] of order) {
    if (t >= w.start && t <= w.end) {
      const left = Math.round((Date.parse(w.end) - Date.parse(t)) / 86400000);
      return { phase: name, ends: w.end, daysLeft: left };
    }
  }
  if (t < c.collection.start) return { phase: 'not-started', ends: c.collection.start, daysLeft: null };
  if (t <= c.publication.by) return { phase: 'awaiting-publication', ends: c.publication.by, daysLeft: null };
  return { phase: 'published', ends: c.publication.by, daysLeft: null };
}
