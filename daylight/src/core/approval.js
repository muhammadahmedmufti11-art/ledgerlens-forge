// Compliance sign-off on a request that needs review, with segregation of duties.
// The approval is the label "compliance-approved", but the label alone is not enough:
//  - it must have been added by someone other than the person who raised the request,
//  - if Compliance approvers are set in Daylight's settings, by one of them,
//  - and the request must not have changed (amounts, payment lines, recipients, date) since.
// No Forge imports here, so it runs in tests with fakes.
import { createHash } from 'node:crypto';

export const APPROVED_LABEL = 'compliance-approved';

const CONTENT_FIELDS = new Set(['summary', 'description', 'attachment']);
const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** What the approver signed off: who is paid, for what, how much, and when. */
export function requestFingerprint(r) {
  const who = (x) => (x?.npi ? String(x.npi) : `name:${String(x?.name || '').trim().toLowerCase()}`);
  const shape = {
    date: r?.date || null,
    total: Number(r?.total || 0),
    npi: r?.npi || null,
    lines: (r?.lines || []).map((l) => `${l.natureKey || ''}|${Number(l.amount || 0)}|${l.attendees || ''}|${l.hours || ''}`).sort(),
    payments: (r?.payments || []).map((p) => `${who(p)}|${p.natureKey || ''}|${Number(p.amount || 0)}`).sort(),
    people: (r?.roster || []).map(who).sort(),
  };
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 32);
}

const labelsOf = (s) => String(s || '').split(/\s+/).filter(Boolean);
const fieldOf = (item) => String(item?.fieldId || item?.field || '').toLowerCase();
const order = (a, b) => String(a.created).localeCompare(String(b.created)) || Number(a.id) - Number(b.id);

/** Every time the label was added, oldest first: { id, at, accountId, name }. */
export function labelAdds(histories, label = APPROVED_LABEL) {
  return [...(histories || [])]
    .sort(order)
    .filter((h) => (h.items || []).some((i) => fieldOf(i) === 'labels' && labelsOf(i.toString).includes(label) && !labelsOf(i.fromString).includes(label)))
    .map((h) => ({ id: String(h.id), at: h.created, accountId: h.author?.accountId || null, name: h.author?.displayName || 'someone' }));
}

/** True when the request's own content (summary, description, attachments) changed after the given change. */
export function contentChangedAfter(histories, add) {
  const after = [...(histories || [])].sort(order).filter((h) => order(h, { created: add.at, id: add.id }) > 0);
  return after.some((h) => (h.items || []).some((i) => CONTENT_FIELDS.has(fieldOf(i))));
}

/**
 * Decides whether the request's compliance approval stands.
 * @returns {Promise<{ok: true, by: string, capture: object|null} | {ok: false, reason: string, message: string}>}
 *   capture: the fingerprint to keep for this approval, when it is first seen.
 */
export async function checkApproval({ labels, reporterId, creatorId, histories, stored, settings, fingerprint, total, isInGroups }) {
  const amount = typeof total === 'number' ? ` (${usd(total)})` : '';
  if (!(labels || []).includes(APPROVED_LABEL))
    return { ok: false, reason: 'missing', message: `Daylight says this request needs compliance review${amount}. Someone in Compliance, not the person who raised it, signs off by adding the label "${APPROVED_LABEL}".` };

  const last = labelAdds(histories).pop();
  if (!last || !last.accountId)
    return { ok: false, reason: 'untraced', message: `Daylight cannot tell who added the "${APPROVED_LABEL}" label. Ask Compliance to remove the label and add it again.` };

  if ([reporterId, creatorId].filter(Boolean).includes(last.accountId))
    return { ok: false, reason: 'self', message: `The "${APPROVED_LABEL}" label was added by the person who raised this request, and nobody can approve their own request. Ask someone in Compliance to remove the label and add it again.` };

  const groups = (settings?.approverGroups || []).filter(Boolean);
  const accounts = (settings?.approverAccountIds || []).filter(Boolean);
  if (groups.length || accounts.length) {
    const allowed = accounts.includes(last.accountId) || (groups.length > 0 && (await isInGroups(last.accountId, groups)));
    if (!allowed)
      return { ok: false, reason: 'not-approver', message: `The "${APPROVED_LABEL}" label was added by ${last.name}, who is not a Compliance approver in Daylight's settings${groups.length ? ` (group ${groups.join(', ')})` : ''}. Ask a Compliance approver to remove the label and add it again.` };
  }

  const stale = { ok: false, reason: 'stale', message: `Approval no longer matches the request; ask Compliance to re-approve. The request changed after the "${APPROVED_LABEL}" label was added, so Compliance must remove the label and add it again.` };
  if (stored && stored.historyId === last.id) return stored.fingerprint === fingerprint ? { ok: true, by: last.accountId, capture: null } : stale;
  // First time Daylight sees this approval: it stands only if nothing in the request changed since.
  if (contentChangedAfter(histories, last)) return stale;
  return { ok: true, by: last.accountId, capture: { historyId: last.id, fingerprint, by: last.accountId, at: last.at } };
}

/**
 * The workflow validator's decision. Checks the request again as it stands now, so an edit made
 * after the last check cannot slip through. Fails closed: anything it cannot check is refused.
 * @param {object} args what Jira passes to the validator ({ issue: { key, id } })
 * @param {{checkIssue: Function, approvalFor: Function}} deps
 */
export async function validateBooking(args, { checkIssue, approvalFor }) {
  try {
    const key = args?.issue?.key || (args?.issue?.id ? String(args.issue.id) : '');
    if (!key) return { result: false, errorMessage: 'Daylight could not tell which request this is, so it cannot allow the move. Try again; if it keeps happening, ask your Jira admin.' };
    const r = await checkIssue(key);
    if (!r?.lines?.length) return { result: false, errorMessage: 'Daylight found no payment in this request. Describe what is planned, for whom and how much, then try again.' };
    const amount = typeof r.total === 'number' ? ` (${usd(r.total)})` : '';
    if (r.verdictKey === 'block')
      return { result: false, errorMessage: `Daylight has this request Blocked${amount}. Change the request until the Sunshine check passes; its comment lists what to fix.` };
    if (r.verdictKey === 'review') {
      const a = await approvalFor(key, r);
      if (!a.ok) return { result: false, errorMessage: a.message };
    }
    if (r.verdictKey !== 'review' && r.verdictKey !== 'clear') return { result: false, errorMessage: 'Daylight could not check this request just now. Try again in a minute.' };
    return { result: true };
  } catch (e) {
    console.error(e);
    // Fail closed: a compliance control that cannot check should not wave a payment through.
    return { result: false, errorMessage: 'Daylight could not check this request just now. Try again in a minute.' };
  }
}
