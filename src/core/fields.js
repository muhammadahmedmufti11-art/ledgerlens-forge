// Structured request fields. Many teams raise spend requests through a Jira or JSM form with
// Amount, Currency, Category and Vendor fields. Those fields are found by name, so no setup is
// needed, and their values win over anything parsed from the description.

export const FIELD_ROLES = [
  ['amount', /^(amount|total|total amount|cost|price|expense amount|request amount|amount requested)$/i],
  ['currency', /^(currency|currency code)$/i],
  ['category', /^(category|expense category|spend category|expense type|type of expense|request category)$/i],
  ['vendor', /^(vendor|supplier|merchant|payee|vendor name)$/i],
  ['purpose', /^(business purpose|purpose|justification|business justification|reason)$/i],
  ['date', /^(expense date|date of expense|purchase date|transaction date)$/i],
  ['costCenter', /^(cost cent(?:er|re)|department|budget code|gl code)$/i],
];

const LABEL = { amount: 'Amount', currency: 'Currency', category: 'Category', vendor: 'Vendor', purpose: 'Business purpose', date: 'Expense date', costCenter: 'Cost centre' };

/** Picks the custom fields whose names say what they hold. @param {Array<{id,name,custom?}>} list from GET /rest/api/3/field */
export function matchFieldRoles(list) {
  const out = [];
  for (const f of list || []) {
    if (!f?.id || !f.name || (f.custom === false && !/^customfield_/.test(f.id))) continue;
    const role = FIELD_ROLES.find(([, re]) => re.test(f.name.trim()));
    if (role && !out.some((o) => o.role === role[0])) out.push({ id: f.id, name: f.name.trim(), role: role[0] });
  }
  return out;
}

/** A Jira field value as plain text: numbers, strings, select options, users, dates. */
export function valueText(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map(valueText).filter(Boolean).join(', ');
  if (typeof v === 'object') return valueText(v.value ?? v.name ?? v.displayName ?? v.key ?? '');
  return '';
}

/**
 * The structured facts of one issue, as "Label: value" lines the request parser reads first.
 * @returns {{text:string, used:string[]}} used = the field names that had a value
 */
export function structuredText(fields, roles) {
  const vals = {};
  const used = [];
  for (const r of roles || []) {
    const t = valueText(fields?.[r.id]);
    if (!t) continue;
    vals[r.role] = t;
    used.push(r.name);
  }
  const lines = [];
  if (vals.amount) {
    const cur = (vals.currency || '').toUpperCase().match(/\b[A-Z]{3}\b/)?.[0];
    const plain = /^[\d,]+(?:\.\d+)?$/.test(vals.amount);
    lines.push(`${LABEL.amount}: ${plain ? `${cur || 'USD'} ${vals.amount}` : vals.amount}`);
  }
  for (const k of ['category', 'vendor', 'purpose', 'date', 'costCenter']) if (vals[k]) lines.push(`${LABEL[k]}: ${vals[k].slice(0, 80)}`);
  return { text: lines.join('\n'), used };
}
