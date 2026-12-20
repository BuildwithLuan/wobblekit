import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaOf,
  buildTimeline,
  decisionGuard,
  extractDecisions,
  isBotAccount,
  knowledgeConcentration,
  knowledgeMap,
  earliestVisible,
  reversalImpact,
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

test('decisionGuard warns when an issue resembles a rejected direction', () => {
  const decisions = extractDecisions(
    issue({
      key: 'BB-10',
      comments: [
        {
          author: 'PM',
          created: '2026-10-05T09:00:00.000Z',
          text: 'Decision: use the new gateway instead of staying on the old gateway. This supersedes the October call.',
        },
      ],
    }),
  );
  const warnings = decisionGuard(
    issue({
      key: 'BB-20',
      summary: 'Staying on the old gateway for checkout',
      description: 'Keep the old gateway and delay the migration.',
      comments: [],
    }),
    decisions,
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].decisionIssueKey, 'BB-10');
  assert.ok(warnings[0].matchedKeywords.includes('gateway'));
  assert.match(warnings[0].message, /turned away from/);
});

test('decisionGuard stays quiet for unrelated issues and self-decisions', () => {
  const decisions = extractDecisions(
    issue({
      key: 'BB-10',
      comments: [
        {
          author: 'PM',
          created: '2026-10-05T09:00:00.000Z',
          text: 'Decision: use the new gateway instead of staying on the old gateway.',
        },
      ],
    }),
  );
  // Unrelated topic: no keyword overlap with the rejected direction.
  assert.deepEqual(
    decisionGuard(
      issue({
        key: 'BB-21',
        summary: 'Onboarding docs refresh',
        description: 'Update the welcome guide screenshots.',
        comments: [],
      }),
      decisions,
    ),
    [],
  );
  // The issue that recorded the decision is not warned about itself.
  assert.deepEqual(
    decisionGuard(
      issue({
        key: 'BB-10',
        summary: 'Staying on the old gateway',
        description: 'old gateway',
        comments: [],
      }),
      decisions,
    ),
    [],
  );
  // Plain (non-rejected) decisions never warn.
  const plain = extractDecisions(
    issue({ key: 'BB-11', description: 'Decision: ship the old gateway behind a flag.' }),
  );
  assert.deepEqual(
    decisionGuard(
      issue({ key: 'BB-22', summary: 'Old gateway flag', description: '', comments: [] }),
      plain,
    ),
    [],
  );
});

test('decisionGuard warns on the real MOBL anaphoric reversal shape', () => {
  // Verbatim shape from the MOBL demo project: the rejected direction
  // is named anaphorically ("the old one") and a later clause dates
  // the superseded decision ("the October decision to stay"). The
  // guard must resolve "one" to "gateway", not match on "October".
  const decisions = extractDecisions(
    issue({
      key: 'MOBL-62',
      summary: 'Migrate to new payment gateway',
      description: 'Decision: use the new gateway for all checkout traffic.',
      comments: [
        {
          author: 'PM',
          created: '2026-12-15T09:17:10.000Z',
          text: 'Decision: use the new gateway instead of the old one. This supersedes the October decision to stay.',
        },
      ],
    }),
  );
  const warnings = decisionGuard(
    issue({
      key: 'MOBL-67',
      summary: 'Keep checkout traffic on the old gateway for stability',
      description:
        'Proposal: stay on the old gateway instead of migrating, to avoid checkout risk this quarter.',
      comments: [],
    }),
    decisions,
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].decisionIssueKey, 'MOBL-62');
  assert.ok(warnings[0].matchedKeywords.includes('old'));
  assert.ok(warnings[0].matchedKeywords.includes('gateway'));

  // Unrelated issue stays quiet.
  assert.deepEqual(
    decisionGuard(
      issue({
        key: 'MOBL-60',
        summary: 'Update onboarding docs',
        description: 'Refresh the onboarding guide for new team members.',
        comments: [],
      }),
      decisions,
    ),
    [],
  );
  // The adopted direction must not warn: "new gateway" is what the
  // team chose, and old/new is the discriminating word.
  assert.deepEqual(
    decisionGuard(
      issue({
        key: 'MOBL-68',
        summary: 'Route checkout traffic to the new gateway',
        description: 'Move all checkout traffic onto the new gateway.',
        comments: [],
      }),
      decisions,
    ),
    [],
  );
});

