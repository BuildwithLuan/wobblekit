import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaOf,
  buildTimeline,
  extractDecisions,
  knowledgeConcentration,
  simulateLeave,
  summarizeBlackBox,
} from '../src/core/blackbox.js';

const issue = (overrides = {}) => ({
  key: 'BB-1',
  summary: 'Payments retry',
  issueType: 'Story',
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
  assignee: 'Ana',
  assigneeAccountId: 'a1',
  reporter: 'PM',
  created: '2026-11-01T09:00:00.000Z',
  updated: '2026-11-20T09:00:00.000Z',
  components: ['payments'],
  labels: [],
  description: '',
  comments: [],
  blockers: [],
  changelog: [],
  ...overrides,
});

test('timeline orders scope, transition, reopen, blocked, decision signals', () => {
  const issues = [
    issue({
      changelog: [
        {
          created: '2026-11-10T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'status', fromString: 'In Progress', toString: 'Done' }],
        },
        {
          created: '2026-11-15T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }],
        },
      ],
      comments: [
        {
          author: 'PM',
          created: '2026-11-12T09:00:00.000Z',
          text: 'Decision: use the new gateway instead of the old one. This supersedes the October call.',
        },
      ],
      blockers: [{ key: 'BB-9', summary: 'Vendor API', statusCategory: 'indeterminate' }],
    }),
  ];

  const timeline = buildTimeline(issues);
  assert.deepEqual(
    timeline.map((e) => e.kind),
    ['scope-added', 'status-transition', 'decision-reversal', 'reopened', 'blocked'],
  );
  assert.match(timeline[3].detail, /reopened/);
});

test('extractDecisions marks plain decisions and unmarked reversals', () => {
  const decisions = extractDecisions(
    issue({
      description: 'Decision: ship behind a flag.',
      comments: [
        { author: 'Ana', created: '2026-11-05T09:00:00.000Z', text: 'We revert that approach.' },
        { author: 'Ana', created: '2026-11-06T09:00:00.000Z', text: 'Looks good to me.' },
      ],
    }),
  );
  assert.equal(decisions.length, 2);
  assert.equal(decisions[0].reversal, false);
  assert.equal(decisions[1].reversal, true);
  assert.equal(decisions[1].unmarked, true);
});

test('knowledge concentration finds sole knower and HHI', () => {
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana' }),
    issue({ key: 'BB-2', assignee: 'Ana' }),
    issue({ key: 'BB-3', assignee: 'Ben', components: ['docs'] }),
    issue({ key: 'BB-4', assignee: 'Cid', components: ['docs'] }),
    issue({ key: 'BB-5', assignee: null, components: [], labels: ['infra'] }),
  ];
  const areas = knowledgeConcentration(issues);
  const payments = areas.find((a) => a.area === 'payments');
  const docs = areas.find((a) => a.area === 'docs');
  const infra = areas.find((a) => a.area === 'infra');

  assert.equal(payments.soleKnower, 'Ana');
  assert.equal(payments.hhi, 1);
  assert.equal(docs.soleKnower, null);
  assert.equal(docs.hhi, 0.5);
  assert.equal(infra.soleKnower, null);
});

test('simulateLeave reports sole areas, blocked dependents, handover', () => {
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana' }),
    issue({ key: 'BB-2', assignee: 'Ana' }),
    issue({
      key: 'BB-3',
      assignee: 'Ben',
      components: ['docs'],
      blockers: [{ key: 'BB-1', summary: 'Payments retry', statusCategory: 'indeterminate' }],
    }),
    issue({ key: 'BB-4', assignee: 'Ana', statusCategory: 'done', statusName: 'Done' }),
  ];

  const sim = simulateLeave(issues, 'Ana', '2026-12-20', '2027-01-09');
  assert.deepEqual(sim.soleAreas, ['payments']);
  assert.equal(sim.days, 21);
  assert.deepEqual(sim.myOpenIssues.map((i) => i.key), ['BB-1', 'BB-2']);
  assert.deepEqual(sim.blockedBehind.map((i) => i.key), ['BB-3']);
  assert.ok(sim.handover.some((h) => h.key === 'BB-3'));
  assert.ok(['medium', 'high'].includes(sim.risk));
});

test('simulateLeave is low risk for a person with shared knowledge', () => {
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ben', components: ['docs'] }),
    issue({ key: 'BB-2', assignee: 'Cid', components: ['docs'] }),
  ];
  const sim = simulateLeave(issues, 'Ben', '2026-12-20', '2026-12-27');
  assert.deepEqual(sim.soleAreas, []);
  assert.equal(sim.risk, 'low');
});

test('summarizeBlackBox counts signals and people', () => {
  const summary = summarizeBlackBox([
    issue({ key: 'BB-1' }),
    issue({ key: 'BB-2', assignee: 'Ben', statusCategory: 'done', statusName: 'Done' }),
  ]);
  assert.equal(summary.issueCount, 2);
  assert.equal(summary.doneCount, 1);
  assert.equal(summary.signals.scopeAdded, 2);
  assert.deepEqual(summary.people, ['Ana', 'Ben']);
});

test('timeline drops same-status transitions and collapses duplicates', () => {
  const issues = [
    issue({
      changelog: [
        {
          created: '2026-11-10T09:00:00.000Z',
          author: 'Ana',
          items: [
            { field: 'status', fromString: 'Architecture Review', toString: 'Architecture Review' },
          ],
        },
        {
          created: '2026-11-11T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'status', fromString: ' architecture review ', toString: 'Architecture Review' }],
        },
        {
          created: '2026-11-12T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'status', fromString: 'In Progress', toString: 'Done' }],
        },
        {
          created: '2026-11-13T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'status', fromString: 'In Progress', toString: 'Done' }],
        },
      ],
    }),
  ];

  const timeline = buildTimeline(issues);
  const transitions = timeline.filter((e) => e.kind === 'status-transition');
  assert.equal(transitions.length, 1);
  assert.equal(transitions[0].repeats, 2);
  assert.ok(!timeline.some((e) => /Architecture Review → Architecture Review/.test(e.detail)));
});

test('areaOf prefers component, then meaningful label, never subtask type', () => {
  assert.equal(areaOf(issue({ components: ['payments'], labels: ['docs'] })), 'payments');
  // Demo harness labels are skipped so the seeded area label wins.
  assert.equal(
    areaOf(issue({ components: [], labels: ['blackbox-demo', 'payments'] })),
    'payments',
  );
  assert.equal(
    areaOf(issue({ components: [], labels: ['provedone-demo', 'docs'] })),
    'docs',
  );
  assert.equal(areaOf(issue({ components: [], labels: [], issueType: 'Bug' })), 'Bug');
  assert.equal(
    areaOf(issue({ components: [], labels: [], issueType: '하위 작업' })),
    'Uncategorized',
  );
  assert.equal(
    areaOf(issue({ components: [], labels: [], issueType: 'Sub-task' })),
    'Uncategorized',
  );
});

test('single-issue areas are not meaningful and sort after real ones', () => {
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana', components: ['payments'] }),
    issue({ key: 'BB-2', assignee: 'Ben', components: ['payments'] }),
    issue({ key: 'BB-3', assignee: 'Cid', components: ['lonely'] }),
  ];
  const areas = knowledgeConcentration(issues);
  assert.equal(areas[0].area, 'payments');
  assert.equal(areas[0].meaningful, true);
  const lonely = areas.find((a) => a.area === 'lonely');
  assert.equal(lonely.meaningful, false);
  assert.equal(lonely.soleKnower, null);
});
