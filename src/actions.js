// Rovo actions: structured bundles for narration, plus citation
// verification of the agent's draft.
//
// The agent prompt (prompts/agent-prompt.md) turns bundles into a
// claim-by-claim verdict table or a dated signal replay. Every signal, verdict,
// and warning carries a citation ID (src/core/citations.js); before
// answering, the agent passes its draft to verify-citations, which
// recomputes the same bundle server-side and checks the draft against it.
// The agent never supplies the ground truth it is checked against.

import { collectEvidence } from './core/collect.js';
import { evaluateEvidence } from './core/evaluate.js';
import {
  collectProjectIssues,
  collectProjectIssuesWithMeta,
  GUARD_MAX_ISSUES,
} from './core/collectProject.js';
import {
  decisionGuard,
  extractDecisions,
  summarizeBlackBox,
} from './core/blackbox.js';
import {
  blackBoxCitations,
  evidenceCitations,
  verifyCitations,
} from './core/citations.js';

// Decision Guard warnings for one issue, from the project's recent
// decision records. Degrades to [] on failure.
async function decisionWarningsFor(evidence) {
  if (!evidence.projectKey) return [];
  try {
    const issues = await collectProjectIssues(evidence.projectKey, {
      limit: GUARD_MAX_ISSUES,
    });
    const decisions = issues.flatMap((i) => extractDecisions(i));
    return decisionGuard(
      {
        key: evidence.issueKey,
        summary: evidence.summary,
        description: evidence.description,
        comments: evidence.comments,
      },
      decisions,
    );
  } catch {
    return [];
  }
}

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/i;

function resolveIssueKey(payload) {
  const inputKey = payload?.issueKey?.trim();
  // Deterministic context (issue view) beats LLM-extracted input when the
  // input does not look like an issue key.
  const contextKey = payload?.context?.jira?.issueKey;
  return inputKey && ISSUE_KEY_PATTERN.test(inputKey)
    ? inputKey.toUpperCase()
    : contextKey
      ? String(contextKey)
      : null;
}

async function evidenceBundle(issueKey) {
  const evidence = await collectEvidence(issueKey);
  const evaluation = evaluateEvidence(evidence);
  const warnings = await decisionWarningsFor(evidence);
  const cited = evidenceCitations({
    issueKey: evidence.issueKey,
    evaluation,
    decisionWarnings: warnings,
  });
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
    deterministicEvaluation: cited.evaluation,
    decisionWarnings: cited.decisionWarnings,
    citations: cited.citations,
    notes: [
      'A remote link or attachment proves it exists, not that its contents were verified. Proven requires an artifact plus checked criteria or an independent (non-assignee) verification comment; an attachment alone is Claimed only. Verification comments are classified (verified / rejected / not verified / requested): negations, questions and requests are not sign-offs, the latest decisive record wins, and a rejection on a Done or In Review issue makes it Contradicted. The assignee\'s own "verified" is supporting context only.',
      'Pull-request merge state is not available; never claim a PR is merged from this bundle.',
      'Cite every factual claim with its citation ID (for example [verdict-1], [sig-2], [guard-1]), then pass the draft to verify-citations before answering.',
    ],
  };
}

export async function getEvidenceBundle(payload) {
  const issueKey = resolveIssueKey(payload);
  if (!issueKey) {
    return {
      error:
        'No Jira issue key was provided and the conversation is not in the context of an issue. Ask the user which issue to check (for example PROVE-1).',
    };
  }
  try {
    return await evidenceBundle(issueKey);
  } catch (error) {
    return { error: `Could not collect evidence for ${issueKey}: ${error.message}` };
  }
}

