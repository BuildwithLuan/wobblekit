import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blackBoxCitations,
  evidenceCitations,
  verifyCitations,
} from '../src/core/citations.js';

const timeline = [
  {
    at: '2026-11-01T09:00:00.000+0900',
    kind: 'scope-added',
    issueKey: 'MOBL-62',
    detail: 'MOBL-62 added to scope: Migrate checkout gateway',
  },
  {
    at: '2026-11-12T09:00:00.000+0900',
    kind: 'decision-reversal',
    issueKey: 'MOBL-62',
    detail: 'Decision reversed on MOBL-62: use the new gateway instead of the old one',
  },
  {
    at: '2026-11-15T09:00:00.000+0900',
    kind: 'reopened',
    issueKey: 'MOBL-63',
    detail: 'MOBL-63 reopened: Done → In Progress',
  },
];

const areas = [
  { area: 'payments', primary: 'Yeonwoong Kim', backup: null, soleKnower: 'Yeonwoong Kim' },
  { area: 'docs', primary: 'Mitch Davis', backup: 'Alana Grant', soleKnower: null },
];

test('blackBoxCitations assigns stable IDs and marks key signals', () => {
  const { citations, timeline: annotated, knowledgeAreas } = blackBoxCitations({
    timeline,
    knowledgeAreas: areas,
  });
  assert.deepEqual(
    citations.map((c) => c.id),
    ['sig-1', 'sig-2', 'sig-3', 'area-1', 'area-2'],
  );
  assert.equal(annotated[1].citationId, 'sig-2');
  assert.equal(knowledgeAreas[0].citationId, 'area-1');
  const key = citations.filter((c) => c.key).map((c) => c.id);
  assert.deepEqual(key, ['sig-2', 'sig-3', 'area-1']);
  assert.equal(citations[1].date, '2026-11-12');
  assert.equal(citations[1].issueKey, 'MOBL-62');
});

test('evidenceCitations covers verdict, failing signals, and guard warnings', () => {
  const { citations, evaluation, decisionWarnings } = evidenceCitations({
    issueKey: 'MOBL-58',
    evaluation: {
      verdict: 'Contradicted',
      headline: 'Marked Done, but subtask MOBL-59 is still In Progress.',
      signals: [
        { key: 'subtasks', label: 'Subtasks complete', state: 'fail', detail: 'MOBL-59 (In Progress)' },
        { key: 'artifacts', label: 'Evidence attached or linked', state: 'pass', detail: '1 linked artifact(s)' },
      ],
    },
    decisionWarnings: [
      {
        decisionIssueKey: 'MOBL-62',
        created: '2026-11-12T09:00:00.000+0900',
        message: 'This issue resembles a direction the team already turned away from: "the old gateway" (recorded on MOBL-62).',
      },
    ],
  });
  assert.deepEqual(
    citations.map((c) => c.id),
    ['verdict-1', 'sig-1', 'sig-2', 'guard-1'],
  );
  assert.equal(evaluation.citationId, 'verdict-1');
  assert.equal(decisionWarnings[0].citationId, 'guard-1');
  // Failing signal and guard warning are key; passing signal is not.
  assert.deepEqual(
    citations.filter((c) => c.key).map((c) => c.id),
    ['verdict-1', 'sig-1', 'guard-1'],
  );
  assert.ok(citations[1].issueKeys.includes('MOBL-59'));
});

test('verifyCitations passes a fully cited draft', () => {
  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const narrative = [
    'MOBL first showed it on 2026-11-12, when the gateway decision was reversed on MOBL-62 [sig-2].',
    'MOBL-63 reopened on 2026-11-15 [sig-3].',
    'Payments is sole knowledge held by one person [area-1].',
  ].join('\n');
  const result = verifyCitations({ narrative, citations });
  assert.equal(result.ok, true);
  assert.deepEqual(result.unknownIds, []);
  assert.deepEqual(result.uncitedKeyCitations, []);
});

