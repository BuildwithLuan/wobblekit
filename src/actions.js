// Rovo action: returns the structured evidence bundle for one Jira issue.
// The agent prompt (prompts/agent-prompt.md) turns this into a claim-by-claim
// verdict table. The deterministic evaluation is included so the agent can
// cross-check its reading against the same rules the panel uses.

import { collectEvidence } from './core/collect.js';
import { evaluateEvidence } from './core/evaluate.js';
import { collectProjectIssues } from './core/collectProject.js';
import { summarizeBlackBox } from './core/blackbox.js';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/i;

export async function getEvidenceBundle(payload) {
  const inputKey = payload?.issueKey?.trim();
  // Deterministic context (issue view) beats LLM-extracted input when the
  // input does not look like an issue key.
  const contextKey = payload?.context?.jira?.issueKey;
  const issueKey =
    inputKey && ISSUE_KEY_PATTERN.test(inputKey)
      ? inputKey.toUpperCase()
      : contextKey
        ? String(contextKey)
        : null;

  if (!issueKey) {
    return {
      error:
        'No Jira issue key was provided and the conversation is not in the context of an issue. Ask the user which issue to check (for example PROVE-1).',
    };
  }

  try {
    const evidence = await collectEvidence(issueKey);
    return {
      issue: {
        key: evidence.issueKey,
        summary: evidence.summary,
        issueType: evidence.issueType,
        status: evidence.statusName,
        resolution: evidence.resolution,
        assignee: evidence.assignee,
        reporter: evidence.reporter,
        description: evidence.description,
      },
      acceptanceCriteria: evidence.acceptanceCriteria,
      subtasks: evidence.subtasks,
      blockers: evidence.blockers,
      remoteLinks: evidence.remoteLinks,
      attachments: evidence.attachments,
      recentComments: evidence.comments,
      deterministicEvaluation: evaluateEvidence(evidence),
      notes: [
        'A remote link proves a link exists, not that its contents were verified.',
        'Pull-request merge state is not available; never claim a PR is merged from this bundle.',
      ],
    };
  } catch (error) {
    return { error: `Could not collect evidence for ${issueKey}: ${error.message}` };
  }
}

// Rovo action: project-level WobbleKit summary for replay narration.
// The agent turns the signal timeline into a causal chain; it must not
// invent signals that are not in this bundle.
export async function getProjectBlackBox(payload) {
  const projectKey = payload?.projectKey?.trim()?.toUpperCase();
  if (!projectKey) {
    return {
      error:
        'No Jira project key was provided. Ask the user which project to replay (for example MOBL).',
    };
  }

  try {
    const issues = await collectProjectIssues(projectKey);
    const summary = summarizeBlackBox(issues);
    return {
      projectKey,
      issueCount: summary.issueCount,
      openCount: summary.openCount,
      doneCount: summary.doneCount,
      signals: summary.signals,
      soleKnowledgeAreas: summary.soleKnowledgeAreas,
      // Cap the timeline so the agent gets the most recent signals.
      timeline: summary.timeline.slice(-60),
      concentration: summary.concentration.map((a) => ({
        area: a.area,
        issueCount: a.issueCount,
        hhi: a.hhi,
        soleKnower: a.soleKnower,
        people: a.people.map((p) => p.name),
      })),
      notes: [
        'Knowledge concentration is approximated from current assignee distribution, not from who truly knows an area.',
        'Decision extraction is pattern-based; a missing decision signal does not prove no decision was made.',
        'Replay only signals present in the timeline. Do not invent dates, causes, or people.',
      ],
    };
  } catch (error) {
    return { error: `Could not load WobbleKit for ${projectKey}: ${error.message}` };
  }
}