test('knowledgeMap gives primary, backup, sole areas, and per-person R&R', () => {
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana' }),
    issue({ key: 'BB-2', assignee: 'Ana' }),
    issue({ key: 'BB-3', assignee: 'Ben' }),
    issue({ key: 'BB-4', assignee: 'Ben', components: ['docs'] }),
    issue({ key: 'BB-5', assignee: 'Ben', components: ['docs'], statusCategory: 'done', statusName: 'Done' }),
    issue({ key: 'BB-6', assignee: 'Cid', components: ['infra'] }),
    issue({ key: 'BB-7', assignee: 'Cid', components: ['infra'] }),
  ];
  const map = knowledgeMap(issues);

  const payments = map.areas.find((a) => a.area === 'payments');
  assert.equal(payments.primary.name, 'Ana');
  assert.equal(payments.backup.name, 'Ben');
  assert.equal(payments.sole, false);
  assert.equal(payments.issueCount, 3);
  assert.equal(payments.openCount, 3);

  const docs = map.areas.find((a) => a.area === 'docs');
  assert.equal(docs.primary.name, 'Ben');
  assert.equal(docs.backup, null);
  assert.equal(docs.soleKnower, 'Ben');
  assert.equal(docs.openCount, 1);

  const ben = map.people.find((p) => p.name === 'Ben');
  assert.equal(ben.soleAreaCount, 1);
  assert.equal(ben.openIssueCount, 2);
  assert.ok(ben.areas.some((x) => x.area === 'docs' && x.role === 'sole'));
  assert.ok(ben.areas.some((x) => x.area === 'payments' && x.role === 'backup'));

  const ana = map.people.find((p) => p.name === 'Ana');
  assert.equal(ana.soleAreaCount, 0);
  assert.ok(ana.areas.some((x) => x.area === 'payments' && x.role === 'primary'));
});

test('extractDecisions catches plain decision language with a direction', () => {
  const decisions = extractDecisions(
    issue({
      comments: [
        { author: 'PM', created: '2026-11-05T09:00:00.000Z', text: 'We decided to migrate checkout to the new gateway.' },
        { author: 'PM', created: '2026-11-06T09:00:00.000Z', text: 'Agreed to keep the retry queue on Postgres for now.' },
        { author: 'Ana', created: '2026-11-07T09:00:00.000Z', text: "We're going with the hosted search service." },
        { author: 'Ana', created: '2026-11-08T09:00:00.000Z', text: 'Chosen approach is a feature flag rollout.' },
        { author: 'PM', created: '2026-11-09T09:00:00.000Z', text: '새 게이트웨이로 가기로 결정했다.' },
      ],
    }),
  );
  assert.equal(decisions.length, 5);
  assert.ok(decisions.every((d) => d.unmarked && d.pattern === 'decision-language'));
  assert.ok(decisions.every((d) => !d.reversal));
});

test('extractDecisions rejects questions, proposals, and process talk', () => {
  const decisions = extractDecisions(
    issue({
      description: 'Proposal: we decided to evaluate the new gateway next sprint.',
      comments: [
        { author: 'PM', created: '2026-11-05T09:00:00.000Z', text: 'Should we go with the new gateway?' },
        { author: 'PM', created: '2026-11-06T09:00:00.000Z', text: 'We decided to discuss the gateway options tomorrow.' },
        { author: 'Ana', created: '2026-11-07T09:00:00.000Z', text: 'Going with the flow on this one.' },
        { author: 'Ana', created: '2026-11-08T09:00:00.000Z', text: 'Maybe we agreed to something earlier, not sure.' },
        { author: 'Ana', created: '2026-11-09T09:00:00.000Z', text: 'Looks good, ship it.' },
      ],
    }),
  );
  assert.deepEqual(decisions, []);
});

