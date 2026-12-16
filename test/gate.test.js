import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGate, gateDecision } from '../src/core/gate.js';
import { VERDICTS } from '../src/core/evaluate.js';

const DONE = { statusName: 'Done', statusCategory: 'done' };

// Issue still In Progress, open subtask: landing in Done now would be
// Contradicted, so the gate blocks and names the subtask.
const contradicted = {
  issueKey: 'MOBL-58',
  summary: 'Release payment fix',
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
  assigneeAccountId: 'user-1',
  subtasks: [
    { key: 'MOBL-59', summary: 'Update release notes', statusName: 'In Progress', statusCategory: 'indeterminate' },
  ],
  blockers: [],
  remoteLinks: [],
  attachments: [],
  acceptanceCriteria: [],
  comments: [],
};

const proven = {
  issueKey: 'MOBL-60',
  summary: 'Update onboarding docs',
  statusName: 'In Review',
  statusCategory: 'indeterminate',
  assigneeAccountId: 'user-1',
  subtasks: [],
  blockers: [],
  remoteLinks: [
    { title: 'Onboarding guide (Confluence)', url: 'https://example.atlassian.net/wiki/x', kind: 'confluence' },
  ],
  attachments: [],
  acceptanceCriteria: [{ text: 'New hire can set up in under an hour', checked: true }],
  comments: [
    { author: 'Reviewer', authorAccountId: 'user-2', text: 'Verified. Approved.', created: null },
  ],
};

test('Gate blocks a Done transition contradicted by an open subtask', () => {
  const decision = evaluateGate(contradicted, DONE);
  assert.equal(decision.allowed, false);
  assert.equal(decision.verdict, VERDICTS.CONTRADICTED);
  assert.match(decision.errorMessage, /MOBL-59/);
  assert.match(decision.errorMessage, /ProveDone gate/);
});

test('Gate blocks a Done transition with an unresolved blocker', () => {
  const decision = evaluateGate(
    {
      ...proven,
      blockers: [
        { key: 'MOBL-62', summary: 'Migrate gateway', statusName: 'In Progress', statusCategory: 'indeterminate' },
      ],
    },
    DONE,
  );
  assert.equal(decision.allowed, false);
  assert.equal(decision.verdict, VERDICTS.CONTRADICTED);
  assert.match(decision.errorMessage, /MOBL-62/);
});

test('Gate allows Proven: destination status is simulated, not current', () => {
  // Current status is In Review; without simulation this could never be
  // Proven and the gate would block everything.
  const decision = evaluateGate(proven, DONE);
  assert.equal(decision.allowed, true);
  assert.equal(decision.verdict, VERDICTS.PROVEN);
});

test('Gate allows Claimed only: thin evidence is recorded, not blocked', () => {
  const decision = evaluateGate(
    { ...proven, remoteLinks: [], acceptanceCriteria: [], comments: [] },
    DONE,
  );
  assert.equal(decision.allowed, true);
  assert.equal(decision.verdict, VERDICTS.CLAIMED_ONLY);
});

test('Gate is a no-op on non-Done transitions', () => {
  const decision = evaluateGate(contradicted, {
    statusName: 'In Progress',
    statusCategory: 'indeterminate',
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.reason, 'not-a-done-transition');
});

test('Gate recognises Done-family destination names without a category', () => {
  const decision = evaluateGate(contradicted, { statusName: 'Resolved', statusCategory: '' });
  assert.equal(decision.allowed, false);
  assert.equal(decision.verdict, VERDICTS.CONTRADICTED);
});

test('gateDecision blocks Not ready and passes unknown verdicts', () => {
  const blocked = gateDecision({
    verdict: VERDICTS.NOT_READY,
    headline: 'Not done yet.',
    gaps: [{ title: 'Attach or link completion evidence' }],
  });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.errorMessage, /Attach or link completion evidence/);
  assert.equal(gateDecision({ verdict: VERDICTS.PROVEN }).allowed, true);
  assert.equal(gateDecision(null).allowed, true);
});