test('verifyCitations flags unknown IDs, uncited key signals, and uncited claims', () => {
  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const narrative = [
    'The wobble started on 2026-11-12 [sig-2].',
    'MOBL-99 was cancelled on 2026-12-01.',
    'A deploy freeze caused the stall [sig-42].',
  ].join('\n');
  const result = verifyCitations({ narrative, citations });
  assert.equal(result.ok, false);
  assert.deepEqual(result.unknownIds, ['sig-42']);
  assert.deepEqual(
    result.uncitedKeyCitations.map((c) => c.id),
    ['sig-3', 'area-1'],
  );
  assert.equal(result.uncitedFactClaims.length, 1);
  assert.match(result.uncitedFactClaims[0], /MOBL-99/);
});

test('verifyCitations flags date and issue-key mismatches', () => {
  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const narrative = [
    'The gateway decision was reversed on 2026-11-20 on MOBL-62 [sig-2].',
    'MOBL-63 reopened [sig-3].',
    'Payments has no backup [area-1].',
    'The reversal hit MOBL-77 hardest [sig-2].',
  ].join('\n');
  const result = verifyCitations({ narrative, citations });
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 2);
  assert.match(result.mismatches[0].problem, /2026-11-20/);
  assert.match(result.mismatches[1].problem, /MOBL-77/);
});

// Real MOBL signals, 2026-12-16: sig-54 is MOBL-65 "Update onboarding
// docs" added to scope; sig-60 is MOBL-67 "Keep checkout traffic on
// the old gateway for stability" added to scope. The live draft wrote
// the old-gateway content with MOBL-65's key next to [sig-60] and the
// verifier passed it.
const realCitations = [
  {
    id: 'sig-54', kind: 'scope-added', issueKey: 'MOBL-65',
    issueKeys: ['MOBL-65'], date: '2026-12-15', key: false,
    summary: 'MOBL-65 added to scope: Update onboarding docs',
  },
  {
    id: 'sig-60', kind: 'scope-added', issueKey: 'MOBL-67',
    issueKeys: ['MOBL-67'], date: '2026-12-15', key: false,
    summary: 'MOBL-67 added to scope: Keep checkout traffic on the old gateway for stability',
  },
];

test('verifyCitations catches the live MOBL-65/sig-60 key swap', () => {
  const narrative =
    '2026-12-15: New scope was added to revert the direction, keeping traffic on the old gateway for stability (MOBL-65) [sig-60]';
  const result = verifyCitations({ narrative, citations: realCitations });
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 1);
  assert.match(result.mismatches[0].problem, /MOBL-65/);
});

test('verifyCitations catches a bound key even when another citation allows it', () => {
  // The union hole: sig-54 in the same sentence allows MOBL-65, but
  // the key is written next to [sig-60], which is about MOBL-67.
  const narrative =
    '2026-12-15: New scope was added to revert the direction, keeping traffic on the old gateway for stability (MOBL-65) [sig-60], alongside the onboarding update [sig-54].';
  const result = verifyCitations({ narrative, citations: realCitations });
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 1);
  assert.match(result.mismatches[0].problem, /written next to \[sig-60\]/);
  assert.match(result.mismatches[0].problem, /MOBL-67/);
});

test('verifyCitations catches content swapped onto the right key and date', () => {
  // Key and date match sig-54; the content describes sig-60.
  const narrative =
    '2026-12-15: New scope was added to revert the direction, keeping traffic on the old gateway for stability (MOBL-65) [sig-54]';
  const result = verifyCitations({ narrative, citations: realCitations });
  assert.equal(result.ok, false);
  assert.equal(result.mismatches.length, 1);
  assert.match(result.mismatches[0].problem, /shares 0 content keyword/);
});

test('verifyCitations passes the corrected sentence and paraphrases', () => {
  const corrected =
    '2026-12-15: New scope was added to revert the direction, keeping traffic on the old gateway for stability (MOBL-67) [sig-60]';
  assert.deepEqual(
    verifyCitations({ narrative: corrected, citations: realCitations }).mismatches,
    [],
  );

  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const paraphrases = [
    // Multi-citation sentence: each key sits next to its own citation.
    'MOBL-62 decision reversed [sig-2], and MOBL-63 reopened [sig-3].',
    // Comparative reference plus a paraphrased event.
    'Unlike MOBL-62 [sig-2], MOBL-63 went back to In Progress on 2026-11-15 [sig-3].',
    // Synthesis without a date or key is not keyword-checked.
    'Together these signals show the project wobbling [sig-2].',
    // Korean sentence citing an English summary is not judged lexically.
    'MOBL-63은 2026-11-15에 다시 열렸습니다 [sig-3].',
  ];
  for (const narrative of paraphrases) {
    assert.deepEqual(
      verifyCitations({ narrative, citations }).mismatches,
      [],
      narrative,
    );
  }
});