test('extractDecisions catches unmarked reversal language and feeds the guard', () => {
  const decisions = extractDecisions(
    issue({
      key: 'BB-30',
      comments: [
        {
          author: 'PM',
          created: '2026-11-10T09:00:00.000Z',
          text: 'We decided not to stay on the old gateway. Dropping the legacy checkout path in favor of the new one.',
        },
      ],
    }),
  );
  assert.ok(decisions.length >= 1);
  assert.ok(decisions.some((d) => d.reversal));

  const warnings = decisionGuard(
    issue({
      key: 'BB-31',
      summary: 'Stay on the old gateway for checkout',
      description: 'Keep the old gateway running another quarter.',
      comments: [],
    }),
    decisions,
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].decisionIssueKey, 'BB-30');
});

test('comment authorship adds low-weight knowledge signal', () => {
  const comment = (author) => [{ author, created: '2026-11-05T09:00:00.000Z', text: 'note' }];
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana', comments: comment('Ben') }),
    issue({ key: 'BB-2', assignee: 'Ana', comments: comment('Ben') }),
    issue({ key: 'BB-3', assignee: 'Ana', comments: comment('Ana') }),
  ];
  const payments = knowledgeConcentration(issues).find((a) => a.area === 'payments');
  const ben = payments.people.find((p) => p.name === 'Ben');
  const ana = payments.people.find((p) => p.name === 'Ana');
  assert.equal(ana.weight, 3);
  assert.equal(ana.commentCount, 0); // own-issue comments add nothing
  assert.equal(ben.count, 0);
  assert.equal(ben.commentCount, 2);
  assert.equal(ben.weight, 0.5);
  // Ben commented on 2 issues: a real foothold, so no longer sole.
  assert.equal(payments.soleKnower, null);
  assert.ok(payments.hhi < 1);

  const map = knowledgeMap(issues);
  const area = map.areas.find((a) => a.area === 'payments');
  assert.equal(area.primary.name, 'Ana');
  assert.equal(area.backup.name, 'Ben');
  const benMap = map.people.find((p) => p.name === 'Ben');
  assert.ok(benMap.areas.some((x) => x.area === 'payments' && x.role === 'backup'));
});

test('a single drive-by comment does not break sole knowledge', () => {
  const issues = [
    issue({
      key: 'BB-1',
      assignee: 'Ana',
      comments: [{ author: 'Ben', created: '2026-11-05T09:00:00.000Z', text: 'nice' }],
    }),
    issue({ key: 'BB-2', assignee: 'Ana' }),
  ];
  const payments = knowledgeConcentration(issues).find((a) => a.area === 'payments');
  assert.equal(payments.soleKnower, 'Ana');
  const area = knowledgeMap(issues).areas.find((a) => a.area === 'payments');
  assert.equal(area.backup, null);
  assert.equal(area.sole, true);
});

test('summarizeBlackBox reports decision records and collection window', () => {
  const empty = summarizeBlackBox([issue({ key: 'BB-1' })], {
    limit: 100,
    truncated: true,
    total: 240,
  });
  assert.equal(empty.decisionCount, 0);
  assert.equal(empty.hasDecisionRecords, false);
  assert.deepEqual(empty.collection, { count: 1, limit: 100, truncated: true, total: 240 });

  const withDecision = summarizeBlackBox([
    issue({ key: 'BB-1', description: 'We decided to migrate checkout to the new gateway.' }),
  ]);
  assert.equal(withDecision.decisionCount, 1);
  assert.equal(withDecision.hasDecisionRecords, true);
  assert.equal(withDecision.collection.truncated, false);
});

// External review, 2026-12-17: ordinary work language was extracted
// as decision reversals and fed the guard.
test('extractDecisions ignores code-maintenance and marketing reversals', () => {
  const decisions = extractDecisions(
    issue({
      key: 'BB-40',
      comments: [
        { author: 'Dev', created: '2026-11-10T09:00:00.000Z', text: 'Reverted the typo fix' },
        { author: 'Dev', created: '2026-11-10T10:00:00.000Z', text: 'Set up abandoned cart email for checkout' },
        { author: 'Dev', created: '2026-11-10T11:00:00.000Z', text: 'Reverted commit a1b2c3 after the build broke' },
        { author: 'Dev', created: '2026-11-10T12:00:00.000Z', text: 'Abandoned the draft banner copy' },
      ],
    }),
  );
  assert.deepEqual(decisions.filter((d) => d.reversal), []);

  const warnings = decisionGuard(
    issue({
      key: 'BB-41',
      summary: 'Reverted the typo fix',
      description: 'Abandoned cart email setup',
      comments: [],
    }),
    decisions,
  );
  assert.deepEqual(warnings, []);
});

