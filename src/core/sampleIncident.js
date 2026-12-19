// "Replay a sample incident": a fictional 21-day project that wobbles,
// for judges and first-time users on a site with no history yet.
//
// Pure data plus the same analysis functions the real project page uses
// (summarizeBlackBox, simulateLeave, evaluateEvidence). Nothing here is
// special-cased: the sample is normalized issues in exactly the shape
// collectProject.js produces, and every number shown for it is computed,
// not scripted. Only the day-by-day story list is written by hand, so a
// reader knows what to look for; the replay must find it on its own.
//
// The sample is always labelled as a sample (sample: true, project key
// SAMPLE) so it can never be mistaken for the user's project.

import { simulateLeave, summarizeBlackBox } from './blackbox.js';
import { evaluateEvidence } from './evaluate.js';

export const SAMPLE_PROJECT_KEY = 'SAMPLE';
const START = Date.UTC(2026, 9, 1); // Day 1 = 2026-10-01 (fixed, deterministic)

// ISO timestamp for day N (1-based) at hh:mm UTC.
export function sampleDay(n, hh = 9, mm = 0) {
  return new Date(START + (n - 1) * 86400000 + (hh * 60 + mm) * 60000).toISOString();
}
const dayDate = (n) => sampleDay(n).slice(0, 10);

const move = (day, hh, author, from, to) => ({
  created: sampleDay(day, hh),
  author,
  items: [{ field: 'status', fromString: from, toString: to }],
});
const blockedBy = (day, hh, author, key) => ({
  created: sampleDay(day, hh),
  author,
  items: [{ field: 'Link', fromString: null, toString: `This issue is blocked by ${key}` }],
});
const comment = (day, hh, author, text, accountId = null) => ({
  author,
  authorAccountId: accountId,
  created: sampleDay(day, hh),
  updated: sampleDay(day, hh),
  edited: false,
  dateConfidence: 'exact',
  dateSource: 'comment-created',
  text,
});

const base = (overrides) => ({
  issueType: 'Story',
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
  assignee: null,
  assigneeAccountId: null,
  reporter: 'Priya (PM)',
  created: sampleDay(1),
  updated: sampleDay(1),
  duedate: null,
  components: [],
  labels: [],
  description: '',
  comments: [],
  blockers: [],
  changelog: [],
  ...overrides,
});

export function sampleIncidentIssues() {
  return [
    base({
      key: 'SAMPLE-1',
      summary: 'Release 1.4 — new checkout',
      components: ['release'],
      assignee: 'Jae',
      assigneeAccountId: 'acc-jae',
      statusName: 'Delayed',
      duedate: dayDate(20),
      updated: sampleDay(21, 11),
      blockers: [{ key: 'SAMPLE-9', summary: 'Gateway fallback toggle', statusCategory: 'indeterminate' }],
      changelog: [
        move(2, 10, 'Jae', 'To Do', 'In Progress'),
        blockedBy(21, 10, 'Jae', 'SAMPLE-9'),
        move(21, 11, 'Jae', 'In Progress', 'Delayed'),
      ],
      comments: [
        comment(21, 11, 'Jae', 'Release 1.4 slipped to next sprint: the gateway fallback is still waiting in review.', 'acc-jae'),
      ],
    }),
    base({
      key: 'SAMPLE-2',
      summary: 'Choose payment gateway',
      components: ['payments'],
      assignee: 'Mina',
      assigneeAccountId: 'acc-mina',
      statusName: 'Done',
      statusCategory: 'done',
      updated: sampleDay(8, 10),
      changelog: [
        move(2, 11, 'Mina', 'To Do', 'In Progress'),
        move(4, 15, 'Mina', 'In Progress', 'Done'),
      ],
      comments: [
        comment(4, 14, 'Priya (PM)', 'Decision: use the new GatewayX for all checkout traffic.', 'acc-priya'),
        comment(
          8,
          10,
          'Priya (PM)',
          'Decision reversed: stay on the legacy gateway instead of GatewayX. This supersedes the Day 4 decision.',
          'acc-priya',
        ),
      ],
    }),
    base({
      key: 'SAMPLE-3',
      summary: 'Legacy gateway adapter',
      components: ['payments'],
      assignee: 'Mina',
      assigneeAccountId: 'acc-mina',
      created: sampleDay(8, 13),
      updated: sampleDay(9, 9),
      changelog: [move(9, 9, 'Mina', 'To Do', 'In Progress')],
    }),
    base({
      key: 'SAMPLE-4',
      summary: 'Checkout retry flow',
      components: ['payments'],
      assignee: 'Mina',
      assigneeAccountId: 'acc-mina',
      updated: sampleDay(10, 16),
      blockers: [{ key: 'SAMPLE-3', summary: 'Legacy gateway adapter', statusCategory: 'indeterminate' }],
      changelog: [
        move(3, 9, 'Mina', 'To Do', 'In Progress'),
        blockedBy(10, 16, 'Mina', 'SAMPLE-3'),
      ],
    }),
    base({
      key: 'SAMPLE-5',
      summary: 'Refund webhook',
      components: ['payments'],
      assignee: 'Mina',
      assigneeAccountId: 'acc-mina',
      updated: sampleDay(14, 10),
      changelog: [
        move(2, 9, 'Mina', 'To Do', 'In Progress'),
        move(10, 9, 'Mina', 'In Progress', 'In Review'),
        move(12, 9, 'Mina', 'In Review', 'Done'),
        move(14, 10, 'Sam (QA)', 'Done', 'In Progress'),
      ],
      comments: [
        comment(12, 9, 'Mina', 'Tested locally, works. Can you verify?', 'acc-mina'),
        comment(13, 16, 'Sam (QA)', 'Not tested on staging. Do not release.', 'acc-sam'),
      ],
    }),
    base({
      key: 'SAMPLE-6',
      summary: 'Cart totals rounding',
      components: ['cart'],
      assignee: 'Jae',
      assigneeAccountId: 'acc-jae',
      statusName: 'Done',
      statusCategory: 'done',
      updated: sampleDay(4, 9),
      changelog: [
        move(2, 9, 'Jae', 'To Do', 'In Progress'),
        move(3, 9, 'Jae', 'In Progress', 'In Review'),
        move(4, 9, 'Ana', 'In Review', 'Done'),
      ],
    }),
    base({
      key: 'SAMPLE-7',
      summary: 'Address form validation',
      components: ['cart'],
      assignee: 'Jae',
      assigneeAccountId: 'acc-jae',
      statusName: 'Done',
      statusCategory: 'done',
      updated: sampleDay(6, 9),
      changelog: [
        move(3, 12, 'Jae', 'To Do', 'In Progress'),
        move(5, 9, 'Jae', 'In Progress', 'In Review'),
        move(6, 9, 'Ana', 'In Review', 'Done'),
      ],
    }),
    base({
      key: 'SAMPLE-8',
      summary: 'Payment error copy',
      components: ['cart'],
      assignee: 'Ana',
      assigneeAccountId: 'acc-ana',
      statusName: 'Done',
      statusCategory: 'done',
      updated: sampleDay(12, 9),
      changelog: [
        move(7, 9, 'Ana', 'To Do', 'In Progress'),
        move(9, 9, 'Ana', 'In Progress', 'In Review'),
        move(12, 9, 'Jae', 'In Review', 'Done'),
      ],
    }),
    base({
      key: 'SAMPLE-9',
      summary: 'Gateway fallback toggle',
      components: ['payments'],
      assignee: 'Mina',
      assigneeAccountId: 'acc-mina',
      statusName: 'In Review',
      created: sampleDay(8, 14),
      duedate: dayDate(20),
      updated: sampleDay(17, 9),
      changelog: [
        move(11, 9, 'Mina', 'To Do', 'In Progress'),
        move(17, 9, 'Mina', 'In Progress', 'In Review'),
      ],
    }),
  ];
}

