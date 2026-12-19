import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  DonutChart,
  DynamicTable,
  EmptyState,
  Heading,
  Button,
  Inline,
  Label,
  Link,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  StackBarChart,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Toggle,
  User,
  UserPicker,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// One colour per status, used by both charts so a status reads the same everywhere.
const STATUS_COLORS = [
  { key: 'Outside policy', value: '#C9372C' },
  { key: 'Needs info', value: '#B38600' },
  { key: 'Senior approval', value: '#6E5DC6' },
  { key: 'Ready', value: '#1F845A' },
];


const tile = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  backgroundColor: 'elevation.surface.raised',
  flexGrow: 1,
  minWidth: '180px',
});

const panel = xcss({ paddingTop: 'space.200', width: '100%' });

// Wider tiles for the charts, so legends and category labels are not cut short.
const chartTile = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  backgroundColor: 'elevation.surface.raised',
  flexGrow: 1,
  minWidth: '380px',
});

// "Page › Section" with no level repeated (older stored records have no path).
const crumb = (page, section, path) => {
  if (path) return path;
  const parts = [page, ...String(section || '').split('›')].map((x) => String(x || '').trim()).filter(Boolean);
  return parts.filter((x, i) => i === 0 || x.toLowerCase() !== parts[i - 1].toLowerCase()).join(' › ');
};

const LOZENGE = { blocked: 'removed', needs_info: 'moved', escalate: 'inprogress', ready: 'success' };

