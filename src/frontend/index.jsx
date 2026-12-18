import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressTracker,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  User,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const VERDICT_UI = {
  ready: { lozenge: 'success', message: 'success' },
  escalate: { lozenge: 'inprogress', message: 'information' },
  needs_info: { lozenge: 'moved', message: 'warning' },
  blocked: { lozenge: 'removed', message: 'error' },
};

const STATUS_UI = {
  pass: { label: 'OK', appearance: 'success' },
  fail: { label: 'Fix', appearance: 'removed' },
  warn: { label: 'Check', appearance: 'moved' },
  info: { label: 'Note', appearance: 'default' },
};

const card = xcss({
  padding: 'space.100',
  borderRadius: 'radius.medium',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
});

function money(amount, currency) {
  if (amount == null) return 'Amount not found';
  return `${currency || ''} ${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();
}

const tag = xcss({ flexShrink: 0, minWidth: '48px' });

const quote = xcss({
  paddingLeft: 'space.150',
  borderLeftWidth: 'border.width.selected',
  borderLeftStyle: 'solid',
  borderLeftColor: 'color.border.bold',
});

// "Page › Section" with no level repeated (older stored citations have no path).
const crumb = (cite) => {
  if (cite.path) return cite.path;
  const parts = [cite.page, ...String(cite.section || '').split('›')].map((x) => String(x || '').trim()).filter(Boolean);
  return parts.filter((x, i) => i === 0 || x.toLowerCase() !== parts[i - 1].toLowerCase()).join(' › ');
};

// Where the request goes next, as a path the approver can read at a glance. The step names
// the same role as the comment's next step and the assignment.
function approvalPath(r) {
  const missingInfo = r.missing?.length > 0;
  const nextStep = {
    ready: 'Line manager',
    escalate: r.approver,
    needs_info: missingInfo ? 'Requester adds details' : `${r.approver} confirms limit`,
    blocked: `${r.approver} decides`,
  }[r.verdict];
  const steps = ['Raised', 'Policy check', nextStep, 'Finance pays'];
  return steps.map((label, i) => ({
    id: `s${i}`,
    label,
    percentageComplete: i < 2 ? 100 : 0,
    status: i < 2 ? 'visited' : i === 2 ? 'current' : 'unvisited',
  }));
}

function Check({ check, showQuote = false }) {
  const ui = STATUS_UI[check.status] || STATUS_UI.info;
  const cite = check.citations?.find((c) => c.url) || check.citations?.[0];
  return (
    <Inline space="space.100" alignBlock="start">
      <Box xcss={tag}>
        <Lozenge appearance={ui.appearance}>{ui.label}</Lozenge>
      </Box>
      <Stack space="space.050">
        <Text>{check.message}</Text>
        {showQuote && cite?.excerpt && (
          <Box xcss={quote}>
            <Text size="small" color="color.text.subtle">{`“${cite.excerpt}”`}</Text>
          </Box>
        )}
        {cite &&
          (cite.url ? (
            <Link href={cite.url} openNewTab>
              {crumb(cite)}
            </Link>
          ) : (
            <Text size="small" color="color.text.subtle">{crumb(cite)}</Text>
          ))}
      </Stack>
    </Inline>
  );
}

function App() {
  const [state, setState] = useState({ loading: true });
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState(null);

  // "Check again" re-reads the Confluence policy, so an edit to the policy shows at once.
  const run = async (fresh = false) => {
    setState({ loading: true });
    setPosted(null);
    const res = await invoke('check', { fresh });
    setState({ loading: false, ...res });
  };

  useEffect(() => {
    run();
  }, []);

  const post = async () => {
    setPosting(true);
    const res = await invoke('post');
    setPosting(false);
    setPosted(res);
  };

  if (state.loading) return <Spinner label="Checking this request against your finance policy" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="error" title="LedgerLens couldn't check this request">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }

  const r = state.result;
  const ui = VERDICT_UI[r.verdict];
  const problems = r.checks.filter((c) => c.status === 'fail' || c.status === 'warn');
  // The amount is already the heading; it is listed only when AI read it and it needs confirming.
  const others = r.checks.filter(
    (c) => (c.status === 'pass' || c.status === 'info') && !(c.id === 'amount' && c.status === 'pass' && !r.aiAssisted?.includes('amount'))
  );

  const auto = state.autopilot;
  return (
    <Stack space="space.200">
      {auto && (
        <SectionMessage appearance="discovery" title={auto.catchUp ? 'Autopilot reviewed this open request' : 'Autopilot reviewed this when it was raised'}>
          <Text>
            {auto.links?.length
              ? `It posted the review below and linked ${auto.links.map((l) => l.to).join(', ')}.`
              : 'It posted the review below as a comment before anyone opened the request.'}
          </Text>
        </SectionMessage>
      )}

      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={ui.lozenge} isBold>
            {r.verdictLabel}
          </Lozenge>
          <Lozenge>{r.policySource === 'confluence' ? 'Your Confluence policy' : 'Sample policy'}</Lozenge>
        </Inline>
      </Inline>

      <Box xcss={card}>
        <Stack space="space.100">
          <Heading size="large">{money(r.request.amount, r.request.currency)}</Heading>
          <Inline space="space.200" alignBlock="center" shouldWrap>
            <Text>{r.request.category || 'No category'}</Text>
            <Text>{r.request.vendor || 'No vendor'}</Text>
            <Text>{r.request.kind === 'purchase' ? 'Request to buy' : 'Reimbursement'}</Text>
            {r.reporter && <Text color="color.text.subtle">{`Raised by ${r.reporter}`}</Text>}
          </Inline>
        </Stack>
      </Box>

      <ProgressTracker label="Approval path" items={approvalPath(r)} />
      {r.nextStep && (
        <Text>
          <Strong>Next step: </Strong>
          {r.nextStep}
        </Text>
      )}
      {state.approverAccountId && (r.verdict === 'escalate' || r.verdict === 'blocked' || r.hold) && (
        <Inline space="space.100" alignBlock="center">
          <Text color="color.text.subtle">{`${r.approver}:`}</Text>
          <User accountId={state.approverAccountId} />
        </Inline>
      )}

      {problems.length > 0 && (
        <Stack space="space.100">
          <Heading size="xsmall">What needs attention</Heading>
          {problems.map((c) => (
            <Check key={c.id} check={c} showQuote />
          ))}
        </Stack>
      )}

      <Stack space="space.100">
        <Heading size="xsmall">Checks passed</Heading>
        {others.map((c) => (
          <Check key={c.id} check={c} />
        ))}
      </Stack>

      {r.aiAssisted?.length > 0 && (
        <SectionMessage appearance="discovery" title="Read with Forge LLM">
          <Text>{`These fields were read by AI, so please confirm them: ${r.aiAssisted.join(', ')}.`}</Text>
        </SectionMessage>
      )}
      {r.policyNote && (
        <SectionMessage appearance="information">
          <Text>{r.policyNote}</Text>
        </SectionMessage>
      )}

      {posted?.ok && (
        <SectionMessage appearance="success" title="Review posted">
          <Text>{posted.labelNote || `Added the review as a comment and the ${posted.label} label.`}</Text>
        </SectionMessage>
      )}
      {posted && !posted.ok && (
        <SectionMessage appearance="error" title="Couldn't post the review">
          <Text>{posted.error}</Text>
        </SectionMessage>
      )}

      <ButtonGroup>
        <Button appearance="primary" onClick={post} isDisabled={posting || posted?.ok}>
          {posting ? 'Posting…' : 'Post review to issue'}
        </Button>
        <Button onClick={() => run(true)}>Check again</Button>
      </ButtonGroup>
    </Stack>
  );
}

ForgeReconciler.render(<App />);
