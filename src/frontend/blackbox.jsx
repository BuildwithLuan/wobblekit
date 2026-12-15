import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Button,
  DatePicker,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Select,
  Stack,
  Strong,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { simulateLeave } from '../core/blackbox.js';

const SIGNAL_LABEL = {
  'scope-added': 'Scope',
  'status-transition': 'Moved',
  reopened: 'Reopened',
  blocked: 'Blocked',
  decision: 'Decision',
  'decision-reversal': 'Reversal',
};

const SIGNAL_APPEARANCE = {
  'scope-added': 'default',
  'status-transition': 'inprogress',
  reopened: 'removed',
  blocked: 'moved',
  decision: 'success',
  'decision-reversal': 'removed',
};

const RISK_APPEARANCE = { low: 'success', medium: 'moved', high: 'removed' };

const dateOnly = (iso) => (iso ? String(iso).slice(0, 10) : '');

const App = () => {
  const context = useProductContext();
  const projectKey = context?.extension?.project?.key;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [person, setPerson] = useState(null);
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [simulation, setSimulation] = useState(null);

  useEffect(() => {
    if (!projectKey) return;
    let cancelled = false;

    // First load can hit a resolver cold start ("Failed to fetch").
    // Retry once after a short pause before showing an error.
    const load = (attempt) =>
      invoke('getBlackBox', { projectKey })
        .then((result) => {
          if (cancelled) return;
          if (result?.error) setError(result.error);
          else setData(result);
        })
        .catch((e) => {
          if (cancelled) return;
          if (attempt === 0) {
            setTimeout(() => {
              if (!cancelled) load(1);
            }, 1200);
          } else {
            setError(`Could not load WobbleKit: ${e.message || e}`);
          }
        });

    load(0);
    return () => {
      cancelled = true;
    };
  }, [projectKey]);

  const peopleOptions = useMemo(
    () => (data?.summary?.people || []).map((name) => ({ label: name, value: name })),
    [data],
  );

  if (error) {
    return (
      <SectionMessage appearance="error" title="WobbleKit could not load">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!data) return <Text>Rewinding the project…</Text>;

  const { summary, issues } = data;
  const timeline = [...summary.timeline].reverse().slice(0, 40);

  const runSimulation = () => {
    if (!person) return;
    setSimulation(simulateLeave(issues, person, from, to));
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="large">WobbleKit — {data.projectKey}</Heading>
        <Text>
          Why did this project wobble, and when could we first see it?{' '}
          {summary.issueCount} issues · {summary.openCount} open · {summary.doneCount} done ·{' '}
          {summary.signals.reopened} reopened · {summary.signals.decisionReversals} decision
          reversals · {summary.soleKnowledgeAreas.length} sole-knowledge areas
        </Text>
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Signal timeline</Heading>
        {timeline.length === 0 && <Text>No signals recorded yet.</Text>}
        {timeline.map((event, index) => (
          <Inline key={index} space="space.100" alignBlock="center">
            <Text>{dateOnly(event.at)}</Text>
            <Lozenge appearance={SIGNAL_APPEARANCE[event.kind] || 'default'}>
              {SIGNAL_LABEL[event.kind] || event.kind}
            </Lozenge>
            <Text>
              {event.detail}
              {event.repeats > 1 ? ` (×${event.repeats})` : ''}
            </Text>
          </Inline>
        ))}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Knowledge concentration</Heading>
        <Text>
          Approximated from current assignee distribution, not from who truly knows an area.
          HHI 1.00 means one person holds everything.
        </Text>
        {summary.concentration.map((area) => (
          <Inline key={area.area} space="space.100" alignBlock="center">
            <Text>
              <Strong>{area.area}</Strong> · {area.issueCount} issues ·{' '}
              {area.meaningful ? `HHI ${area.hhi.toFixed(2)}` : 'too little data for HHI'} ·{' '}
              {area.people.map((p) => `${p.name} (${p.count})`).join(', ') || 'unassigned'}
            </Text>
            {area.soleKnower && <Lozenge appearance="removed">Only {area.soleKnower}</Lozenge>}
          </Inline>
        ))}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Leave simulator</Heading>
        <Text>
          What stops if someone takes a long break? Pick a person and dates — the point is
          letting people rest without the project stopping.
        </Text>
        <Inline space="space.100" alignBlock="end">
          <Select
            label="Person"
            options={peopleOptions}
            onChange={(option) => setPerson(option?.value || null)}
          />
          <DatePicker label="Leave starts" onChange={(value) => setFrom(value)} />
          <DatePicker label="Leave ends" onChange={(value) => setTo(value)} />
          <Button appearance="primary" onClick={runSimulation} isDisabled={!person}>
            Simulate leave
          </Button>
        </Inline>

        {simulation && (
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={RISK_APPEARANCE[simulation.risk]}>
                {simulation.risk} risk
              </Lozenge>
              <Text>
                {simulation.person}
                {simulation.days ? ` · ${simulation.days} days` : ''} · sole-knowledge areas:{' '}
                {simulation.soleAreas.join(', ') || 'none'}
              </Text>
            </Inline>
            <Text>
              <Strong>Open issues that would wait:</Strong>{' '}
              {simulation.myOpenIssues.map((i) => i.key).join(', ') || 'none'}
            </Text>
            <Text>
              <Strong>Issues blocked behind them:</Strong>{' '}
              {simulation.blockedBehind.map((i) => i.key).join(', ') || 'none'}
            </Text>
            <Text>
              <Strong>Handover list</Strong>
            </Text>
            {simulation.handover.length === 0 && (
              <Text>Nothing to hand over. Enjoy the break.</Text>
            )}
            {simulation.handover.map((item) => (
              <Text key={item.key}>
                {item.key} — {item.summary} ({item.reason})
              </Text>
            ))}
          </Stack>
        )}
      </Stack>

      <Text>Done is a claim. Prove it. And when it wobbles, rewind it.</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
