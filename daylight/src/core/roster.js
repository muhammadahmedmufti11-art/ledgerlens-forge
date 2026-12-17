// Sign-in sheet CSV (name, NPI, role) to the Attendees lines the extractor reads.

export function csvToRoster(csv) {
  const rows = String(csv || '').split(/\r?\n/).map((r) => r.split(',').map((c) => c.replace(/^"|"$/g, '').trim())).filter((r) => r.some(Boolean));
  if (!rows.length) return '';
  const head = rows[0].map((h) => h.toLowerCase());
  const hasHead = head.some((h) => /name|npi/.test(h));
  const iName = hasHead ? head.findIndex((h) => /name/.test(h)) : 0;
  const iNpi = hasHead ? head.findIndex((h) => /npi/.test(h)) : 1;
  const iRole = hasHead ? head.findIndex((h) => /role|credential|title|type/.test(h)) : 2;
  return (hasHead ? rows.slice(1) : rows)
    .map((r) => [r[iName], iRole >= 0 && r[iRole] ? r[iRole] : '', iNpi >= 0 && r[iNpi] ? `NPI ${r[iNpi]}` : ''].filter(Boolean).join(', '))
    .join('\n');
}