test('verifyCitations accepts declared IDs alongside inline ones', () => {
  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const result = verifyCitations({
    narrative: 'The decision was reversed [sig-2]. An issue reopened [sig-3].',
    citationIds: ['area-1'],
    citations,
  });
  assert.equal(result.ok, true);
});

// External review, 2026-12-17: the verifier passed a sentence that
// flipped the verdict, because "done" alone counted as keyword
// overlap with the Contradicted summary.
const verdictCitations = () =>
  evidenceCitations({
    issueKey: 'MOBL-58',
    evaluation: {
      verdict: 'Contradicted',
      headline: 'Marked Done, but subtask MOBL-59 is still In Progress.',
      signals: [
        { key: 'subtasks', label: 'Subtasks complete', state: 'fail', detail: 'MOBL-59 (In Progress)' },
      ],
    },
    decisionWarnings: [],
  }).citations;

const citedTail = ' The subtasks check failed for MOBL-59 [sig-1].';

test('verifyCitations catches a flipped verdict', () => {
  const result = verifyCitations({
    narrative: 'MOBL-58 is Proven and done [verdict-1].' + citedTail,
    citations: verdictCitations(),
  });
  assert.equal(result.ok, false);
  assert.ok(result.mismatches.some((m) => /states verdict "Proven".*is "Contradicted"/.test(m.problem)));
});

test('verifyCitations catches a negated verdict', () => {
  for (const sentence of [
    'MOBL-58 is not Contradicted, it is done [verdict-1].',
    "MOBL-58 isn't Contradicted [verdict-1].",
    'MOBL-58은 Contradicted가 아니다 [verdict-1].',
  ]) {
    const result = verifyCitations({
      narrative: sentence + citedTail,
      citations: verdictCitations(),
    });
    assert.equal(result.ok, false, sentence);
    assert.ok(result.mismatches.some((m) => /negates the actual verdict/.test(m.problem)), sentence);
  }
});

test('verifyCitations catches Korean verdict flips and missing verdict names', () => {
  for (const sentence of [
    'MOBL-58은 Proven 상태로 완료됐다 [verdict-1].',
    'MOBL-58은 완료됐다 [verdict-1].',
    'MOBL-58 is done [verdict-1].',
  ]) {
    const result = verifyCitations({
      narrative: sentence + citedTail,
      citations: verdictCitations(),
    });
    assert.equal(result.ok, false, sentence);
  }
});

test('verifyCitations passes the verdict stated exactly, English or Korean', () => {
  for (const sentence of [
    'MOBL-58 is Contradicted: subtask MOBL-59 is still In Progress [verdict-1].',
    'MOBL-58은 Contradicted 판정이며, 하위 작업 MOBL-59가 아직 진행 중이다 [verdict-1].',
    'MOBL-58 is not Proven; it is Contradicted [verdict-1].',
  ]) {
    const result = verifyCitations({
      narrative: sentence + citedTail,
      citations: verdictCitations(),
    });
    assert.deepEqual(result.mismatches, [], sentence);
    assert.equal(result.ok, true, sentence);
  }
});

test('verifyCitations catches a swapped person name', () => {
  const { citations } = blackBoxCitations({ timeline, knowledgeAreas: areas });
  const result = verifyCitations({
    narrative:
      'The gateway decision was reversed on MOBL-62 [sig-2]. MOBL-63 reopened [sig-3]. ' +
      'Payments is sole knowledge held by Mitch Davis [area-1].',
    citations,
  });
  assert.equal(result.ok, false);
  assert.ok(result.mismatches.some((m) => /names "Mitch Davis"/.test(m.problem)));
});
