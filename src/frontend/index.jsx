import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const VERDICT_APPEARANCE = {
  Proven: 'success',
  'Claimed only': 'moved',
  Contradicted: 'removed',
  'Not ready': 'default',
};

const SIGNAL_MARK = {
  pass: '✓',
  fail: '✗',
  warn: '!',
  na: '–',
};

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    try {
      const result = await invoke('getReadiness', { issueKey });
      if (result?.error) setError(result.error);
      else setData(result);
    } catch (e) {
      setError(`Could not load readiness: ${e.message || e}`);
    }
  };

  useEffect(() => {
    if (issueKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueKey]);

  const createTasks = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('createEvidenceTasks', { issueKey });
      if (result?.error) {
        setError(result.error);
      } else {
        setData({
          evidence: result.evidence,
          evaluation: result.evaluation,
          decisionWarnings: result.decisionWarnings || [],
        });
        const created = result.created?.length || 0;
        const skipped = result.skipped?.length || 0;
        setNotice(
          created > 0
            ? `Created ${created} evidence subtask(s)${skipped ? `, skipped ${skipped} duplicate(s)` : ''}.`
            : 'No new subtasks created. The gaps already have open subtasks.',
        );
      }
    } catch (e) {
      setError(`Could not create subtasks: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const askRovo = async () => {
    setNotice(null);
    try {
      await rovo.open({
        type: 'forge',
        agentName: 'WobbleKit',
        agentKey: 'provedone-agent',
        prompt: `Is ${issueKey} actually done? Check the evidence bundle and give me the claim-by-claim verdict table.`,
      });
    } catch (e) {
      setNotice(
        'Rovo chat could not be opened from here. Open Chat and choose the WobbleKit agent, then ask: “Is this issue actually done?”',
      );
    }
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="WobbleKit could not check this issue">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!data) {
    return <Text>Checking the evidence…</Text>;
  }

  const { evidence, evaluation } = data;
  const criteria = evidence.acceptanceCriteria || [];
  const decisionWarnings = data.decisionWarnings || [];

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={VERDICT_APPEARANCE[evaluation.verdict] || 'default'}>
          {evaluation.verdict}
        </Lozenge>
        <Text>
          {evidence.issueKey} · {evidence.statusName} · evidence score {evaluation.score}%
        </Text>
      </Inline>

      <Text>
        <Strong>{evaluation.headline}</Strong>
      </Text>

      {decisionWarnings.length > 0 && (
        <SectionMessage appearance="warning" title="Decision Guard">
          <Stack space="space.050">
            {decisionWarnings.map((warning, index) => (
              <Text key={index}>
                {warning.message} Matched: {warning.matchedKeywords.join(', ')}.
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Stack space="space.050">
        {evaluation.signals.map((signal) => (
          <Text key={signal.key}>
            {SIGNAL_MARK[signal.state] || '–'} {signal.label} — {signal.detail}
          </Text>
        ))}
      </Stack>

      {criteria.length > 0 && (
        <Stack space="space.050">
          <Heading size="small">Acceptance criteria</Heading>
          {criteria.map((criterion, index) => (
            <Text key={index}>
              {criterion.checked === true ? '☑' : criterion.checked === false ? '☐' : '•'}{' '}
              {criterion.text}
            </Text>
          ))}
        </Stack>
      )}

      {notice && (
        <SectionMessage appearance="information">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      <Inline space="space.100">
        <Button
          appearance="primary"
          onClick={createTasks}
          isDisabled={busy || evaluation.gaps.length === 0}
        >
          {busy ? 'Creating…' : 'Create evidence subtasks'}
        </Button>
        <Button onClick={askRovo}>Ask WobbleKit in Rovo</Button>
      </Inline>

      <Text>ProveDone sensor · Done is a claim. Prove it.</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
