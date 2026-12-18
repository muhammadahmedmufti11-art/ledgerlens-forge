// Sunshine Desk: the compliance team's view of the program year. Where the CMS cycle stands,
// which clinicians are close to the aggregate threshold, which state laws are in play, every
// request Daylight has checked, and the Open Payments file for submission.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  ProgressTracker,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Textfield,
  Tag,
  TagGroup,
  Text,
  Toggle,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const VERDICT_LOOK = { block: 'removed', review: 'moved', clear: 'success' };
// Short words, so the badge fits a table column without being cut off.
const VERDICT_SHORT = { block: 'Blocked', review: 'Review', clear: 'Clear' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const day = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');

const stat = xcss({
  padding: 'space.200',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  flexGrow: 1,
  minWidth: '170px',
});
const pad = xcss({ paddingTop: 'space.200', width: '100%' });
const field = xcss({ minWidth: '260px' });

function Stat({ label, value, detail, tone }) {
  return (
    <Box xcss={stat}>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">{label}</Text>
        <Heading size="large" color={tone}>{value}</Heading>
        {detail && <Text size="small" color="color.text.subtlest">{detail}</Text>}
      </Stack>
    </Box>
  );
}

function Cycle({ d }) {
  const c = d.cycle;
  const order = ['collection', 'submission', 'review', 'correction', 'publication'];
  const now = order.indexOf(d.phase?.phase || 'publication');
  const labels = {
    collection: `${d.programYear}: collect`,
    submission: `Submit to CMS by ${day(c.submission.end)}`,
    review: `Doctors review to ${day(c.review.end)}`,
    correction: `Corrections to ${day(c.correction.end)}`,
    publication: `Public on ${day(c.publication.by)}`,
  };
  return (
    <ProgressTracker
      label="CMS Open Payments cycle"
      items={order.map((k, i) => ({
        id: k,
        label: labels[k],
        percentageComplete: i < now ? 100 : 0,
        status: i < now ? 'visited' : i === now ? 'current' : 'unvisited',
        noLink: true,
      }))}
    />
  );
}

function Overview({ d }) {
  const t = d.totals;
  const top = d.hcps.slice(0, 8);
  const max = Math.max(1, ...top.map((h) => h.total));
  const checked = t.blocked + t.review + t.clear;
  return (
    <Stack space="space.300">
      <Cycle d={d} />
      <Inline space="space.200" shouldWrap>
        <Stat label="Paid and planned this year" value={usd(t.paid)} detail={`${t.hcps} clinicians in the ledger`} />
        <Stat label="Reportable to CMS" value={usd(t.reportable)} detail={`Due ${day(d.cycle.submission.end)} · ${d.submissionDaysLeft} days`} />
        <Stat label="Near the aggregate threshold" value={String(t.nearAggregate)} detail={`60% or more of ${usd(d.thresholds.aggregate)}, not past it`} />
        <Stat label="Requests checked" value={String(checked)} detail={`${t.blocked} blocked · ${plural(t.review, 'needs', 'need')} sign-off · ${t.clear} clear`} />
      </Inline>
      {top.length > 0 ? (
        <Stack space="space.150">
          <Heading size="xsmall">Largest totals by clinician this year</Heading>
          {top.map((h) => (
            <Stack key={h.npi} space="space.050">
              <Inline spread="space-between" space="space.100">
                <Text>{h.name}</Text>
                <Text><Strong>{usd(h.total)}</Strong></Text>
              </Inline>
              <ProgressBar value={Math.min(1, h.total / max)} ariaLabel={`${h.name}: ${usd(h.total)}`} />
            </Stack>
          ))}
          <Text size="small" color="color.text.subtlest">Bars are relative to the largest total.</Text>
        </Stack>
      ) : (
        <EmptyState header="No payments in the ledger yet" description="Requests recorded from the Sunshine check panel, or by Autopilot, appear here. Use the Setup tab to load the demo." />
      )}
    </Stack>
  );
}

function ClinicianModal({ npi, year, onClose }) {
  const [x, setX] = useState(null);
  useEffect(() => {
    invoke('hcp', { npi, year }).then(setX);
  }, [npi]);
  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader>
        <ModalTitle>{x?.hcp?.name || `NPI ${npi}`}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {!x ? (
          <Spinner />
        ) : !x.ok ? (
          <Text>{x.error}</Text>
        ) : (
          <Stack space="space.200">
            <Text>
              {[x.hcp?.credential, x.hcp?.specialty, `NPI ${npi}`, x.hcp?.coveredLabel ? `Covered recipient: ${x.hcp.coveredLabel.toLowerCase()}` : 'Covered status unknown'].filter(Boolean).join(' · ')}
            </Text>
            <ProgressBar value={Math.min(1, x.total / x.thresholds.aggregate)} ariaLabel="Share of the aggregate threshold" />
            <Text size="small" color="color.text.subtle">
              {usd(x.total)} this year. {x.aggregateReached ? `Past ${usd(x.thresholds.aggregate)}: every payment is reportable, however small.` : `Anything more than ${usd(x.toAggregate)} this year makes every small payment reportable.`}
            </Text>
            <DynamicTable
              head={{ cells: [{ key: 'd', content: 'Date' }, { key: 'w', content: 'Request' }, { key: 'n', content: 'Nature of payment' }, { key: 'a', content: 'Amount' }, { key: 'r', content: 'CMS' }] }}
              rows={x.payments.map((p) => ({
                key: p.id,
                cells: [
                  { key: 'd', content: p.date },
                  { key: 'w', content: p.issueKey },
                  { key: 'n', content: p.nature },
                  { key: 'a', content: usd(p.amount) },
                  { key: 'r', content: <Lozenge appearance={p.reportable ? 'inprogress' : 'default'}>{p.reportable ? 'Reportable' : 'Under threshold'}</Lozenge> },
                ],
              }))}
            />
            {x.stateRules.map((s) => (
              <SectionMessage key={s.state} appearance="information" title={s.name}>
                <Text>{s.summary}</Text>
                <Text size="small" color="color.text.subtlest">{s.citation}</Text>
              </SectionMessage>
            ))}
          </Stack>
        )}
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Close</Button>
      </ModalFooter>
    </Modal>
  );
}