test('extractDecisions still catches reversals with decision context', () => {
  const cases = [
    // Explicit record naming the rejected direction.
    'Decision: use the new gateway instead of the old gateway. This supersedes the October decision to stay.',
    // Weak verb plus a decision object.
    'We reverted the gateway migration after the outage',
    'Abandoned the old gateway approach for checkout',
    // Inherent reversal language.
    'Dropping the legacy checkout path in favor of the new one',
    'We changed our mind about the hosted search service',
  ];
  for (const text of cases) {
    const decisions = extractDecisions(
      issue({ key: 'BB-42', comments: [{ author: 'PM', created: '2026-11-10T09:00:00.000Z', text }] }),
    );
    assert.ok(decisions.some((d) => d.reversal && d.reversalConfirmed), text);
  }

  // Weak verb attached to an existing decision record on the issue.
  const attached = extractDecisions(
    issue({
      key: 'BB-43',
      description: 'Decision: ship checkout behind a flag.',
      comments: [
        { author: 'PM', created: '2026-11-10T09:00:00.000Z', text: 'Reverted the checkout change yesterday' },
      ],
    }),
  );
  assert.ok(attached.some((d) => d.reversal && d.reversalConfirmed));
});

test('decisionGuard ignores unconfirmed reversal records', () => {
  const warnings = decisionGuard(
    issue({
      key: 'BB-44',
      summary: 'Keep the old gateway for checkout',
      description: 'Stay on the old gateway another quarter.',
      comments: [],
    }),
    [
      {
        issueKey: 'BB-45',
        text: 'Reverted the old gateway change',
        reversal: true,
        pattern: 'reversal-language',
        // reversalConfirmed deliberately absent
      },
    ],
  );
  assert.deepEqual(warnings, []);
});

test('bot and app commenters carry no knowledge signal', () => {
  assert.equal(isBotAccount('Automation for Jira', null), true);
  assert.equal(isBotAccount('Some App', 'app'), true);
  assert.equal(isBotAccount('deploy[bot]', null), true);
  assert.equal(isBotAccount('Ben', 'atlassian'), false);
  assert.equal(isBotAccount('Ana', null), false);

  const botComment = (author, authorAccountType = null) => [
    { author, authorAccountType, created: '2026-11-05T09:00:00.000Z', text: 'auto' },
  ];
  const issues = [
    issue({ key: 'BB-1', assignee: 'Ana', comments: botComment('Automation for Jira') }),
    issue({ key: 'BB-2', assignee: 'Ana', comments: botComment('Automation for Jira') }),
    issue({ key: 'BB-3', assignee: 'Ana', comments: botComment('Helper App', 'app') }),
    issue({ key: 'BB-4', assignee: 'Ana', comments: botComment('Helper App', 'app') }),
  ];
  const payments = knowledgeConcentration(issues).find((a) => a.area === 'payments');
  // Bots commenting on 2+ issues must not invent a backup.
  assert.equal(payments.soleKnower, 'Ana');
  assert.equal(payments.people.length, 1);
  const map = knowledgeMap(issues);
  const area = map.areas.find((a) => a.area === 'payments');
  assert.equal(area.backup, null);
  assert.ok(!map.people.some((p) => /automation|helper/i.test(p.name)));
});

test('date confidence: comment exact, description and blocker estimated', () => {
  const decisions = extractDecisions(
    issue({
      description: 'Decision: use the new gateway.',
      comments: [
        { author: 'PM', created: '2026-11-12T09:00:00.000Z', text: 'Decision: ship behind a flag.' },
      ],
    }),
  );
  const fromDescription = decisions.find((d) => d.source === 'description');
  const fromComment = decisions.find((d) => d.source === 'comment');
  assert.equal(fromDescription.dateConfidence, 'estimated');
  assert.match(fromDescription.dateSource, /issue-updated/);
  assert.equal(fromComment.dateConfidence, 'exact');
  assert.equal(fromComment.created, '2026-11-12T09:00:00.000Z');

  const timeline = buildTimeline([
    issue({
      blockers: [{ key: 'BB-9', summary: 'Vendor', statusCategory: 'indeterminate' }],
    }),
  ]);
  const blocked = timeline.find((e) => e.kind === 'blocked');
  assert.equal(blocked.dateConfidence, 'estimated');
  const scope = timeline.find((e) => e.kind === 'scope-added');
  assert.equal(scope.dateConfidence, 'exact');
});

