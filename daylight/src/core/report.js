// The Jira comment Daylight posts: verdict, what needs fixing, and a per-person table.
import { formatMoney as $ } from './statelaw.js';

const t = (text, marks) => ({ type: 'text', text: String(text), ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content: content.filter(Boolean) });
const cell = (txt, header = false) => ({ type: header ? 'tableHeader' : 'tableCell', content: [p(t(txt || ' ', header ? [{ type: 'strong' }] : undefined))] });
const PANEL = { block: 'error', review: 'warning', clear: 'success' };
const STATUS = { block: 'Blocked', review: 'Review', info: 'Note', pass: 'OK' };

export function commentAdf(result) {
  const content = [];
  content.push({
    type: 'panel',
    attrs: { panelType: PANEL[result.verdictKey] || 'info' },
    content: [p(t(`Daylight: ${result.verdict}`, [{ type: 'strong' }]), t(` · ${result.hcpName || 'meal'} · $${$(result.total)} · ${result.date} · program year ${result.programYear}`))],
  });
  const issues = result.checks.filter((c) => c.status === 'block' || c.status === 'review');
  if (issues.length) {
    content.push({
      type: 'bulletList',
      content: issues.slice(0, 12).map((c) => ({
        type: 'listItem',
        content: [p(t(`${STATUS[c.status]} · ${c.area}: `, [{ type: 'strong' }]), t(c.text), c.citation ? t(` (${c.citation})`, [{ type: 'em' }]) : null)],
      })),
    });
  }
  if (result.roster) {
    content.push(p(t('Per person', [{ type: 'strong' }])));
    content.push({
      type: 'table',
      attrs: { isNumberColumnEnabled: false, layout: 'default' },
      content: [
        { type: 'tableRow', content: ['Who', 'State', 'Share', 'CMS Open Payments', 'Result'].map((h) => cell(h, true)) },
        ...result.roster.map((r) => ({
          type: 'tableRow',
          content: [cell(r.name), cell(r.states.join(', ') || '-'), cell(`$${$(r.share)}`), cell(r.federal || '-'), cell(STATUS[r.worst] + (r.worst === 'block' ? `: ${(r.notes.find((n) => n.status === 'block') || {}).text || ''}` : ''))],
        })),
      ],
    });
  }
  if (result.verdictKey === 'block') content.push(p(t('This request cannot move on until the check passes. Edit it and Daylight checks it again.')));
  if (result.verdictKey === 'review') content.push(p(t('Someone in Compliance, not the person who raised this request, signs off by adding the label '), t('compliance-approved', [{ type: 'code' }]), t('. Until then this request cannot move on, and if the request changes afterwards Compliance must add the label again.')));
  content.push(p(t('Checked against the federal Sunshine Act, state law and your HCP policy. A decision aid, not legal advice.', [{ type: 'em' }])));
  return { type: 'doc', version: 1, content };
}
