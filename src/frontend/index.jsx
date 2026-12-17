import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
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
  borderRadius: 'border.radius',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
});

function money(amount, currency) {
  if (amount == null) return 'Amount not found';
  return `${currency || ''} ${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();
}

function Check({ check }) {
  const ui = STATUS_UI[check.status] || STATUS_UI.info;
  const cite = check.citations?.find((c) => c.url) || check.citations?.[0];
  return (
    <Inline space="space.100" alignBlock="start">
      <Lozenge appearance={ui.appearance}>{ui.label}</Lozenge>
      <Stack space="space.050">
        <Text>{check.message}</Text>
        {cite &&
          (cite.url ? (
            <Link href={cite.url} openNewTab>
              {`${cite.page} › ${cite.section}`}
            </Link>
          ) : (
            <Text size="small" color="color.text.subtle">{`${cite.page} › ${cite.section}`}</Text>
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
  const others = r.checks.filter((c) => c.status === 'pass' || c.status === 'info');

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={ui.lozenge} isBold>
            {r.verdictLabel}
          </Lozenge>
          {(r.verdict === 'ready' || r.verdict === 'escalate') && (
            <Text>
              Approver: <Strong>{r.approver}</Strong>
            </Text>
          )}
        </Inline>
        <Lozenge>{r.policySource === 'confluence' ? 'Your Confluence policy' : 'Sample policy'}</Lozenge>
      </Inline>

      <Box xcss={card}>
        <Inline space="space.300" shouldWrap>
          <Text>
            <Strong>{money(r.request.amount, r.request.currency)}</Strong>
          </Text>
          <Text>{r.request.category || 'No category'}</Text>
          <Text>{r.request.vendor || 'No vendor'}</Text>
          <Text>{r.request.kind === 'purchase' ? 'Request to buy' : 'Reimbursement'}</Text>
        </Inline>
      </Box>

      {problems.length > 0 && (
        <Stack space="space.100">
          <Heading size="xsmall">What needs attention</Heading>
          {problems.map((c) => (
            <Check key={c.id} check={c} />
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