const usd = (n) => `$${Math.round(n || 0).toLocaleString('en-US')}`;
const money = (amount, currency) =>
  amount == null ? 'No amount' : `${currency || ''} ${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Tile({ label, value, detail }) {
  return (
    <Box xcss={tile}>
      <Stack space="space.050">
        <Text color="color.text.subtle">{label}</Text>
        <Heading size="xlarge">{value}</Heading>
        {detail && (
          <Text size="small" color="color.text.subtlest">
            {detail}
          </Text>
        )}
      </Stack>
    </Box>
  );
}

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '');

function AuditTrail({ rows }) {
  if (!rows.length) {
    return <EmptyState header="No reviews recorded yet" description="Autopilot and posted reviews are recorded here with the policy version they used." />;
  }
  const head = {
    cells: [
      { key: 'at', content: 'Checked', isSortable: true },
      { key: 'req', content: 'Request', isSortable: true },
      { key: 'verdict', content: 'Verdict', isSortable: true },
      { key: 'rule', content: 'Policy it rests on' },
      { key: 'by', content: 'Reviewed by' },
    ],
  };
  const body = rows.map((r) => {
    const ev = r.evidence?.[0];
    const at = r.changedBy?.at || r.recheckedAt || r.checkedAt;
    const rechecked = !r.changedBy && r.recheckedAt;
    const rule = ev ? `${crumb(ev.page, ev.section, ev.path)}${ev.version ? ` (version ${ev.version})` : ''}` : 'No clause needed';
    return {
      key: r.issueKey,
      cells: [
        { key: Date.parse(at) || 0, content: when(at) },
        { key: r.issueKey, content: <Link href={`/browse/${r.issueKey}`}>{`${r.issueKey} ${r.summary || ''}`}</Link> },
        { key: r.verdict, content: <Lozenge appearance={LOZENGE[r.verdict]}>{r.verdictLabel}</Lozenge> },
        { key: 'rule', content: ev?.url ? <Link href={ev.url} openNewTab>{rule}</Link> : rule },
        {
          key: 'by',
          content:
            r.changedBy ? (
              <Text>{`Policy edit: ${r.changedBy.page}${r.changedBy.version ? ` v${r.changedBy.version}` : ''} (was ${r.previousVerdictLabel})`}</Text>
            ) : rechecked ? (
              <Text>{`Policy edit${r.policyVersion ? ` v${r.policyVersion}` : ''}: re-checked, verdict unchanged`}</Text>
            ) : r.reviewedBy === 'autopilot' ? (
              <Text>{`Autopilot${r.seconds ? `, ${r.seconds} s after it was raised` : ''}`}</Text>
            ) : (
              <User accountId={r.reviewedBy} />
            ),
        },
      ],
    };
  });
  return (
    <Stack space="space.100">
      <Text color="color.text.subtle">
        Every review, with the Confluence page and version it was checked against. Use it as evidence that spend controls ran on each request.
      </Text>
      <DynamicTable head={head} rows={body} rowsPerPage={10} />
    </Stack>
  );
}

// After someone edits a finance-policy page, say what the edit did to the open requests.
function PolicyChange({ change }) {
  if (!change?.at || Date.now() - Date.parse(change.at) > 7 * 24 * 3600 * 1000) return null;
  const flips = change.flips || [];
  const title = `${change.page}${change.version ? ` (version ${change.version})` : ''} was edited ${when(change.at)}`;
  const stillHeld = flips.filter((f) => f.fromVerdict === 'blocked' && f.toVerdict !== 'blocked').every((f) => f.toVerdict !== 'ready');
  const moved = [change.released > 0 && `${usd(change.released)} no longer outside policy${stillHeld ? ', still waiting for a person' : ''}`, change.held > 0 && `${usd(change.held)} newly outside policy`].filter(Boolean).join(', ');
  return (
    <SectionMessage appearance={flips.length ? 'discovery' : 'information'} title={title}>
      <Stack space="space.050">
        <Text>
          {flips.length
            ? `LedgerLens checked ${plural(change.checked, 'open request')} again. ${plural(flips.length, 'verdict')} changed${moved ? `: ${moved}` : ''}.`
            : `LedgerLens checked ${plural(change.checked, 'open request')} again. No verdict changed.`}
        </Text>
        {flips.map((f) => (
          <Text key={f.issueKey}>
            <Link href={`/browse/${f.issueKey}`}>{`${f.issueKey} ${f.summary || ''}`}</Link>
            {`: ${f.from} → ${f.to}`}
          </Text>
        ))}
      </Stack>
    </SectionMessage>
  );
}

// The policy pages state two different limits for the same category.
function PolicyConflicts({ conflicts }) {
  if (!conflicts?.length) return null;
  return (
    <SectionMessage appearance="warning" title={`Your policy pages disagree on ${plural(conflicts.length, 'limit')}`}>
      <Stack space="space.050">
        {conflicts.map((k) => (
          <Text key={`${k.key}-${k.proseAmount}`}>
            {k.prose.url ? <Link href={k.prose.url}>{crumb(k.prose.pageTitle, k.prose.heading)}</Link> : crumb(k.prose.pageTitle, k.prose.heading)}
            {` says ${usd(k.proseAmount)}${k.proseUnit ? ` ${k.proseUnit}` : ''} for ${k.category}. The ${k.matrix.pageTitle} ${k.matrixField} is ${usd(k.matrixAmount)}.`}
          </Text>
        ))}
        <Text>LedgerLens applies the stricter figure and holds any request between the two as Needs confirmation until the limit is confirmed. Update one page so they agree.</Text>
      </Stack>
    </SectionMessage>
  );
}

// One click sets up a working demo on a fresh site: the policy in Confluence, Autopilot on,
// approvers mapped, and nine sample requests that Autopilot then reviews.
function DemoSetup({ projectKey, onDone }) {
  const [step, setStep] = useState(null);
  const [error, setError] = useState(null);
  const fail = (msg) => {
    setStep(null);
    setError(msg);
  };
  // A call that fails outright (a timeout, a dropped connection) must not leave the spinner
  // up with no button: show the error and bring the button back so the admin can retry.
  const run = () =>
    runSteps().catch((e) => fail(`Setup stopped: ${e?.message || 'a call to LedgerLens failed'}. Press Set up the demo to carry on; finished steps are skipped.`));
  const runSteps = async () => {
    setError(null);
    setStep('Writing the finance policy to Confluence…');
    const pol = await invoke('setupDemo', { stage: 'policy' });
    if (!pol.ok) return fail(pol.error);
    const where = pol.policy?.confluence === false
      ? 'Confluence is not on this site, so the built-in sample policy is in use. '
      : pol.policy?.created
        ? `Policy pages created in the ${pol.policy.spaceName} space. `
        : 'Using the policy pages you already have. ';
    let raised = 0;
    for (let i = 0; i < 10; i++) {
      setStep(`${where}Raising sample requests (${raised} so far)…`);
      const res = await invoke('setupDemo', { stage: 'requests' });
      if (!res.ok) return fail(res.error);
      raised += res.raised?.length || 0;
      if (!res.remaining) break;
    }
    // The app raised these itself, so it runs Autopilot on them here, a few per call.
    let reviewed = 0;
    for (let i = 0; i < 10; i++) {
      setStep(`${where}${raised} requests raised. Autopilot has reviewed ${reviewed}…`);
      const res = await invoke('setupDemo', { stage: 'review' });
      if (!res.ok) return fail(res.error);
      reviewed += res.reviewed || 0;
      if (!res.remaining) break;
    }
    setStep(null);
    onDone();
  };
  return (
    <SectionMessage
      appearance="discovery"
      title="Try LedgerLens with sample data"
      actions={step ? [] : [<SectionMessageAction key="go" onClick={run}>Set up the demo</SectionMessageAction>]}
    >
      <Stack space="space.100">
        <Text>
          {`Writes a sample expense policy and approval matrix to Confluence (labelled finance-policy), switches Autopilot on for ${projectKey}, maps every approver role to you, and raises nine sample requests. Autopilot reviews each one with cited policy.`}
        </Text>
        {step && (
          <Inline space="space.100" alignBlock="center">
            <Spinner size="small" />
            <Text>{step}</Text>
          </Inline>
        )}
        {error && <Text color="color.text.danger">{error}</Text>}
      </Stack>
    </SectionMessage>
  );
}

function Approvers({ roles, approvers, canAdmin, onSave }) {
  const [map, setMap] = useState(approvers || {});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const save = async () => {
    setSaving(true);
    const res = await onSave(map);
    setSaving(false);
    setMsg(res.ok ? { ok: true, text: 'Saved. Autopilot assigns new requests that need these approvers.' } : { ok: false, text: res.error });
  };
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">
        Your policy names these approvers. Pick the person for each, and Autopilot assigns each request that needs senior approval to them. Line-manager approvals stay with the team.
      </Text>
      {roles.map((role) => (
        <UserPicker
          key={role}
          name={role}
          label={role}
          defaultValue={map[role]}
          onChange={(u) => setMap({ ...map, [role]: u?.id || '' })}
        />
      ))}
      {msg && (
        <SectionMessage appearance={msg.ok ? 'success' : 'warning'}>
          <Text>{msg.text}</Text>
        </SectionMessage>
      )}
      <Inline>
        <Button appearance="primary" onClick={save} isDisabled={!canAdmin || saving}>
          {saving ? 'Saving…' : 'Save approvers'}
        </Button>
      </Inline>
      {!canAdmin && <Text size="small" color="color.text.subtlest">Only a project admin can change approvers.</Text>}
    </Stack>
  );
}

function App() {
  const [state, setState] = useState({ loading: true });
  const [saving, setSaving] = useState(false);

  const load = async () => setState({ loading: false, ...(await invoke('overview')) });
  useEffect(() => {
    load();
  }, []);

  const toggle = async () => {
    setSaving(true);
    const res = await invoke('setAutopilot', { on: !state.autopilotOn });
    setSaving(false);
    if (res.ok) setState({ ...state, autopilotOn: res.autopilotOn, toggleError: null });
    else setState({ ...state, toggleError: res.error });
  };

  // Review the open requests raised before Autopilot was on, a few at a time.
  const catchUp = async () => {
    setState((s) => ({ ...s, catching: true, toggleError: null }));
    for (let i = 0; i < 30; i++) {
      const res = await invoke('catchUp').catch((e) => ({ ok: false, error: e?.message || 'The review call failed. Try again.' }));
      if (!res.ok) {
        setState((s) => ({ ...s, catching: false, toggleError: res.error }));
        return;
      }
      if (!res.remaining || !res.reviewed) break;
    }
    setState({ loading: false, ...(await invoke('overview')) });
  };

  if (state.loading) return <Spinner label="Checking this project's requests against your finance policy" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="error" title="Spend Control couldn't load">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }

  const { tiles, byVerdict, byCategory, attention } = state.stats;
  if (!tiles.checked) {
    return (
      <Stack space="space.300">
        <EmptyState
          header="No spend requests in the last 60 days"
          description="Raise an expense or purchase request in this project and LedgerLens will check it against your finance policy."
        />
        {state.canAdmin && <DemoSetup projectKey={state.projectKey} onDone={async () => setState({ loading: false, ...(await invoke('overview')) })} />}
      </Stack>
    );
  }

  const heldParts = [];
  if (tiles.duplicates.count) heldParts.push(plural(tiles.duplicates.count, 'duplicate'));
  if (tiles.overCap.count) heldParts.push(`${tiles.overCap.count} over a cap`);
  const speed = tiles.autopilot.medianSeconds != null ? `${tiles.autopilot.medianSeconds} s` : 'Not yet';

  const head = {
    cells: [
      { key: 'req', content: 'Request', isSortable: true },
      { key: 'amt', content: 'Amount', isSortable: true },
      { key: 'verdict', content: 'Verdict', isSortable: true },
      { key: 'why', content: 'Why' },
      { key: 'auto', content: 'Reviewed' },
    ],
  };
  const rows = attention.map((r) => ({
    key: r.issueKey,
    cells: [
      { key: r.issueKey, content: <Link href={`/browse/${r.issueKey}`}>{`${r.issueKey} ${r.summary}`}</Link> },
      { key: r.amount == null ? -1 : r.amount, content: money(r.amount, r.currency) },
      { key: r.verdict, content: <Lozenge appearance={LOZENGE[r.verdict]}>{r.verdictLabel}</Lozenge> },
      { key: 'why', content: r.approver ? `${r.why} Approver: ${r.approver}.` : r.why },
      { key: 'auto', content: r.autopilotSeconds != null ? `Autopilot, ${r.autopilotSeconds} s` : 'On request' },
    ],
  }));

  let autopilotHelp = 'A project admin can switch this on.';
  if (state.autopilotOn) autopilotHelp = 'Reviews each new request the moment it is raised.';
  else if (state.canAdmin) autopilotHelp = 'Off: requests are checked when someone asks.';

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Stack space="space.050">
          <Heading size="large">{`Requests in ${state.projectKey}`}</Heading>
          <Text color="color.text.subtle">
            {`Every request raised in the last 60 days, checked against ${
              state.policySource === 'confluence' ? 'your Confluence finance policy' : 'the sample finance policy'
            }.`}
          </Text>
        </Stack>
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Toggle id="autopilot" isChecked={state.autopilotOn} isDisabled={saving || !state.canAdmin} onChange={toggle} />
            <Label labelFor="autopilot">Autopilot</Label>
          </Inline>
          <Text size="small" color="color.text.subtlest">
            {autopilotHelp}
          </Text>
        </Stack>
      </Inline>

      {state.toggleError && (
        <SectionMessage appearance="warning">
          <Text>{state.toggleError}</Text>
        </SectionMessage>
      )}

      {state.autopilotOn && state.canAdmin && state.unreviewed > 0 && (
        <SectionMessage
          appearance="information"
          title={`${plural(state.unreviewed, 'open request')} raised before Autopilot was on`}
          actions={[
            <SectionMessageAction key="catch" onClick={catchUp}>
              {state.catching ? 'Reviewing…' : 'Review them now'}
            </SectionMessageAction>,
          ]}
        >
          <Text>Autopilot reviews new requests as they come in. It can also review these now, with the same cited comment, labels and links.</Text>
        </SectionMessage>
      )}

      <PolicyChange change={state.policyChange} />
      <PolicyConflicts conflicts={state.policyConflicts} />

      <Tabs id="spend-tabs">
        <TabList>
          <Tab>Overview</Tab>
          <Tab>Audit trail</Tab>
          <Tab>Approvers</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={panel}>
            <Stack space="space.300">
      <Inline space="space.200" shouldWrap>
        <Tile label="Held before payment" value={usd(tiles.heldUsd)} detail={heldParts.join(', ') || 'Nothing held'} />
        <Tile
          label="Split purchases caught"
          value={tiles.splits.count ? usd(tiles.splits.usd) : '0'}
          detail={tiles.splits.count ? `${plural(tiles.splits.count, 'group')} sent to a senior approver` : 'None found'}
        />
        <Tile label="Time to verdict" value={speed} detail="Median, raised to review posted" />
        <Tile label="Requests checked" value={String(tiles.checked)} detail={state.policySource === 'confluence' ? 'Against the live Confluence policy' : 'Against the sample policy'} />
      </Inline>

      <Inline space="space.300" shouldWrap alignBlock="start">
        <Box xcss={chartTile}>
          <DonutChart
            title="Where the money stands (USD)"
            data={byVerdict}
            colorAccessor="status"
            labelAccessor="label"
            valueAccessor="usd"
            colorPalette={STATUS_COLORS}
            hideMenu
            height={280}
          />
        </Box>
        <Box xcss={chartTile}>
          <StackBarChart
            title="Spend by category (USD)"
            data={byCategory}
            xAccessor="category"
            yAccessor="usd"
            colorAccessor="type"
            colorPalette={STATUS_COLORS}
            hideMenu
            height={280}
          />
        </Box>
      </Inline>

      <Stack space="space.100">
        <Heading size="small">{`Needs a person (${attention.length})`}</Heading>
        <DynamicTable head={head} rows={rows} rowsPerPage={8} emptyView={<Text>Every open request is ready for its line manager.</Text>} />
      </Stack>

            </Stack>
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <AuditTrail rows={state.auditTrail || []} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <Approvers roles={state.roles || []} approvers={state.approvers} canAdmin={state.canAdmin} onSave={(approvers) => invoke('saveApprovers', { approvers })} />
          </Box>
        </TabPanel>
      </Tabs>

      {state.policyNote && (
        <SectionMessage appearance="information">
          <Text>{state.policyNote}</Text>
        </SectionMessage>
      )}
      {tiles.unconverted > 0 && (
        <Text size="small" color="color.text.subtlest">
          {`${plural(tiles.unconverted, 'request')} in a currency the policy has no rate for, left out of the dollar totals.`}
        </Text>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<App />);