// Hand-written story beats: what a reader should be able to find. The
// analysis below them is computed from the issues, not from this list.
export const SAMPLE_STORY = [
  { day: 1, date: dayDate(1), text: 'Project starts: release, payments and cart work is created.' },
  { day: 4, date: dayDate(4), text: 'Technical decision on SAMPLE-2: use the new GatewayX.' },
  { day: 8, date: dayDate(8), text: 'Decision reversed: back to the legacy gateway.' },
  { day: 10, date: dayDate(10), text: 'SAMPLE-4 blocked by the new legacy adapter (SAMPLE-3).' },
  { day: 12, date: dayDate(12), text: 'SAMPLE-5 marked Done with only the assignee\u2019s own test and a question.' },
  { day: 14, date: dayDate(14), text: 'QA reopens SAMPLE-5.' },
  { day: 18, date: dayDate(18), text: 'Mina, the only payments holder, starts two weeks of leave.' },
  { day: 21, date: dayDate(21), text: 'Release 1.4 slips: blocked behind Mina\u2019s open review.' },
];

// The Day 12 and Day 13 snapshots of SAMPLE-5's Done claim, as ProveDone
// evidence bundles, evaluated with the real verdict rules.
export function sampleDoneClaimSnapshots() {
  const issue = sampleIncidentIssues().find((i) => i.key === 'SAMPLE-5');
  const evidenceAt = (day, comments) => ({
    issueKey: issue.key,
    summary: issue.summary,
    statusName: 'Done',
    statusCategory: 'done',
    assigneeAccountId: issue.assigneeAccountId,
    subtasks: [],
    blockers: [],
    remoteLinks: [],
    attachments: [{ filename: 'local-test.png', mimeType: 'image/png', created: sampleDay(12, 9) }],
    acceptanceCriteria: [],
    comments: comments.filter((c) => new Date(c.created).getTime() <= new Date(sampleDay(day, 23, 59)).getTime()),
  });
  return [12, 13].map((day) => ({
    day,
    date: dayDate(day),
    issueKey: issue.key,
    evaluation: evaluateEvidence(evidenceAt(day, issue.comments)),
  }));
}

export const SAMPLE_LEAVE = { person: 'Mina', from: dayDate(18), to: dayDate(31) };

// Everything the project page shows for the sample, computed by the same
// functions as a real replay.
export function replaySampleIncident() {
  const issues = sampleIncidentIssues();
  return {
    sample: true,
    projectKey: SAMPLE_PROJECT_KEY,
    summary: summarizeBlackBox(issues, { limit: null, truncated: false, total: issues.length }),
    issues,
    story: SAMPLE_STORY,
    doneClaims: sampleDoneClaimSnapshots(),
    leave: {
      ...SAMPLE_LEAVE,
      simulation: simulateLeave(issues, SAMPLE_LEAVE.person, SAMPLE_LEAVE.from, SAMPLE_LEAVE.to),
    },
  };
}