// Project-level WobbleKit summary for replay narration. The agent turns
// the signal timeline into a dated replay; it must not invent signals
// that are not in this bundle.
async function blackBoxBundle(projectKey) {
  const collected = await collectProjectIssuesWithMeta(projectKey);
  const summary = summarizeBlackBox(collected.issues, collected);
  // Cap the timeline so the agent gets the most recent signals, but
  // never cap away the earliest-visible signal the replay must lead with.
  let timeline = summary.timeline.slice(-60);
  // Fall back to the first isolated signal so the agent can still cite it.
  const earliest = summary.earliestVisible?.at
    ? summary.earliestVisible
    : summary.earliestVisible?.firstSignal;
  if (
    earliest?.at &&
    !timeline.some(
      (e) => e.at === earliest.at && e.kind === earliest.kind && e.issueKey === earliest.issueKey,
    )
  ) {
    const event = summary.timeline.find(
      (e) => e.at === earliest.at && e.kind === earliest.kind && e.issueKey === earliest.issueKey,
    );
    if (event) timeline = [event, ...timeline];
  }
  const knowledgeAreas = summary.knowledgeMap.areas.map((a) => ({
    area: a.area,
    primary: a.primary?.name || null,
    backup: a.backup?.name || null,
    soleKnower: a.soleKnower,
    issueCount: a.issueCount,
    openCount: a.openCount,
  }));
  const cited = blackBoxCitations({ timeline, knowledgeAreas });
  return {
    projectKey,
    issueCount: summary.issueCount,
    collection: summary.collection,
    decisionCount: summary.decisionCount,
    openCount: summary.openCount,
    doneCount: summary.doneCount,
    signals: summary.signals,
    soleKnowledgeAreas: summary.soleKnowledgeAreas,
    earliestVisible: summary.earliestVisible,
    reversalImpact: summary.reversalImpact,
    timeline: cited.timeline,
    knowledgeMap: {
      areas: cited.knowledgeAreas,
      people: summary.knowledgeMap.people.map((p) => ({
        name: p.name,
        soleAreaCount: p.soleAreaCount,
        openIssueCount: p.openIssueCount,
        areas: p.areas.map((x) => `${x.area} (${x.role})`),
      })),
    },
    concentration: summary.concentration.map((a) => ({
      area: a.area,
      issueCount: a.issueCount,
      hhi: a.hhi,
      soleKnower: a.soleKnower,
      people: a.people.map((p) => p.name),
    })),
    citations: cited.citations,
    notes: [
      'Knowledge concentration is approximated from assignee distribution (weight 1 per issue) plus comment authorship (0.25 per issue commented on), not from who truly knows an area.',
      'The replay covers the most recent issues only (see collection.count and collection.truncated); older signals may exist outside the window.',
      'Decision extraction is pattern-based; a missing decision signal does not prove no decision was made.',
      'Replay only signals present in the timeline. Do not invent dates, causes, or people.',
      'Lead with earliestVisible: it is computed deterministically from exact-dated core signals only (reversal, reopen, changelog-dated block). A wobble is a cluster: the first core signal that opens a 7-day window holding at least earliestVisible.cluster.threshold core signals, where the threshold is max(2, 2 x the typical week + 1). If earliestVisible.date is null and earliestVisible.isolated is true, say there is no wobble cluster in the window and name earliestVisible.firstSignal as an isolated signal, never as the start of a wobble. scopeSurgeDays are context only. Estimated-date signals (dateConfidence: estimated) must be described as approximate and never as the first visible date.',
      'reversalImpact compares the 7 days before and after each reversal (the reversal itself excluded): reopened, newBlocked, furtherReversals and the median review dwell time (reviewWaitMedianHours, review stays started in that window) are the headline metrics; signals is secondary context. It is a temporal comparison, not proof of causation; if sufficientData is false, say the windows are partial; if a reviewWaitMedianHours is null, do not claim a review-wait change.',
      'Cite every factual claim with its citation ID (for example [sig-3], [area-1]), then pass the draft to verify-citations before answering.',
    ],
  };
}

export async function getProjectBlackBox(payload) {
  const projectKey = payload?.projectKey?.trim()?.toUpperCase();
  if (!projectKey) {
    return {
      error:
        'No Jira project key was provided. Ask the user which project to replay (for example MOBL).',
    };
  }
  try {
    return await blackBoxBundle(projectKey);
  } catch (error) {
    return { error: `Could not load WobbleKit for ${projectKey}: ${error.message}` };
  }
}

// Deterministic check of a narrative draft against the bundle it claims
// to cite. The bundle is recomputed here from Jira, so the agent cannot
// pass its own ground truth. Citation IDs are positional within a
// bundle, so identical data reproduces identical IDs.
export async function verifyCitationsAction(payload) {
  const narrative = payload?.narrative?.trim();
  if (!narrative) {
    return {
      error:
        'No narrative draft was provided. Pass the full draft text, with citation IDs inline like [sig-3].',
    };
  }
  const declaredIds = String(payload?.citationIds || '')
    .split(/[,\s]+/)
    .map((id) => id.trim())
    .filter(Boolean);

  const projectKey = payload?.projectKey?.trim()?.toUpperCase();
  const issueKey = resolveIssueKey(payload);
  if (!projectKey && !issueKey) {
    return {
      error:
        'Provide projectKey (for a replay draft) or issueKey (for an evidence draft) so the citation set can be recomputed.',
    };
  }

  try {
    const bundle = projectKey
      ? await blackBoxBundle(projectKey)
      : await evidenceBundle(issueKey);
    const result = verifyCitations({
      narrative,
      citationIds: declaredIds,
      citations: bundle.citations,
    });
    return {
      ...result,
      checkedAgainst: projectKey
        ? { projectKey, citationCount: bundle.citations.length }
        : { issueKey, citationCount: bundle.citations.length },
    };
  } catch (error) {
    return { error: `Could not verify citations: ${error.message}` };
  }
}
