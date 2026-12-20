import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Button,
  DatePicker,
  DynamicTable,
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
import { leaveDates, canSimulate } from './leaveDates.js';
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

const VERDICT_APPEARANCE = {
  Proven: 'success',
  'Claimed only': 'moved',
  Contradicted: 'removed',
  'Not ready': 'default',
};

const hours = (value) => (value === null || value === undefined ? 'n/a' : `${value}h`);

const dateOnly = (iso) => (iso ? String(iso).slice(0, 10) : '');

// "Ana (3)" for assignees; comment-only holders show their comment
// signal instead of a misleading zero.
const holderLabel = (holder, bare = false) => {
  const detail =
    holder.count > 0
      ? `${holder.count}${holder.commentCount ? ` + ${holder.commentCount} commented` : ''}`
      : `${holder.commentCount} commented`;
  return bare ? detail : `${holder.name} (${detail})`;
};

const App = () => {
  const context = useProductContext();
  const projectKey = context?.extension?.project?.key;
  // null = start screen; 'project' = analyse this project; 'sample' =
  // replay the fictional sample incident with the same analysis code.
  const [demo, setDemo] = useState('');
  const [creating, setCreating] = useState(false);
  async function createDemo() {
    if (creating || !projectKey) return;
    setCreating(true);
    try {
      const result = await invoke('createDemo', {confirm:projectKey});
      setDemo(result.message);
    } catch {
      setDemo('Check issues labelled wobblekit-demo-v1 before retrying. Jira may have saved some examples.');
    } finally {
      setCreating(false);
    }
  }
  const [mode, setMode] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [person, setPerson] = useState(null);
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [simulation, setSimulation] = useState(null);

  useEffect(() => {
    if (!mode) { setPerson(null); setFrom(null); setTo(null); return; }
    if (mode === 'project' && !projectKey) return;
    let cancelled = false;
    setData(null);
    setError(null);
    setSimulation(null);
    const payload = mode === 'sample' ? { sample: true } : { projectKey };

    // First load can hit a resolver cold start ("Failed to fetch").
    // Retry once after a short pause before showing an error.
    const load = (attempt) =>
      invoke('getBlackBox', payload)
        .then((result) => {
          if (cancelled) return;
          if (result?.error) setError(result.error);
          else {
            setData(result);
            const preset = result?.sample ? result.leave : null;
            setPerson(preset?.person ?? null);
            const dates = leaveDates(preset);
            setFrom(dates.from);
            setTo(dates.to);
            setSimulation(preset?.simulation ?? null);
          }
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
  }, [mode, projectKey]);

  const peopleOptions = useMemo(
    () => (data?.summary?.people || []).map((name) => ({ label: name, value: name })),
    [data],
  );

  if (!mode) {
    return (
      <Stack space="space.200">
        <Heading size="large">WobbleKit</Heading>
        <Text>Why did this project wobble, and when could we first see it? Choose what to replay.</Text>
        <Inline space="space.100">
          <Button appearance="primary" onClick={() => setMode('project')} isDisabled={!projectKey}>
            Analyze this project{projectKey ? ` (${projectKey})` : ''}
          </Button>
          <Button onClick={() => setMode('sample')}>Replay a sample incident</Button>
        </Inline>
        <Text>
          The sample is a fictional 21-day project, clearly labelled, analysed by the same
          functions as a real replay. Use it on a site with no project history yet.
        </Text>
        {projectKey && !demo && <Button onClick={() => setDemo('confirm')}>Create demo issues</Button>}
        {demo === 'confirm' && (
          <SectionMessage title="Use a sandbox project" appearance="warning">
            <Text>Create up to three real issues in {projectKey} as you. Jira may notify teammates. Find them with labels = wobblekit-demo-v1. No automatic cleanup.</Text>
            <Inline space="space.100">
              <Button isDisabled={creating} onClick={createDemo}>{creating ? 'Creating…' : 'Confirm creation'}</Button>
              <Button isDisabled={creating} onClick={() => setDemo('')}>Cancel</Button>
            </Inline>
          </SectionMessage>
        )}
        {demo && demo !== 'confirm' && <Text>{demo}</Text>}
      </Stack>
    );
  }

  const backButton = (
    <Button appearance="subtle" onClick={() => setMode(null)}>
      Back to start
    </Button>
  );

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title="WobbleKit could not load">
          <Text>{error}</Text>
        </SectionMessage>
        {backButton}
      </Stack>
    );
  }
  if (!data) return <Text>{mode === 'sample' ? 'Loading the sample incident…' : 'Rewinding the project…'}</Text>;

  const { summary, issues } = data;
  const isSample = Boolean(data.sample);
  const timeline = [...summary.timeline].reverse().slice(0, 40);

  const runSimulation = () => {
    if (!person) return;
    setSimulation(simulateLeave(issues, person, from, to));
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Heading size="large">
            WobbleKit — {isSample ? 'SAMPLE INCIDENT (fictional data)' : data.projectKey}
          </Heading>
          {backButton}
        </Inline>
        {isSample && (
          <SectionMessage appearance="discovery" title="Sample incident — not your project">
            <Text>
              Fictional issues SAMPLE-1 … SAMPLE-9 over 21 days. The story beats below are
              written by hand so you know what to look for; every verdict, date and count on
              this page is computed from the sample issues by the same functions that analyse
              a real project.
            </Text>
          </SectionMessage>
        )}
        {isSample && (
          <Stack space="space.050">
            <Strong>Story beats (scripted)</Strong>
            {(data.story || []).map((beat) => (
              <Text key={beat.day}>
                Day {beat.day} ({beat.date}) — {beat.text}
              </Text>
            ))}
          </Stack>
        )}
        <Text>
          Why did this project wobble, and when could we first see it?{' '}
          {summary.issueCount} issues · {summary.openCount} open · {summary.doneCount} done ·{' '}
          {summary.signals.reopened} reopened · {summary.signals.decisionReversals} decision
          reversals · {summary.soleKnowledgeAreas.length} sole-knowledge areas
        </Text>
        <Text>
          Based on the most recent {summary.collection?.count ?? summary.issueCount} issues
          {summary.collection?.truncated
            ? ' — this project has more, so older signals are outside the replay window.'
            : '.'}
        </Text>
        {summary.earliestVisible?.date ? (
          <SectionMessage appearance="warning" title="Earliest visible wobble">
            <Text>
              {summary.earliestVisible.date} — {summary.earliestVisible.detail}.{' '}
              {summary.earliestVisible.basis}
            </Text>
            <Inline space="space.100">
              {summary.earliestVisible.cluster.signals.slice(0, 6).map((signal, index) => (
                <Stack key={String(index)} space="space.050">
                  <Text><Strong>{signal.date}</Strong></Text>
                  <Lozenge appearance="moved">{SIGNAL_LABEL[signal.kind]}</Lozenge>
                  <Text>{signal.issueKey}</Text>
                </Stack>
              ))}
            </Inline>
            <Text>
              A wobble is a cluster: more reversals, reopens and blocks inside 7 days than
              this project's typical week. The threshold is a rule of thumb, not a
              calibrated value.
            </Text>
          </SectionMessage>
        ) : (
          <SectionMessage appearance="information" title="No wobble cluster in this window">
            <Text>{summary.earliestVisible?.basis || ''}</Text>
            <Text>
              A wobble is a cluster: more reversals, reopens and blocks inside 7 days than
              this project's typical week. One isolated reopen is not a wobble. The
              threshold is a rule of thumb, not a calibrated value.
            </Text>
          </SectionMessage>
        )}
        {!summary.hasDecisionRecords && (
          <SectionMessage appearance="information" title="No decision records yet">
            <Text>
              No decision records were found in these issues, so Decision Guard and the
              decision side of the replay have nothing to work with. Record decisions as
              {' '}"Decision: …" in a comment or description — plain language like "we
              decided to …" is picked up too — and both will start working. WobbleKit
              provides the frame; how your team records decisions is up to you.
            </Text>
          </SectionMessage>
        )}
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
              {event.dateConfidence !== 'exact' ? ' (date estimated)' : ''}
            </Text>
          </Inline>
        ))}
      </Stack>

      {(summary.reversalImpact || []).length > 0 && (
        <Stack space="space.100">
          <Heading size="medium">Before / after each decision reversal</Heading>
          <Text>
            The 7 days before vs. the 7 days after, the reversal itself excluded. Reopened,
            newly blocked, further reversals and median review wait (review stays that
            started in each window) come first; all signals is secondary context. Temporal
            comparison, not proof of causation.
          </Text>
          {summary.reversalImpact.map((impact) => (
            <Text key={`${impact.issueKey}-${impact.at}`}>
              {impact.date} {impact.issueKey}: reopened {impact.before.reopened} →{' '}
              {impact.after.reopened} · new blocks {impact.before.newBlocked} →{' '}
              {impact.after.newBlocked} · further reversals {impact.before.furtherReversals} →{' '}
              {impact.after.furtherReversals} · median review wait{' '}
              {hours(impact.before.reviewWaitMedianHours)} →{' '}
              {hours(impact.after.reviewWaitMedianHours)}
              {impact.reviewWaitRatio ? ` (×${impact.reviewWaitRatio})` : ''} · all signals{' '}
              {impact.before.signals} → {impact.after.signals}
              {impact.sufficientData ? '' : ' (partial windows — timeline coverage is shorter than 7 days on one side)'}
            </Text>
          ))}
        </Stack>
      )}

      {isSample && (data.doneClaims || []).length > 0 && (
        <Stack space="space.100">
          <Heading size="medium">ProveDone on the sample Done claim</Heading>
          <Text>The same verdict rules as the issue panel, on SAMPLE-5 as it stood each day.</Text>
          {data.doneClaims.map((claim) => (
            <Inline key={claim.day} space="space.100" alignBlock="center">
              <Text>
                Day {claim.day} · {claim.issueKey}
              </Text>
              <Lozenge appearance={VERDICT_APPEARANCE[claim.evaluation.verdict] || 'default'}>
                {claim.evaluation.verdict}
              </Lozenge>
              <Text>{claim.evaluation.headline}</Text>
            </Inline>
          ))}
        </Stack>
      )}

      <Stack space="space.100">
        <Heading size="medium">Knowledge concentration</Heading>
        <Text>
          Approximated from assignee distribution (weight 1 per issue) plus comment
          authorship (0.25 per issue commented on), not from who truly knows an area.
          HHI 1.00 means one person holds everything.
        </Text>
        {summary.concentration.map((area) => (
          <Inline key={area.area} space="space.100" alignBlock="center">
            <Text>
              <Strong>{area.area}</Strong> · {area.issueCount} issues ·{' '}
              {area.meaningful ? `HHI ${area.hhi.toFixed(2)}` : 'too little data for HHI'} ·{' '}
              {area.people
                .map(
                  (p) =>
                    `${p.name} (${p.count} assigned${p.commentCount ? `, ${p.commentCount} commented` : ''})`,
                )
                .join(', ') || 'unassigned'}
            </Text>
            {area.soleKnower && <Lozenge appearance="removed">Only {area.soleKnower}</Lozenge>}
          </Inline>
        ))}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Knowledge map (R&amp;R)</Heading>
        <Text>
          Who holds what, and who backs them up. Approximated from assignees (weight 1)
          plus comment authors (0.25 per issue commented on), not from who truly knows
          an area. A backup holds assigned work or commented on 2+ issues in the area;
          sole areas have no backup.
        </Text>
        <DynamicTable
          head={{
            cells: [
              { key: 'area', content: 'Area' },
              { key: 'primary', content: 'Primary' },
              { key: 'backup', content: 'Backup' },
              { key: 'issues', content: 'Issues (open)' },
              { key: 'holders', content: 'Holders' },
            ],
          }}
          rows={(summary.knowledgeMap?.areas || []).map((a) => ({
            key: a.area,
            cells: [
              {
                key: 'area',
                content: a.sole ? `${a.area} — sole knowledge` : a.area,
              },
              {
                key: 'primary',
                content: a.primary ? holderLabel(a.primary) : '—',
              },
              {
                key: 'backup',
                content: a.backup ? holderLabel(a.backup) : 'none',
              },
              { key: 'issues', content: `${a.issueCount} (${a.openCount} open)` },
              {
                key: 'holders',
                content:
                  a.holders.map((h) => `${h.name}: ${holderLabel(h, true)}`).join(' · ') ||
                  'unassigned',
              },
            ],
          }))}
        />
        {(summary.knowledgeMap?.people || []).map((person) => (
          <Inline key={person.name} space="space.100" alignBlock="center">
            <Text>
              <Strong>{person.name}</Strong> · {person.openIssueCount} open · areas:{' '}
              {person.areas.map((x) => `${x.area} (${x.role})`).join(', ')}
            </Text>
            {person.soleAreaCount > 0 && (
              <Lozenge appearance="removed">
                {person.soleAreaCount} sole area{person.soleAreaCount > 1 ? 's' : ''}
              </Lozenge>
            )}
          </Inline>
        ))}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Leave simulator</Heading>
        <Text>
          What stops if someone takes a long break? Pick a person and dates — the point is
          letting people rest without the project stopping.
        </Text>
        {!person && <Text>Select a person to enable the simulation.</Text>}
        <Inline space="space.100" alignBlock="end">
          <Select
            label="Person"
            options={peopleOptions}
            value={peopleOptions.find(option => option.value === person) ?? null}
            onChange={(option) => { setSimulation(null); setPerson(option?.value || null); }}
          />
          <DatePicker label="Leave starts" value={from || ''} onChange={(value) => { setSimulation(null); setFrom(value); }} />
          <DatePicker label="Leave ends" value={to || ''} onChange={(value) => { setSimulation(null); setTo(value); }} />
          <Button appearance="primary" onClick={runSimulation} isDisabled={!canSimulate(person, from, to)}>
            Simulate leave
          </Button>
        </Inline>

        {from && to && to < from && <Text>Choose an end date on or after the start date.</Text>}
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
              <Strong>Due during leave:</Strong>{' '}
              {(simulation.dueDuringLeave || [])
                .map((i) => `${i.key} (${i.duedate})`)
                .join(', ') || 'none'}
              {simulation.riskBreakdown
                ? ` · risk score ${simulation.riskScore} (base ${simulation.riskBreakdown.baseScore} + duration ${simulation.riskBreakdown.durationFactor} + due ${simulation.riskBreakdown.dueFactor})`
                : ''}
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