function Clinicians({ d }) {
  const [open, setOpen] = useState(null);
  if (!d.hcps.length) return <EmptyState header="No clinicians yet" description="Each covered recipient appears here once a request for them is recorded." />;
  return (
    <>
      <DynamicTable
        head={{
          cells: [
            { key: 'n', content: 'Clinician', isSortable: true },
            { key: 's', content: 'States' },
            { key: 't', content: 'This year', isSortable: true },
            { key: 'p', content: `Toward ${usd(d.thresholds.aggregate)}` },
            { key: 'u', content: 'Not yet reportable' },
            { key: 'o', content: '' },
          ],
        }}
        rows={d.hcps.map((h) => ({
          key: h.npi,
          cells: [
            { key: 'n', content: <Stack space="space.0"><Text>{h.name}</Text><Text size="small" color="color.text.subtlest">NPI {h.npi}{h.type ? ` · ${h.type}` : ''}</Text></Stack>, sortKey: h.name },
            { key: 's', content: <TagGroup>{h.states.map((s) => <Tag key={s} text={s} />)}</TagGroup> },
            { key: 't', content: usd(h.total), sortKey: h.total },
            { key: 'p', content: <Stack space="space.050"><ProgressBar value={h.pctOfAggregate / 100} appearance={h.aggregateReached ? 'default' : 'success'} ariaLabel="Share of threshold" /><Text size="small">{h.aggregateReached ? 'Past it' : `${h.pctOfAggregate}%`}</Text></Stack> },
            { key: 'u', content: h.unreported ? String(h.unreported) : 'None' },
            { key: 'o', content: <Button appearance="subtle" onClick={() => setOpen(h.npi)}>Open</Button> },
          ],
        }))}
      />
      <ModalTransition>{open && <ClinicianModal npi={open} year={d.programYear} onClose={() => setOpen(null)} />}</ModalTransition>
    </>
  );
}

