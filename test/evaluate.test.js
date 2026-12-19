import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEvidence, VERDICTS } from '../src/core/evaluate.js';

// Demo scenario 1: Done on paper, contradicted by an open subtask, no evidence.
const prove1 = {
  issueKey: 'PROVE-1',
  summary: 'Release payment fix',
  statusName: 'Done',
  statusCategory: 'done',
  assigneeAccountId: 'user-1',
  subtasks: [
    { key: 'PROVE-2', summary: 'Update release notes', statusName: 'In Progress', statusCategory: 'indeterminate' },
  ],
  blockers: [],
  remoteLinks: [],
  attachments: [],
  acceptanceCriteria: [],
  comments: [
    { author: 'Dev', authorAccountId: 'user-1', text: 'Deployed, all done.', created: '2026-12-15T10:00:00Z' },
  ],
};

// Demo scenario 2: Done with linked evidence, checked criteria, independent verification.
const prove2 = {
  issueKey: 'PROVE-3',
  summary: 'Update onboarding docs',
  statusName: 'Done',
  statusCategory: 'done',
  assigneeAccountId: 'user-1',
  subtasks: [
    { key: 'PROVE-4', summary: 'Draft page', statusName: 'Done', statusCategory: 'done' },
  ],
  blockers: [],
  remoteLinks: [
    { title: 'Onboarding guide (Confluence)', url: 'https://example.atlassian.net/wiki/x', kind: 'confluence' },
  ],
  attachments: [],
  acceptanceCriteria: [
    { text: 'New hire can set up in under an hour', checked: true },
    { text: 'Screenshots match the current UI', checked: true },
  ],
  comments: [
    { author: 'Reviewer', authorAccountId: 'user-2', text: 'Verified against the published page. Approved.', created: '2026-12-15T11:00:00Z' },
  ],
};

// Demo scenario 3: In Review, test report linked, criteria unchecked.
const prove3 = {
  issueKey: 'PROVE-5',
  summary: 'Add export button',
  statusName: 'In Review',
  statusCategory: 'indeterminate',
  assigneeAccountId: 'user-1',
  subtasks: [],
  blockers: [],
  remoteLinks: [
    { title: 'CI test report', url: 'https://ci.example.com/run/1', kind: 'test-report' },
  ],
  attachments: [],
  acceptanceCriteria: [
    { text: 'CSV downloads with headers', checked: true },
    { text: 'Empty state shows a message', checked: false },
    { text: 'Works for 10k rows', checked: false },
  ],
  comments: [],
};

test('PROVE-1: Done with open subtask is Contradicted, headline names the subtask', () => {
  const result = evaluateEvidence(prove1);
  assert.equal(result.verdict, VERDICTS.CONTRADICTED);
  assert.match(result.headline, /PROVE-2/);
  assert.ok(result.gaps.some((g) => g.key === 'subtasks'));
  assert.ok(result.gaps.some((g) => g.key === 'artifacts'));
});

test('PROVE-2: Done with evidence and checked criteria is Proven', () => {
  const result = evaluateEvidence(prove2);
  assert.equal(result.verdict, VERDICTS.PROVEN);
  assert.equal(result.score, 100);
  assert.equal(result.gaps.length, 0);
});

test('PROVE-3: In Review with unchecked criteria is Not ready', () => {
  const result = evaluateEvidence(prove3);
  assert.equal(result.verdict, VERDICTS.NOT_READY);
  assert.match(result.headline, /unchecked|gap/i);
  assert.equal(result.counts.uncheckedCriteria, 2);
});

test('Done with no evidence at all is Claimed only', () => {
  const result = evaluateEvidence({
    issueKey: 'X-1',
    statusName: 'Done',
    statusCategory: 'done',
    subtasks: [],
    blockers: [],
    remoteLinks: [],
    attachments: [],
    acceptanceCriteria: [],
    comments: [],
  });
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
  assert.match(result.headline, /no evidence/i);
});

test('Unresolved blocker outranks open subtask in the headline', () => {
  const result = evaluateEvidence({
    ...prove1,
    blockers: [
      { key: 'PROVE-9', summary: 'API outage', statusName: 'To Do', statusCategory: 'new' },
    ],
  });
  assert.equal(result.verdict, VERDICTS.CONTRADICTED);
  assert.match(result.headline, /PROVE-9/);
  assert.equal(result.gaps[0].key, 'blockers');
});

test('Done with evidence but unchecked criteria is Claimed only, not Proven', () => {
  const result = evaluateEvidence({
    ...prove2,
    acceptanceCriteria: [{ text: 'Still to check', checked: false }],
  });
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
});

test('Bullet criteria without checkbox state are not corroboration', () => {
  // Stateless criteria + a link is one evidence kind (existence), so
  // without the verification comment this is no longer Proven.
  const result = evaluateEvidence({
    ...prove2,
    acceptanceCriteria: [{ text: 'Listed but stateless', checked: null }],
    comments: [],
  });
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
});

test('Empty/missing evidence object does not throw', () => {
  const result = evaluateEvidence({});
  assert.equal(result.verdict, VERDICTS.NOT_READY);
  assert.ok(Array.isArray(result.signals));
  assert.ok(Array.isArray(result.gaps));
});

test('Self-reported verification is labelled as such and only supporting', () => {
  const result = evaluateEvidence({
    ...prove2,
    comments: [
      { author: 'Dev', authorAccountId: 'user-1', text: 'I verified it myself.', created: null },
    ],
  });
  const signal = result.signals.find((s) => s.key === 'verification');
  assert.equal(signal.state, 'warn');
  assert.match(signal.detail, /Self-reported/);
  assert.match(signal.detail, /not counted toward Proven/);
});

test('random.txt attachment alone is Claimed only, not Proven', () => {
  const result = evaluateEvidence({
    issueKey: 'X-2',
    statusName: 'Done',
    statusCategory: 'done',
    subtasks: [],
    blockers: [],
    remoteLinks: [],
    attachments: [{ filename: 'random.txt', mimeType: 'text/plain' }],
    acceptanceCriteria: [],
    comments: [],
  });
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
  assert.match(result.headline, /existence is not proof/);
  assert.deepEqual(result.evidenceKinds, ['artifact']);
});

test('Link plus attachment still one kind; verification corroborates', () => {
  const base = {
    issueKey: 'X-3',
    statusName: 'Done',
    statusCategory: 'done',
    subtasks: [],
    blockers: [],
    remoteLinks: [{ title: 'PR', url: 'https://example.com/pr/1', kind: 'pull-request' }],
    attachments: [{ filename: 'report.pdf', mimeType: 'application/pdf' }],
    acceptanceCriteria: [],
    comments: [],
    assigneeAccountId: 'user-1',
  };
  assert.equal(evaluateEvidence(base).verdict, VERDICTS.CLAIMED_ONLY);
  const corroborated = evaluateEvidence({
    ...base,
    comments: [
      { author: 'Reviewer', authorAccountId: 'user-2', text: 'Verified the report.', created: null },
    ],
  });
  assert.equal(corroborated.verdict, VERDICTS.PROVEN);
});
