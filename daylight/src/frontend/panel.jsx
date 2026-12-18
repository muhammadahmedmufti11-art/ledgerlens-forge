// Sunshine check: the issue panel. Verdict, what to fix, each person at the table under their own
// state's law, the clinician's running total against the CMS threshold, and the line the doctor
// will see in the public Open Payments database.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const VERDICT_LOOK = {
  block: { appearance: 'removed', message: 'error', title: 'Do not pay this as planned' },
  review: { appearance: 'moved', message: 'warning', title: 'Compliance must sign off first' },
  clear: { appearance: 'success', message: 'success', title: 'Clear to proceed' },
};
const STATUS_LOOK = { block: 'removed', review: 'moved', info: 'new', pass: 'success' };
const STATUS_WORD = { block: 'Blocked', review: 'Review', info: 'Note', pass: 'Clear' };

const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const badge = xcss({ minWidth: '64px' });
const card = xcss({ padding: 'space.150', borderRadius: 'radius.medium', backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' });

function Finding({ c }) {
  return (
    <Inline space="space.100" alignBlock="start">
      <Box xcss={badge}>
        <Lozenge appearance={STATUS_LOOK[c.status]}>{STATUS_WORD[c.status]}</Lozenge>
      </Box>
      <Stack space="space.025">
        <Text>
          <Strong>{c.area}.</Strong> {c.text}
        </Text>
        {c.citation && (
          <Text size="small" color="color.text.subtlest">
            {c.url ? <Link href={c.url} openNewTab>{c.citation}</Link> : c.citation}
          </Text>
        )}
      </Stack>
    </Inline>
  );
}

function Roster({ rows }) {
  const head = {
    cells: [
      { key: 'who', content: 'At the table', width: 28 },
      { key: 'st', content: 'State law', width: 14 },
      { key: 'share', content: 'Share', width: 12 },
      { key: 'cms', content: 'CMS Open Payments', width: 30 },
      { key: 'res', content: 'Result', width: 16 },
    ],
  };
  return (
    <DynamicTable
      head={head}
      rows={rows.map((x, i) => ({
        key: `r${i}`,
        cells: [
          { key: 'who', content: <Stack space="space.0"><Text>{x.name}</Text><Text size="small" color="color.text.subtlest">{x.npi ? `NPI ${x.npi}` : 'No NPI'}{x.type ? ` · ${x.type}` : ''}</Text></Stack> },
          { key: 'st', content: x.states?.length ? <TagGroup>{x.states.map((s) => <Tag key={s} text={s} />)}</TagGroup> : <Text color="color.text.subtlest">{x.npi ? "No state on file" : "Unknown"}</Text> },
          { key: 'share', content: usd(x.share) },
          { key: 'cms', content: <Text size="small">{x.federal}</Text> },
          { key: 'res', content: <Lozenge appearance={STATUS_LOOK[x.worst]}>{STATUS_WORD[x.worst]}</Lozenge> },
        ],
      }))}
    />
  );
}

function Threshold({ ledger, result }) {
  if (!ledger) return null;
  const th = ledger.thresholds;
  const planned = result.payments.filter((p) => p.npi === result.npi).reduce((a, p) => a + p.amount, 0);
  const after = ledger.total + planned;
  const pct = Math.min(1, after / th.aggregate);
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Text>
          <Strong>{result.hcpName}</Strong> this year: {usd(ledger.total)} recorded, {usd(after)} with this request.
        </Text>
        <ProgressBar value={pct} appearance={after >= th.aggregate ? 'default' : 'success'} ariaLabel="Share of the CMS aggregate threshold" />
        <Text size="small" color="color.text.subtlest">
          CMS program year {ledger.programYear}: payments under {usd(th.small)} are reportable once the year's total passes {usd(th.aggregate)}.
          {after >= th.aggregate ? ' This clinician is past it, so every payment this year is reportable.' : ` ${usd(th.aggregate - after)} to go.`}
        </Text>
      </Stack>
    </Box>
  );
}

function PublicPreview({ result }) {
  const mine = result.payments.filter((p) => p.reportable && p.npi === result.npi);
  if (!mine.length) return null;
  return (
    <Stack space="space.100">
      <Heading size="xsmall">What {result.hcpName} will see in Open Payments</Heading>
      <Text size="small" color="color.text.subtle">CMS shows doctors these lines from April to May {result.programYear + 1} and publishes them on June 30.</Text>
      {mine.map((p) => (
        <Box key={p.id} xcss={card}>
          <Text>
            <Strong>{usd(p.amount)}</Strong> · {p.nature} · {p.form} · {p.date}
          </Text>
        </Box>
      ))}
    </Stack>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null);

  const load = async () => setData(await invoke('check'));
  useEffect(() => {
    load();
  }, []);

  const act = async (name, payload, done) => {
    setBusy(name);
    setNote(null);
    let r;
    try {
      r = await invoke(name, payload);
    } catch (e) {
      r = { ok: false, error: 'Daylight did not answer in time. Try again.' };
    }
    setBusy('');
    setNote(r.ok ? { kind: 'success', text: done } : { kind: 'error', text: r.error });
    if (r.ok) await load();
  };

  if (!data) return <Spinner label="Checking the NPI registry, state law and your HCP policy" />;
  if (!data.ok) return <SectionMessage appearance="error" title="Daylight could not check this request"><Text>{data.error}</Text></SectionMessage>;
  const r = data.result;

  if (!r.lines.length) {
    return (
      <SectionMessage appearance="information" title="No payment found in this request">
        <Stack space="space.150">
          <Text>Describe what is planned, who it is for (name and NPI), the date and the amounts. For a meal, add "Attendees:" with one person per line, or attach a sign-in sheet CSV.</Text>
          <Inline>
            <Button isDisabled={!!busy} onClick={() => act('example', {}, 'Example request added to the description.')}>
              {busy === 'example' ? 'Adding' : 'Fill in an example request'}
            </Button>
          </Inline>
          {note && <Text>{note.text}</Text>}
        </Stack>
      </SectionMessage>
    );
  }

  const look = VERDICT_LOOK[r.verdictKey];
  const open = r.checks.filter((c) => c.status === 'block' || c.status === 'review');
  const notes = r.checks.filter((c) => c.status === 'info');
  const passed = r.checks.filter((c) => c.status === 'pass').length;
  const status = r.recorded?.status;

  return (
    <Stack space="space.200">
      <SectionMessage appearance={look.message} title={`${r.verdict}: ${look.title}`}>
        <Text>
          {r.hcpName || 'No clinician named'}{r.npi ? ` (NPI ${r.npi})` : ''} · {usd(r.total)} · {r.date || 'no date'}
          {r.roster ? ` · ${r.roster.length} people at the table` : ''}
        </Text>
      </SectionMessage>

      {r.demoRegistry && (
        <Text size="small" color="color.text.subtlest">Demo data: the clinicians in this request are fictional test records, not real NPIs.</Text>
      )}
      {r.rosterFile && <Text size="small" color="color.text.subtle">Attendees read from the sign-in sheet {r.rosterFile}.</Text>}

      {open.length > 0 && (
        <Stack space="space.150">
          <Heading size="xsmall">Fix before paying</Heading>
          {open.map((c, i) => <Finding key={`o${i}`} c={c} />)}
        </Stack>
      )}

      {r.roster && (
        <Stack space="space.100">
          <Heading size="xsmall">Everyone at the table, under their own state's law</Heading>
          <Roster rows={r.roster} />
        </Stack>
      )}

      <Threshold ledger={data.ledger} result={r} />
      <PublicPreview result={r} />

      {notes.length > 0 && (
        <Stack space="space.100">
          <Heading size="xsmall">For the record</Heading>
          {notes.map((c, i) => <Finding key={`n${i}`} c={c} />)}
        </Stack>
      )}
      <Text size="small" color="color.text.subtlest">
        {passed} other checks passed. Rules as of the program year shown; a decision aid for Compliance, not legal advice.
        {r.policySource === 'sample' ? ' Using the built-in sample HCP policy: label your own Confluence policy page "hcp-policy" to use it.' : ''}
      </Text>

      {note && <SectionMessage appearance={note.kind}><Text>{note.text}</Text></SectionMessage>}
      <Stack space="space.100">
        <Text size="small" color="color.text.subtle">
          Ledger: {status ? `recorded as ${status}` : 'not recorded yet'}.
        </Text>
        <ButtonGroup>
          <Button appearance="primary" isDisabled={!!busy} onClick={() => act('post', {}, 'Review posted as a comment.')}>
            {busy === 'post' ? 'Posting' : 'Post review'}
          </Button>
          <Button isDisabled={!!busy || r.verdictKey === 'block'} onClick={() => act('record', { status: 'planned' }, 'Recorded as planned in the ledger.')}>
            Record as planned
          </Button>
          <Button isDisabled={!!busy || r.verdictKey === 'block'} onClick={() => act('record', { status: 'paid' }, 'Recorded as paid. It now counts toward the year.')}>
            Mark paid
          </Button>
          {status && status !== 'removed' && (
            <Button appearance="subtle" isDisabled={!!busy} onClick={() => act('record', { status: 'removed' }, 'Removed from the ledger.')}>
              Remove
            </Button>
          )}
        </ButtonGroup>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