function States({ d }) {
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">State laws that apply to clinicians in this year's ledger. Each person at a meal is checked under their own state, not the restaurant's.</Text>
      {d.states.length ? (
        d.states.map((s) => (
          <SectionMessage key={s.state} appearance="warning" title={`${s.name}: ${s.hcps} clinician${s.hcps === 1 ? '' : 's'}`}>
            <Text>{s.summary}</Text>
            {(s.who || []).map((w) => (
              <Stack key={w.name} space="space.050">
                <Text><Strong>{w.name}</Strong>{w.cap ? `: ${usd(w.used)} of ${usd(w.cap)} ${w.label}` : w.label ? `: ${w.label}` : ''}</Text>
                {w.cap ? <ProgressBar ariaLabel={`${w.name} toward the ${s.name} cap`} value={Math.min(1, w.used / w.cap)} /> : null}
              </Stack>
            ))}
            <Text size="small" color="color.text.subtlest">{s.citation}</Text>
          </SectionMessage>
        ))
      ) : (
        <EmptyState header="No state laws in play yet" description="Vermont, Minnesota, Massachusetts, New Jersey, Connecticut, Nevada and California rules show here once a clinician from those states is in the ledger." />
      )}
    </Stack>
  );
}

const LEDGER_WORDS = { blocked: 'Not counted', planned: 'Counted as planned', paid: 'Counted as paid' };

function Requests({ d }) {
  if (!d.requests.length) return <EmptyState header="No requests checked yet" description="Turn on Autopilot in Setup, or open the Sunshine check panel on a request." />;
  return (
    <Stack space="space.200">
    <Text size="small" color="color.text.subtle">To stop Blocked requests, and unapproved ones that need review, from moving to Done, turn on the approval gate: see the Setup tab.</Text>
    <DynamicTable
      head={{ cells: [{ key: 'k', content: 'Request', width: 12 }, { key: 'h', content: 'Clinician', width: 24 }, { key: 'v', content: 'Verdict', width: 14 }, { key: 't', content: 'Total', width: 14 }, { key: 's', content: 'States', width: 14 }, { key: 'l', content: 'In the ledger', width: 22 }] }}
      rows={d.requests.map((r) => ({
        key: r.issueKey,
        cells: [
          { key: 'k', content: <Link href={`/browse/${r.issueKey}`}>{r.issueKey}</Link> },
          { key: 'h', content: r.hcpName || '' },
          { key: 'v', content: <Lozenge appearance={VERDICT_LOOK[r.verdictKey]}>{VERDICT_SHORT[r.verdictKey] || r.verdict}</Lozenge> },
          { key: 't', content: usd(r.total) },
          { key: 's', content: (r.states || []).join(', ') },
          { key: 'l', content: LEDGER_WORDS[r.status] || r.status || '' },
        ],
      }))}
    />
    </Stack>
  );
}

function Export({ d }) {
  const [x, setX] = useState(null);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    setX(await invoke('export', { year: d.programYear }));
    setBusy(false);
  };
  return (
    <Stack space="space.200">
      <Text>
        A prep file of general payments for program year {d.programYear}, in CMS Open Payments field names. It holds only money already paid that is reportable: payments of {usd(d.thresholds.small)} or more, and every payment to a clinician whose year passes {usd(d.thresholds.aggregate)}. Planned payments wait until they are marked paid, and research payments belong in CMS's separate research file.
      </Text>
      <Inline>
        <Button appearance="primary" onClick={make} isDisabled={busy}>{busy ? 'Building the file' : 'Build the prep file'}</Button>
      </Inline>
      {x && !x.ok && <SectionMessage appearance="error"><Text>{x.error}</Text></SectionMessage>}
      {x?.ok && (
        <Stack space="space.150">
          <Text>
            <Strong>{x.rows} lines</Strong> for {x.recipients} clinicians, {usd(x.total)}. Submission window closes {day(x.due)}.
          </Text>
          {(x.plannedLeftOut > 0 || x.researchLeftOut > 0) && (
            <Text size="small">
              Left out: {[x.plannedLeftOut ? `${x.plannedLeftOut} planned payment${x.plannedLeftOut === 1 ? '' : 's'} not yet paid` : '', x.researchLeftOut ? `${x.researchLeftOut} research payment${x.researchLeftOut === 1 ? '' : 's'} for the research file` : ''].filter(Boolean).join(', ')}.
            </Text>
          )}
          {x.productMissing > 0 && (
            <Text size="small">
              {x.productMissing} line{x.productMissing === 1 ? ' names' : 's name'} no product from the policy's product list, so the product columns are blank. Fill them before you submit.
            </Text>
          )}
          <CodeBlock language="text" text={x.csv} showLineNumbers={false} />
          <Text size="small" color="color.text.subtlest">Copy into a .csv file for the Open Payments system. Check recipient details against your master data before you submit.</Text>
        </Stack>
      )}
    </Stack>
  );
}

