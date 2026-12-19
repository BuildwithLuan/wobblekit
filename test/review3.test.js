// Third-round judge review (on 553bbf2): verification comments that
// still read as sign-offs, and operational work read as decision
// reversals. Each case here was misclassified before this fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyVerificationComment } from '../src/core/verification.js';
import { evaluateEvidence, VERDICTS } from '../src/core/evaluate.js';
import { buildTimeline, extractDecisions } from '../src/core/blackbox.js';

const cls = (text) => classifyVerificationComment(text).class;

test('verification verbs aimed at a live defect are rejections', () => {
  for (const text of [
    'Confirmed the bug',
    'QA passed, but found one bug',
    'I checked the logs, the bug is still there',
    'reviewed the PR, needs changes',
    '확인해 보니 버그가 여전히 있습니다',
  ]) {
    assert.equal(cls(text), 'rejected', text);
  }
});

test('conditional, scheduled and stale verification is not a sign-off', () => {
  assert.equal(cls('Approve once CI is green'), 'requested');
  assert.equal(cls('Will verify tomorrow'), 'requested');
  assert.equal(cls('검증은 다음 주에'), 'requested');
  assert.equal(cls('This was verified last sprint, needs recheck'), 'unverified');
});

test('a repaired failure is not a failure', () => {
  assert.equal(cls('Fixed the failing test'), 'none');
  assert.equal(cls('Fixed the failing test and verified on staging'), 'verified');
  assert.equal(cls('Confirmed the bug is fixed'), 'verified');
  assert.equal(cls('Verified the bug fix'), 'verified');
});

test('genuine sign-offs stay verified', () => {
  for (const text of [
    'Verified on staging',
    'Tested, no issues',
    'No regressions found, verified',
    'No bugs found, tested.',
    'Verified after the fix.',
    'I approve',
    '테스트 완료',
    '확인했습니다',
    '확인 결과 문제 없음',
  ]) {
    assert.equal(cls(text), 'verified', text);
  }
});

test('a defect confirmation on a Done issue is Contradicted, not Proven', () => {
  const result = evaluateEvidence({
    issueKey: 'V-3',
    statusName: 'Done',
    statusCategory: 'done',
    assigneeAccountId: 'dev',
    subtasks: [],
    blockers: [],
    remoteLinks: [{ title: 'PR', url: 'https://example.com/pr/3', kind: 'pull-request' }],
    attachments: [],
    acceptanceCriteria: [],
    comments: [
      { author: 'QA', authorAccountId: 'qa', text: 'QA passed, but found one bug', created: '2026-12-01T10:00:00Z' },
    ],
  });
  assert.equal(result.verdict, VERDICTS.CONTRADICTED);
});

const issue = (overrides = {}) => ({
  key: 'BB-1',
  summary: 'Payments retry',
  issueType: 'Story',
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
  assignee: 'Ana',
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
const withComment = (text, extra = {}) =>
  issue({ comments: [{ author: 'Dev', created: '2026-11-10T09:00:00.000Z', text }], ...extra });

const OPERATIONAL = [
  'Reverted the API change that broke login',
  'Rolled back the deploy of the payment service',
  'Reverted the workflow config to fix CI',
  'Abandoned the flaky test for the gateway',
  'Dropping the old model files from the repo',
];

test('deploys, rollbacks, tests and file clean-up are not decision reversals', () => {
  for (const text of OPERATIONAL) {
    const decisions = extractDecisions(withComment(text));
    assert.ok(!decisions.some((d) => d.reversal), text);
    // Not even when the issue already has a decision record to attach to.
    const attached = extractDecisions(
      withComment(text, { description: 'Decision: ship checkout behind a flag.' }),
    );
    assert.ok(!attached.some((d) => d.reversal), `${text} (with decision record)`);
  }
  const timeline = buildTimeline(OPERATIONAL.map((text, i) => withComment(text, { key: `OP-${i}` })));
  assert.ok(!timeline.some((e) => e.kind === 'decision-reversal'));
});

test('"instead of" inside a first decision is not a reversal', () => {
  for (const text of [
    'We decided to use Postgres instead of MySQL',
    'We decided to use Postgres instead of the MySQL database',
    'Decision: use Postgres instead of MySQL.',
  ]) {
    const decisions = extractDecisions(withComment(text));
    assert.equal(decisions.length, 1, text);
    assert.equal(decisions[0].reversal, false, text);
  }
});

test('genuine reversals are still caught', () => {
  for (const text of [
    'We changed our mind about the hosted search service',
    'Decision: use the new gateway instead of the old one. This supersedes the October call.',
    'Decision: use the new gateway instead of the old one.',
    'We reverted the gateway migration after the outage',
    'We decided not to stay on the old gateway. Dropping the legacy checkout path in favor of the new one.',
  ]) {
    const decisions = extractDecisions(withComment(text));
    assert.ok(decisions.some((d) => d.reversal && d.reversalConfirmed), text);
  }
});
