// Second-round judge review: edited-comment dates, reversal before/after
// boundaries, review dwell time, and the sample incident replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commentDateInfo } from '../src/core/commentDates.js';
import {
  buildTimeline,
  earliestVisible,
  extractDecisions,
  reversalImpact,
  reviewStays,
} from '../src/core/blackbox.js';
import { replaySampleIncident, sampleDay } from '../src/core/sampleIncident.js';
import { VERDICTS } from '../src/core/evaluate.js';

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

const REVERSAL_TEXT =
  'Decision: use the new gateway instead of the old one. This supersedes the October call.';

// --- Edited comments -------------------------------------------------------------

test('unedited comment is exact, edited comment is estimated', () => {
  const plain = commentDateInfo({ created: '2026-11-10T09:00:00.000+0000', updated: '2026-11-10T09:00:00.000+0000' });
  assert.equal(plain.dateConfidence, 'exact');
  assert.equal(plain.edited, false);

  const withinSlack = commentDateInfo({ created: '2026-11-10T09:00:00.000Z', updated: '2026-11-10T09:00:00.600Z' });
  assert.equal(withinSlack.dateConfidence, 'exact');

  const edited = commentDateInfo({ created: '2026-11-10T09:00:00.000Z', updated: '2026-11-14T12:00:00.000Z' });
  assert.equal(edited.dateConfidence, 'estimated');
  assert.equal(edited.edited, true);
  assert.match(edited.dateSource, /edited 2026-11-14/);

  const noUpdated = commentDateInfo({ created: '2026-11-10T09:00:00.000Z' });
  assert.equal(noUpdated.dateConfidence, 'exact');
  assert.equal(commentDateInfo({}).dateConfidence, 'estimated');
});

test('a reversal in an edited comment is estimated and not the earliest visible date', () => {
  const editedReversal = {
    author: 'PM',
    text: REVERSAL_TEXT,
    ...commentDateInfo({ created: '2026-11-05T09:00:00.000Z', updated: '2026-11-18T09:00:00.000Z' }),
  };
  const [decision] = extractDecisions(issue({ comments: [editedReversal] }));
  assert.equal(decision.reversal, true);
  assert.equal(decision.dateConfidence, 'estimated');

  const timeline = buildTimeline([
    issue({
      comments: [editedReversal],
      changelog: [
        {
          created: '2026-11-12T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }],
        },
      ],
    }),
  ]);
  const visible = earliestVisible(timeline);
  // The edited reversal (Nov 5) is not trusted; the exact reopen (Nov 12)
  // is the first signal, and alone it is isolated, not a wobble.
  assert.equal(visible.date, null);
  assert.equal(visible.firstSignal.date, '2026-11-12');
  assert.equal(visible.firstSignal.kind, 'reopened');
  assert.equal(visible.excludedEstimatedKeySignals, 1);
  // And it is left out of before/after comparisons, which use exact reversals.
  assert.deepEqual(reversalImpact(timeline), []);
});

// --- Reversal before / after -------------------------------------------------------

const reopenAt = (iso, to = 'In Progress') => ({
  created: iso,
  author: 'QA',
  items: [{ field: 'status', fromString: 'Done', toString: to }],
});

test('reversalImpact excludes the reversal itself from both windows', () => {
  const timeline = buildTimeline([
    issue({
      created: '2026-11-01T09:00:00.000Z',
      comments: [{ author: 'PM', created: '2026-11-15T09:00:00.000Z', text: REVERSAL_TEXT }],
      changelog: [reopenAt('2026-11-30T09:00:00.000Z')],
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.before.furtherReversals, 0);
  assert.equal(impact.after.furtherReversals, 0);
  // Only the creation event (Nov 1) sits in any window, and it is outside both.
  assert.equal(impact.before.signals, 0);
  assert.equal(impact.after.signals, 0);
});

test('reversalImpact window boundaries: [t-7d, t) before, [t, t+7d) after', () => {
  const t = '2026-11-15T09:00:00.000Z';
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      comments: [{ author: 'PM', created: t, text: REVERSAL_TEXT }],
      changelog: [
        // Distinct targets so the timeline does not collapse neighbours.
        reopenAt('2026-11-08T09:00:00.000Z', 'To Do'), // exactly t-7d → before
        reopenAt('2026-11-08T08:59:59.000Z', 'Backlog'), // just outside before
        reopenAt('2026-11-22T08:59:59.000Z', 'To Do'), // just inside after
        reopenAt('2026-11-22T09:00:00.000Z', 'Backlog'), // exactly t+7d → outside
      ],
    }),
    issue({
      key: 'BB-2',
      created: '2026-11-01T09:00:00.000Z',
      changelog: [reopenAt(t)], // same instant as the reversal, other issue → after
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.before.reopened, 1);
  assert.equal(impact.after.reopened, 2);
  assert.equal(impact.sufficientData, true);
});

test('reversalImpact counts further reversals and new blocks, not the first one', () => {
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      comments: [
        { author: 'PM', created: '2026-11-15T09:00:00.000Z', text: REVERSAL_TEXT },
        {
          author: 'PM',
          created: '2026-11-18T09:00:00.000Z',
          text: 'Decision reversed: go back to the old gateway instead of the new one. This supersedes the Nov 15 decision.',
        },
      ],
      changelog: [
        {
          created: '2026-11-16T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'Link', fromString: null, toString: 'This issue is blocked by BB-7' }],
        },
        reopenAt('2026-11-30T09:00:00.000Z'),
      ],
    }),
  ]);
  const [first, second] = reversalImpact(timeline);
  assert.equal(first.after.furtherReversals, 1);
  assert.equal(first.after.newBlocked, 1);
  assert.equal(second.before.furtherReversals, 1);
  assert.equal(second.before.newBlocked, 1);
});