function ApprovalGate({ info, busy, run }) {
  const [groups, setGroups] = useState((info.approverGroups || []).join(', '));
  return (
    <Stack space="space.100">
      <Heading size="small">Turn on the approval gate</Heading>
      <Text>
        The gate stops a request from moving to Done while Daylight has it Blocked, or while it needs compliance review and nobody in Compliance has signed off. A Jira admin adds it once to the project's workflow:
      </Text>
      <Text>1. Open <Strong>Project settings</Strong>, then <Strong>Workflows</Strong>, and edit the workflow (the pencil icon).</Text>
      <Text>2. Select the transition into <Strong>Done</Strong> (or whichever status means the payment is booked).</Text>
      <Text>3. Under <Strong>Rules</Strong>, choose <Strong>Add rule</Strong>, then <Strong>Validate details</Strong>, then <Strong>Daylight verdict allows booking</Strong>, and add it.</Text>
      <Text>4. Save the workflow (<Strong>Update workflow</Strong>).</Text>
      <Text>
        To test it, try to move a Blocked request to Done: Jira refuses and says why. A request that needs review moves only after someone other than the person who raised it adds the label "compliance-approved". If the request's amounts, payment lines, people or date change after that, the approval no longer counts and Compliance adds the label again.
      </Text>
      <Inline space="space.100" alignBlock="end">
        <Box xcss={field}>
          <Textfield name="approverGroups" placeholder="Anyone but the requester" value={groups} isDisabled={!info.isAdmin || !!busy} onChange={(e) => setGroups(e.target.value)} />
        </Box>
        <Button isDisabled={!info.isAdmin || !!busy} onClick={() => run('approvers', { groups }, (r) => (r.groups.length ? `Only members of ${r.groups.join(', ')} can sign off now.` : 'Anyone except the person who raised a request can sign off now.'))}>
          {busy === 'approvers' ? 'Saving' : 'Save approvers'}
        </Button>
      </Inline>
      <Text size="small" color="color.text.subtlest">Compliance approver groups (Jira group names, separated by commas). Leave empty to let anyone except the requester sign off.</Text>
    </Stack>
  );
}