test('changelog link gives exact blocked date and replaces estimate', () => {
  const timeline = buildTimeline([
    issue({
      updated: '2026-11-20T09:00:00.000Z',
      blockers: [{ key: 'BB-9', summary: 'Vendor', statusCategory: 'indeterminate' }],
      changelog: [
        {
          created: '2026-11-05T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'Link', fromString: '', toString: 'This issue is blocked by BB-9' }],
        },
      ],
    }),
  ]);
  const blocked = timeline.filter((e) => e.kind === 'blocked');
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].dateConfidence, 'exact');
  assert.equal(blocked[0].at, '2026-11-05T09:00:00.000Z');
});

test('earliestVisible uses exact key signals only, counts excluded estimates', () => {
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      updated: '2026-11-03T09:00:00.000Z',
      blockers: [{ key: 'BB-9', summary: 'Vendor', statusCategory: 'indeterminate' }],
      changelog: [
        {
          created: '2026-11-10T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }],
        },
      ],
    }),
  ]);
  const earliest = earliestVisible(timeline);
  // Estimated blocked (2026-11-03) is earlier but excluded; the exact
  // reopen on 2026-11-10 is the first signal. One isolated reopen is
  // not a wobble.
  assert.equal(earliest.date, null);
  assert.equal(earliest.isolated, true);
  assert.equal(earliest.firstSignal.date, '2026-11-10');
  assert.equal(earliest.firstSignal.kind, 'reopened');
  assert.equal(earliest.excludedEstimatedKeySignals, 1);
});

test('earliestVisible excludes the initial creation burst as project seeding', () => {
  const seeded = buildTimeline([
    issue({ key: 'BB-1', created: '2021-07-12T09:00:00.000Z' }),
    issue({ key: 'BB-2', created: '2021-07-12T10:00:00.000Z' }),
    issue({ key: 'BB-3', created: '2021-07-12T11:00:00.000Z' }),
    issue({ key: 'BB-4', created: '2021-07-30T09:00:00.000Z' }),
    issue({ key: 'BB-5', created: '2021-07-30T10:00:00.000Z' }),
    issue({ key: 'BB-6', created: '2021-07-30T11:00:00.000Z' }),
  ]);
  const earliest = earliestVisible(seeded);
  assert.equal(earliest.date, null);
  assert.equal(earliest.excludedInitialScopeSurgeDays, 2);
  assert.match(earliest.basis, /No exact-dated core signal/);
  assert.match(earliest.basis, /project-seeding bursts/);
  assert.deepEqual(earliest.scopeSurgeDays, []);

  const quiet = earliestVisible(buildTimeline([issue({ key: 'BB-1' })]));
  assert.equal(quiet.date, null);
  assert.equal(quiet.excludedInitialScopeSurgeDays, 0);
});

test('a scope surge is context, never the wobble onset', () => {
  const atBoundary = buildTimeline([
    issue({ key: 'BB-1', created: '2026-10-01T09:00:00.000Z' }),
    issue({ key: 'BB-2', created: '2026-10-31T09:00:00.000Z' }),
    issue({ key: 'BB-3', created: '2026-10-31T10:00:00.000Z' }),
    issue({ key: 'BB-4', created: '2026-10-31T11:00:00.000Z' }),
  ]);
  assert.equal(earliestVisible(atBoundary).date, null);

  const laterSurge = buildTimeline([
    issue({ key: 'BB-1', created: '2026-10-01T09:00:00.000Z' }),
    issue({ key: 'BB-2', created: '2026-11-15T09:00:00.000Z' }),
    issue({ key: 'BB-3', created: '2026-11-15T10:00:00.000Z' }),
    issue({ key: 'BB-4', created: '2026-11-15T11:00:00.000Z' }),
  ]);
  const earliest = earliestVisible(laterSurge);
  assert.equal(earliest.date, null);
  assert.equal(earliest.firstSignal, null);
  assert.deepEqual(earliest.scopeSurgeDays, [{ date: '2026-11-15', count: 3 }]);
});