// --- Review dwell time ----------------------------------------------------------

const moveAt = (iso, from, to) => ({
  created: iso,
  author: 'Dev',
  items: [{ field: 'status', fromString: from, toString: to }],
});

test('reviewStays measures time in review and keeps open stays out of medians', () => {
  const timeline = buildTimeline([
    issue({
      key: 'R-1',
      changelog: [
        moveAt('2026-11-02T09:00:00.000Z', 'In Progress', 'In Review'),
        moveAt('2026-11-03T21:00:00.000Z', 'In Review', 'Done'),
      ],
    }),
    issue({
      key: 'R-2',
      changelog: [
        moveAt('2026-11-04T09:00:00.000Z', 'In Progress', 'Code Review'),
        moveAt('2026-11-04T12:00:00.000Z', 'Code Review', 'QA Review'), // still in review
        moveAt('2026-11-05T09:00:00.000Z', 'QA Review', 'Done'),
      ],
    }),
    issue({
      key: 'R-3',
      changelog: [moveAt('2026-11-06T09:00:00.000Z', 'In Progress', '검토 중')],
    }),
  ]);
  const stays = reviewStays(timeline);
  assert.deepEqual(
    stays.map((s) => [s.issueKey, s.hours, s.open]),
    [
      ['R-1', 36, false],
      ['R-2', 24, false],
      ['R-3', null, true],
    ],
  );
});

test('reversalImpact compares median review wait before and after', () => {
  const t = '2026-11-15T09:00:00.000Z';
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      comments: [{ author: 'PM', created: t, text: REVERSAL_TEXT }],
      changelog: [moveAt('2026-11-30T09:00:00.000Z', 'In Progress', 'Done')],
    }),
    issue({
      key: 'R-1',
      changelog: [
        moveAt('2026-11-10T09:00:00.000Z', 'In Progress', 'In Review'),
        moveAt('2026-11-11T09:00:00.000Z', 'In Review', 'Done'),
      ],
    }),
    issue({
      key: 'R-2',
      changelog: [
        moveAt('2026-11-16T09:00:00.000Z', 'In Progress', 'In Review'),
        moveAt('2026-11-19T09:00:00.000Z', 'In Review', 'Done'),
      ],
    }),
    issue({
      key: 'R-3',
      changelog: [moveAt('2026-11-17T09:00:00.000Z', 'In Progress', 'In Review')],
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.before.reviewWaitMedianHours, 24);
  assert.equal(impact.after.reviewWaitMedianHours, 72);
  assert.equal(impact.after.reviewsStillOpen, 1);
  assert.equal(impact.reviewWaitRatio, 3);
});

test('no completed review on one side means no review-wait claim', () => {
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      comments: [{ author: 'PM', created: '2026-11-15T09:00:00.000Z', text: REVERSAL_TEXT }],
      changelog: [moveAt('2026-11-30T09:00:00.000Z', 'In Progress', 'Done')],
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.before.reviewWaitMedianHours, null);
  assert.equal(impact.reviewWaitRatio, null);
  assert.match(impact.note, /completed review stay on both sides/);
});

// --- Sample incident --------------------------------------------------------------

test('sample incident is labelled and replayed by the real analysis', () => {
  const replay = replaySampleIncident();
  assert.equal(replay.sample, true);
  assert.equal(replay.projectKey, 'SAMPLE');
  assert.ok(replay.issues.every((i) => i.key.startsWith('SAMPLE-')));

  const { summary } = replay;
  // Day 1 creation burst is project seeding; the first wobble is the Day 8 reversal.
  assert.equal(summary.earliestVisible.date, sampleDay(8).slice(0, 10));
  assert.equal(summary.earliestVisible.kind, 'decision-reversal');
  assert.equal(summary.earliestVisible.excludedInitialScopeSurgeDays, 1);

  const [impact] = summary.reversalImpact;
  assert.equal(impact.sufficientData, true);
  assert.equal(impact.before.reopened, 0);
  assert.equal(impact.after.reopened, 1); // Day 14 reopen
  assert.equal(impact.after.newBlocked, 1); // Day 10 block
  assert.equal(impact.before.reviewWaitMedianHours, 24);
  assert.equal(impact.after.reviewWaitMedianHours, 60);

  assert.deepEqual(
    summary.soleKnowledgeAreas.map((a) => [a.area, a.soleKnower]),
    [['payments', 'Mina']],
  );
});

test('sample Done claim: Day 12 self-report is Claimed only, Day 13 rejection is Contradicted', () => {
  const [day12, day13] = replaySampleIncident().doneClaims;
  assert.equal(day12.evaluation.verdict, VERDICTS.CLAIMED_ONLY);
  assert.equal(day12.evaluation.verification.selfOnly, true);
  assert.equal(day13.evaluation.verdict, VERDICTS.CONTRADICTED);
  assert.equal(day13.evaluation.verification.state, 'rejected');
});

test('sample leave: Mina away from Day 18 blocks the release', () => {
  const { leave } = replaySampleIncident();
  assert.equal(leave.simulation.risk, 'high');
  assert.deepEqual(leave.simulation.soleAreas, ['payments']);
  assert.ok(leave.simulation.blockedBehind.some((i) => i.key === 'SAMPLE-1'));
});