function Setup({ d, info, reload }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const run = async (name, payload, text) => {
    setBusy(name);
    setMsg(null);
    let r;
    try {
      r = await invoke(name, payload);
    } catch (e) {
      r = { ok: false, error: name === 'setupDemo' ? 'The demo set-up did not finish in time. Press Set up the demo again; it only adds what is missing.' : 'Daylight did not answer in time. Try again.' };
    }
    setBusy('');
    setMsg(r.ok ? { kind: 'success', text: typeof text === 'function' ? text(r) : text } : { kind: 'error', text: r.error });
    if (r.ok) reload();
  };
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="small">Autopilot</Heading>
        <Inline space="space.100" alignBlock="center">
          <Toggle id="autopilot" isChecked={info.autopilot} isDisabled={!info.isAdmin || !!busy} onChange={() => run('autopilot', { on: !info.autopilot }, info.autopilot ? 'Autopilot is off.' : 'Autopilot is on. New and changed requests in this project are checked and commented on.')} />
          <Text>Check every new or changed request in this project and comment the verdict</Text>
        </Inline>
        {!info.isAdmin && <Text size="small" color="color.text.subtlest">Only a project admin can change this.</Text>}
      </Stack>
      <Stack space="space.100">
        <Heading size="small">HCP policy</Heading>
        <Text>
          {info.policySource === 'confluence' ? (info.policyUrl ? <>Reading <Link href={info.policyUrl} openNewTab>{info.policyTitle || 'your HCP policy page'}</Link> in Confluence (label "hcp-policy").</> : 'Reading your Confluence page labelled "hcp-policy".') : 'Using the built-in sample policy. Label your own Confluence HCP policy page "hcp-policy" to use it; meal limits, the rate card, the annual cap and state overrides are read from it.'}
        </Text>
        {info.policyNote && <Text size="small" color="color.text.subtlest">{info.policyNote}</Text>}
      </Stack>
      <Stack space="space.100">
        <Heading size="small">Demo</Heading>
        <Text>Writes the sample policy to Confluence, loads this year's earlier small payments, switches on Autopilot and raises the five demo requests here. Pressing it again only adds any that are missing. All clinicians in the demo are fictional.</Text>
        <Inline space="space.100">
          <Button isDisabled={!info.isAdmin || !!busy} onClick={() => run('setupDemo', {}, (r) => [r.raised.length ? `Raised and checked ${r.raised.join(', ')}` : '', (r.rechecked || []).length ? `Checked ${r.rechecked.join(', ')} again` : '', r.left ? `Press again for ${r.left} more` : '', r.raisedAsYou ? 'Jira raised the requests as you, so someone else must add the compliance-approved label' : ''].filter(Boolean).join('. ') + (r.raised.length || (r.rechecked || []).length || r.left ? '.' : 'The demo is all set up.'))}>
            {busy === 'setupDemo' ? 'Setting up' : 'Set up the demo'}
          </Button>
          <Button appearance="subtle" isDisabled={!info.isAdmin || !!busy} onClick={() => run('resetLedger', {}, 'Ledger cleared.')}>Clear the ledger</Button>
        </Inline>
      </Stack>
      {msg && <SectionMessage appearance={msg.kind}><Text>{msg.text}</Text></SectionMessage>}
      <ApprovalGate info={info} busy={busy} run={run} />
      <Text size="small" color="color.text.subtlest">
        CMS thresholds for {d.programYear}: {usd(d.thresholds.small)} per payment, {usd(d.thresholds.aggregate)} a year{d.thresholds.published === false ? ` (not yet published; using ${d.thresholds.basedOn}'s)` : ''}. Daylight is a decision aid for Compliance, not legal advice.
      </Text>
    </Stack>
  );
}

function App() {
  const [info, setInfo] = useState(null);
  const load = async () => setInfo(await invoke('desk', {}));
  useEffect(() => {
    load();
  }, []);
  if (!info) return <Spinner label="Loading the Sunshine Desk" />;
  if (!info.ok) return <SectionMessage appearance="error" title="Sunshine Desk could not load"><Text>{info.error}</Text></SectionMessage>;
  const d = info.desk;
  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" spread="space-between">
        <Heading size="large">Program year {d.programYear}</Heading>
        <Lozenge appearance={info.autopilot ? 'success' : 'default'}>{info.autopilot ? 'Autopilot on' : 'Autopilot off'}</Lozenge>
      </Inline>
      <Tabs id="desk">
        <TabList>
          <Tab>Overview</Tab>
          <Tab>Clinicians</Tab>
          <Tab>States</Tab>
          <Tab>Requests</Tab>
          <Tab>Open Payments prep</Tab>
          <Tab>Setup</Tab>
        </TabList>
        <TabPanel><Box xcss={pad}><Overview d={d} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Clinicians d={d} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><States d={d} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Requests d={d} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Export d={d} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Setup d={d} info={info} reload={load} /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