test('earliestVisible reports a lone core signal as isolated, surges as context', () => {
  const timeline = buildTimeline([
    issue({ key: 'BB-1', created: '2021-07-12T09:00:00.000Z' }),
    issue({ key: 'BB-2', created: '2021-07-12T10:00:00.000Z' }),
    issue({ key: 'BB-3', created: '2021-07-12T11:00:00.000Z' }),
    issue({
      key: 'BB-36',
      created: '2022-01-01T09:00:00.000Z',
      changelog: [
        {
          created: '2023-03-25T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'Accepted' }],
        },
      ],
    }),
    issue({ key: 'BB-40', created: '2024-10-25T09:00:00.000Z' }),
    issue({ key: 'BB-41', created: '2024-10-25T10:00:00.000Z' }),
    issue({ key: 'BB-42', created: '2024-10-25T11:00:00.000Z' }),
  ]);
  const earliest = earliestVisible(timeline);
  assert.equal(earliest.date, null);
  assert.equal(earliest.isolated, true);
  assert.equal(earliest.firstSignal.date, '2023-03-25');
  assert.equal(earliest.firstSignal.kind, 'reopened');
  assert.equal(earliest.firstSignal.issueKey, 'BB-36');
  assert.equal(earliest.excludedInitialScopeSurgeDays, 1);
  assert.deepEqual(earliest.scopeSurgeDays, [{ date: '2024-10-25', count: 3 }]);
});

test('reversalImpact counts exact signals 7 days before and after', () => {
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-01T09:00:00.000Z',
      comments: [
        {
          author: 'PM',
          created: '2026-11-15T09:00:00.000Z',
          text: 'Decision: use the new gateway instead of the old one. This supersedes the October call.',
        },
      ],
      changelog: [
        {
          created: '2026-11-12T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }],
        },
        {
          created: '2026-11-17T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }],
        },
        {
          created: '2026-11-18T09:00:00.000Z',
          author: 'QA',
          items: [{ field: 'status', fromString: 'Done', toString: 'To Do' }],
        },
        {
          created: '2026-11-25T09:00:00.000Z',
          author: 'Ana',
          items: [{ field: 'status', fromString: 'In Progress', toString: 'Done' }],
        },
      ],
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.date, '2026-11-15');
  assert.equal(impact.before.reopened, 1);
  assert.equal(impact.after.reopened, 2);
  assert.equal(impact.sufficientData, true);
});

test('reversalImpact flags partial windows instead of inventing coverage', () => {
  const timeline = buildTimeline([
    issue({
      key: 'BB-1',
      created: '2026-11-14T09:00:00.000Z',
      comments: [
        {
          author: 'PM',
          created: '2026-11-15T09:00:00.000Z',
          text: 'Decision: use the new gateway instead of the old one. This supersedes the October call.',
        },
      ],
    }),
  ]);
  const [impact] = reversalImpact(timeline);
  assert.equal(impact.sufficientData, false);
  assert.match(impact.note, /partial/);
});

test('simulateLeave risk grows with duration and due dates in window', () => {
  const issues = [1, 2, 3, 4].map((n) =>
    issue({ key: `BB-${n}`, assignee: 'Ana', components: ['docs'] }),
  );
  // Shared area (Ben also holds docs) so sole-knowledge does not dominate.
  issues.push(issue({ key: 'BB-5', assignee: 'Ben', components: ['docs'] }));
  const oneDay = simulateLeave(issues, 'Ana', '2026-12-20', '2026-12-20');
  const month = simulateLeave(issues, 'Ana', '2026-12-20', '2027-01-18');
  assert.equal(oneDay.days, 1);
  assert.equal(month.days, 30);
  assert.ok(month.riskScore > oneDay.riskScore);
  assert.notEqual(month.risk, oneDay.risk);

  const withDue = issues.map((i) =>
    i.key === 'BB-1' ? { ...i, duedate: '2026-12-25' } : i,
  );
  const dueSim = simulateLeave(withDue, 'Ana', '2026-12-20', '2027-01-18');
  assert.deepEqual(dueSim.dueDuringLeave.map((i) => i.key), ['BB-1']);
  assert.ok(dueSim.riskScore > month.riskScore);
});
