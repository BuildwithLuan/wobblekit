// Fourth-round review, 2026-12-20. Two changes, both driven by public
// Jira data (see eval/ and scripts/backtest-public-jira.mjs):
//   1. verification comments: weak verbs, adjectives, sign-off dialect,
//      and bug talk that is not a failed verification;
//   2. the earliest visible wobble is a cluster against the project's
//      own weekly rhythm, not the first signal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyVerificationComment } from '../src/core/verification.js';
import { evaluateEvidence } from '../src/core/evaluate.js';
import { buildTimeline, earliestVisible } from '../src/core/blackbox.js';

const cls = (text) => classifyVerificationComment(text).class;

test('ordinary uses of verification words are not sign-offs', () => {
  for (const text of [
    'I checked the calendar, meeting is Tuesday.',
    'Approved budget is attached for reference.',
    'Reviewed the requirements doc before starting.',
    'The verified badge icon needs a darker color.',
    'Add a "tested" label to the filter list.',
    'The two fixes could be reviewed together.',
  ]) {
    assert.notEqual(cls(text), 'verified', text);
  }
});

test('an unrelated attachment plus a topic-word comment is not Proven', () => {
  const evaluation = evaluateEvidence({
    issueKey: 'X-1',
    statusName: 'Done',
    statusCategory: 'done',
    subtasks: [],
    blockers: [],
    remoteLinks: [],
    attachments: [{ filename: 'lunch-menu.png' }],
    acceptanceCriteria: [],
    assigneeAccountId: 'a1',
    comments: [
      {
        author: 'Bo',
        authorAccountId: 'b2',
        text: 'I checked the calendar, meeting is Tuesday.',
        created: '2026-12-01T00:00:00Z',
      },
    ],
  });
  assert.equal(evaluation.verdict, 'Claimed only');
});

test('weak verbs still sign off when they point at the work or a result', () => {
  for (const text of [
    'Checked — no issues found.',
    'Reviewed and approved.',
    'Approved.',
    'Confirmed on staging.',
    'Confirmed working after the error handling patch.',
    'Checked the fix on prod, all good.',
    'Reviewed the PR, looks fine.',
  ]) {
    assert.equal(cls(text), 'verified', text);
  }
});

test('sign-off dialect without a verification verb', () => {
  for (const text of [
    '+1 Thanks for the patch!',
    'Dropped one little comment about a possible test cleanup in the PR, but +1 otherwise.',
    'LGTM; approved the PR',
    'Looks good to me, shipping it.',
    'Works on staging.',
    'QA sign off complete.',
    'Local test run is ok after the change.',
    '10 runs of the test passed after the fix.',
    'trunk CI looks clean, moving to commit.',
    '5.0 CI looks clean.',
  ]) {
    assert.equal(cls(text), 'verified', text);
  }
});

test('a conditional or negated sign-off phrase is not a sign-off', () => {
  assert.equal(cls('+1 once CI is green'), 'requested');
  assert.equal(cls('CI is not green.'), 'rejected');
  assert.equal(cls('The tests did not pass.'), 'rejected');
});

test('talking about a bug is not a failed verification', () => {
  for (const text of [
    'The regression is also in 4.22.x and the PR is labelled for backport.',
    'Reopening to flag them for the 4.3 and 4.2 bug-fix releases.',
    'I think Solr should reject such node names instead of handling them.',
    'check style failed in CI, I patched and pushed to the PR.',
    'trunk has the usual simulator failures but nothing related to this.',
  ]) {
    assert.notEqual(cls(text), 'rejected', text);
  }
  assert.equal(cls('Verified the fix for the login bug on staging.'), 'verified');
  assert.equal(
    cls('+1 Looks good to me! I also ran the failing test 1000 times and it works as expected.'),
    'verified',
  );
});

test('a live defect next to a verification verb is still a rejection', () => {
  assert.equal(cls('Confirmed the bug'), 'rejected');
  assert.equal(cls('QA passed, but found one bug'), 'rejected');
  assert.equal(cls('Still seeing the timeout on prod.'), 'rejected');
  assert.equal(cls("Doesn't pass on Safari."), 'rejected');
});

// --- Earliest visible wobble ---------------------------------------------------

const day = (n, hour = 9) =>
  new Date(Date.UTC(2026, 8, 1, hour) + (n - 1) * 86400000).toISOString();
const reopenAt = (key, n) => ({
  key,
  summary: key,
  created: day(1),
  updated: day(n),
  statusCategory: 'done',
  statusName: 'Done',
  comments: [],
  blockers: [],
  changelog: [
    { created: day(n), author: 'QA', items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }] },
  ],
});

test('two core signals inside 7 days are the wobble; the first one dates it', () => {
  const visible = earliestVisible(buildTimeline([reopenAt('W-1', 40), reopenAt('W-2', 44)]));
  assert.equal(visible.date, day(40).slice(0, 10));
  assert.equal(visible.isolated, false);
  assert.equal(visible.cluster.count, 2);
  assert.equal(visible.cluster.threshold, 2);
});

test('core signals more than 7 days apart are isolated, not a wobble', () => {
  const visible = earliestVisible(buildTimeline([reopenAt('W-1', 40), reopenAt('W-2', 55)]));
  assert.equal(visible.date, null);
  assert.equal(visible.isolated, true);
  assert.equal(visible.firstSignal.date, day(40).slice(0, 10));
  assert.match(visible.basis, /isolated events, not a wobble/);
});

test('a busy project needs more than its typical week to count as a wobble', () => {
  // Two reopens every week for eight weeks: the typical week is 2, so the
  // threshold is 5. The steady rhythm is not a wobble; a week with five is.
  const steady = [];
  for (let week = 0; week < 8; week += 1) {
    steady.push(reopenAt(`S-${week}a`, week * 7 + 2), reopenAt(`S-${week}b`, week * 7 + 5));
  }
  const calm = earliestVisible(buildTimeline(steady));
  assert.equal(calm.cluster.typicalWeek, 2);
  assert.equal(calm.cluster.threshold, 5);
  assert.equal(calm.date, null);

  const burst = [58, 58, 59, 60, 61].map((n, i) => reopenAt(`B-${i}`, n));
  const wobbling = earliestVisible(buildTimeline([...steady, ...burst]));
  // The window that first reaches five opens at the steady reopen on day
  // 54 and takes in the burst on days 58-61.
  assert.equal(wobbling.date, day(54).slice(0, 10));
  assert.equal(wobbling.cluster.count, 5);
});
