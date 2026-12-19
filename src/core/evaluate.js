// Deterministic readiness rules for ProveDone.
//
// Pure functions only: no Forge imports, no I/O. The same verdict logic runs
// in the issue panel, in the Rovo action, and in the unit tests.
//
// Input shape (produced by collect.js, mocked in tests):
// {
//   issueKey, summary, statusName, statusCategory, resolution,
//   subtasks: [{ key, summary, statusName, statusCategory }],
//   blockers: [{ key, summary, statusName, statusCategory }],   // issues blocking this one
//   remoteLinks: [{ title, url, kind }],
//   attachments: [{ filename, mimeType }],
//   acceptanceCriteria: [{ text, checked }],  // checked: true | false | null (no state)
//   comments: [{ author, authorAccountId, text, created, updated }],
//   assigneeAccountId
// }

import { readVerification, VERIFICATION_CLASSES } from './verification.js';

export const VERDICTS = {
  PROVEN: 'Proven',
  CLAIMED_ONLY: 'Claimed only',
  CONTRADICTED: 'Contradicted',
  NOT_READY: 'Not ready',
};

function isDoneCategory(statusCategory) {
  return statusCategory === 'done';
}

export function isDoneStatus(statusName, statusCategory) {
  if (isDoneCategory(statusCategory)) return true;
  return /^(done|resolved|closed|complete|completed)$/i.test((statusName || '').trim());
}

export function isInReviewStatus(statusName) {
  return /review/i.test(statusName || '');
}

export function evaluateEvidence(evidence) {
  const e = evidence || {};
  const subtasks = e.subtasks || [];
  const blockers = e.blockers || [];
  const remoteLinks = e.remoteLinks || [];
  const attachments = e.attachments || [];
  const criteria = e.acceptanceCriteria || [];
  const comments = e.comments || [];

  const done = isDoneStatus(e.statusName, e.statusCategory);
  const inReview = isInReviewStatus(e.statusName);

  const openSubtasks = subtasks.filter((s) => !isDoneStatus(s.statusName, s.statusCategory));
  const unresolvedBlockers = blockers.filter((b) => !isDoneStatus(b.statusName, b.statusCategory));
  const uncheckedCriteria = criteria.filter((c) => c.checked === false);
  const checkedCriteria = criteria.filter((c) => c.checked === true);
  const hasEvidenceArtifact = remoteLinks.length > 0 || attachments.length > 0;
  // Verification comments are read, not keyword-matched: negations,
  // questions, requests and rejections are told apart, and the latest
  // decisive record wins. Only an independent (non-assignee) sign-off
  // counts as an evidence kind; the assignee's own "verified" is shown
  // as supporting context and never makes Proven on its own.
  const verificationRead = readVerification(comments, e.assigneeAccountId);
  const verification =
    verificationRead.state === VERIFICATION_CLASSES.VERIFIED && verificationRead.independent
      ? verificationRead.latest
      : null;
  const selfVerification =
    verificationRead.state === VERIFICATION_CLASSES.VERIFIED && verificationRead.selfOnly
      ? verificationRead.latest
      : null;
  const rejection =
    verificationRead.state === VERIFICATION_CLASSES.REJECTED ? verificationRead.latest : null;
  const negatedVerification =
    verificationRead.state === VERIFICATION_CLASSES.UNVERIFIED ? verificationRead.latest : null;
  // Evidence kinds, for the Proven bar below. A link and an attachment
  // are the same kind — both only prove something exists, not that its
  // contents were checked — so they never corroborate each other.
  const criteriaEvidence =
    criteria.length > 0 && uncheckedCriteria.length === 0 && checkedCriteria.length > 0;

  const signals = [];
  const gaps = [];

  // --- Signal: blocking issues -------------------------------------------------
  if (unresolvedBlockers.length > 0) {
    signals.push({
      key: 'blockers',
      label: 'Blocking issues resolved',
      state: 'fail',
      detail: unresolvedBlockers.map((b) => `${b.key} (${b.statusName})`).join(', '),
    });
    gaps.push({
      key: 'blockers',
      severity: 1,
      title: `Resolve blocking issue ${unresolvedBlockers[0].key}`,
      detail: `${e.issueKey || 'This issue'} is blocked by ${unresolvedBlockers
        .map((b) => b.key)
        .join(', ')}, which is not done yet.`,
    });
  } else {
    signals.push({
      key: 'blockers',
      label: 'Blocking issues resolved',
      state: 'pass',
      detail: blockers.length > 0 ? 'All blockers are done' : 'No blocking issues',
    });
  }

  // --- Signal: subtasks ---------------------------------------------------------
  if (openSubtasks.length > 0) {
    signals.push({
      key: 'subtasks',
      label: 'Subtasks complete',
      state: 'fail',
      detail: openSubtasks.map((s) => `${s.key} (${s.statusName})`).join(', '),
    });
    gaps.push({
      key: 'subtasks',
      severity: 2,
      title: `Finish open subtask ${openSubtasks[0].key}`,
      detail: `Open subtasks remain: ${openSubtasks.map((s) => s.key).join(', ')}.`,
    });
  } else {
    signals.push({
      key: 'subtasks',
      label: 'Subtasks complete',
      state: 'pass',
      detail: subtasks.length > 0 ? `All ${subtasks.length} subtasks done` : 'No subtasks',
    });
  }

  // --- Signal: evidence artifacts ------------------------------------------------
  if (hasEvidenceArtifact) {
    const parts = [];
    if (remoteLinks.length > 0) parts.push(`${remoteLinks.length} linked artifact(s)`);
    if (attachments.length > 0) parts.push(`${attachments.length} attachment(s)`);
    signals.push({
      key: 'artifacts',
      label: 'Evidence attached or linked',
      state: 'pass',
      detail: `${parts.join(', ')} (existence only — contents not verified)`,
    });
  } else {
    signals.push({
      key: 'artifacts',
      label: 'Evidence attached or linked',
      state: 'fail',
      detail: 'No remote links and no attachments',
    });
    gaps.push({
      key: 'artifacts',
      severity: 3,
      title: 'Attach or link completion evidence',
      detail:
        'Link the artifact that proves completion (pull request, test report, Confluence page, deployment) or attach it to the issue.',
    });
  }

  // --- Signal: acceptance criteria ------------------------------------------------
  if (criteria.length === 0) {
    signals.push({
      key: 'criteria',
      label: 'Acceptance criteria',
      state: 'na',
      detail: 'No acceptance criteria section found in the description',
    });
  } else if (uncheckedCriteria.length > 0) {
    signals.push({
      key: 'criteria',
      label: 'Acceptance criteria checked',
      state: 'fail',
      detail: `${checkedCriteria.length}/${criteria.length} checked`,
    });
    gaps.push({
      key: 'criteria',
      severity: 4,
      title: 'Check off acceptance criteria with evidence',
      detail: `Unchecked: ${uncheckedCriteria.map((c) => c.text).join('; ')}`,
    });
  } else {
    signals.push({
      key: 'criteria',
      label: 'Acceptance criteria checked',
      state: 'pass',
      detail:
        checkedCriteria.length > 0
          ? `${checkedCriteria.length}/${criteria.length} checked`
          : `${criteria.length} criteria listed (no checkbox state)`,
    });
  }

  // --- Signal: verification comment ----------------------------------------------
  const quote = (record) => (record?.excerpt ? ` — “${record.excerpt}”` : '');
  const supersededNote = verificationRead.superseded.length
    ? ` (latest record; ${verificationRead.superseded.length} earlier conflicting record(s) superseded)`
    : '';
  if (rejection) {
    signals.push({
      key: 'verification',
      label: 'Verification noted in comments',
      state: 'fail',
      detail: `Rejected or failed per ${rejection.author}${quote(rejection)}${supersededNote}`,
    });
    gaps.push({
      key: 'verification',
      severity: 1,
      title: 'Resolve the rejected verification',
      detail: `The latest verification record is a rejection or failure by ${rejection.author}${quote(rejection)}. Fix it and get a new independent verification.`,
    });
  } else if (verification) {
    signals.push({
      key: 'verification',
      label: 'Verification noted in comments',
      state: 'pass',
      detail: `Verified by ${verification.author} (not the assignee)${quote(verification)}${supersededNote}`,
    });
  } else if (selfVerification) {
    signals.push({
      key: 'verification',
      label: 'Verification noted in comments',
      state: 'warn',
      detail: `Self-reported by the assignee ${selfVerification.author} — supporting only, not counted toward Proven${quote(selfVerification)}`,
    });
    gaps.push({
      key: 'verification',
      severity: 5,
      title: 'Get an independent verification comment',
      detail: 'Only the assignee has reported verification. Ask a reviewer to confirm the result in a comment, with a link to what they checked.',
    });
  } else {
    let detail = 'No comment mentions verification, testing, or approval';
    if (negatedVerification) {
      detail = `Latest record says not verified (${negatedVerification.author})${quote(negatedVerification)}${supersededNote}`;
    } else if (verificationRead.state === VERIFICATION_CLASSES.REQUESTED) {
      detail = `Verification requested, not given yet (${verificationRead.latest.author})${quote(verificationRead.latest)}`;
    }
    signals.push({
      key: 'verification',
      label: 'Verification noted in comments',
      state: 'warn',
      detail,
    });
    gaps.push({
      key: 'verification',
      severity: 5,
      title: 'Get an independent verification comment',
      detail: 'Ask a reviewer to confirm the result in a comment, with a link to what they checked.',
    });
  }

  // --- Verdict ---------------------------------------------------------------------
  // A Done (or In Review) claim whose latest verification record is a
  // rejection or failure is contradicted by the evidence, like an open
  // subtask or an unresolved blocker.
  const contradicted =
    (done || inReview) &&
    (openSubtasks.length > 0 || unresolvedBlockers.length > 0 || Boolean(rejection));
  // Proven needs corroboration: an artifact (link/attachment — mere
  // existence) plus at least one independent kind of evidence, checked
  // acceptance criteria or an independent verification comment (the
  // assignee's self-report does not count). A single random.txt
  // attachment is "evidence attached", not proof, and stays Claimed only.
  const evidenceKinds = [
    hasEvidenceArtifact ? 'artifact' : null,
    criteriaEvidence ? 'criteria' : null,
    verification ? 'verification' : null,
  ].filter(Boolean);
  const proven =
    done &&
    openSubtasks.length === 0 &&
    unresolvedBlockers.length === 0 &&
    uncheckedCriteria.length === 0 &&
    hasEvidenceArtifact &&
    evidenceKinds.length >= 2;

  let verdict;
  if (contradicted) {
    verdict = VERDICTS.CONTRADICTED;
  } else if (proven) {
    verdict = VERDICTS.PROVEN;
  } else if (done) {
    verdict = VERDICTS.CLAIMED_ONLY;
  } else {
    verdict = VERDICTS.NOT_READY;
  }

  // --- Headline: the one line that changes the conclusion ---------------------------
  let headline;
  if (unresolvedBlockers.length > 0 && (done || inReview)) {
    headline = `Marked ${e.statusName}, but blocker ${unresolvedBlockers[0].key} is still ${unresolvedBlockers[0].statusName}.`;
  } else if (openSubtasks.length > 0 && (done || inReview)) {
    headline = `Marked ${e.statusName}, but subtask ${openSubtasks[0].key} is still ${openSubtasks[0].statusName}.`;
  } else if (rejection && (done || inReview)) {
    headline = `Marked ${e.statusName}, but the latest verification record is a rejection by ${rejection.author}${rejection.excerpt ? quote(rejection) : '.'}`;
  } else if (done && !hasEvidenceArtifact) {
    headline = 'Marked Done, but no evidence is attached or linked. Done is only a claim here.';
  } else if (done && verdict === VERDICTS.CLAIMED_ONLY && hasEvidenceArtifact) {
    headline =
      selfVerification
        ? 'Evidence is attached, but only the assignee reported verifying it: a self-report supports, it does not prove.'
        : 'Evidence is attached, but existence is not proof: no checked acceptance criteria and no independent verification comment corroborate it.';
  } else if (uncheckedCriteria.length > 0 && (done || inReview)) {
    headline = `${uncheckedCriteria.length} acceptance criteria are still unchecked: “${uncheckedCriteria[0].text}”`;
  } else if (verdict === VERDICTS.PROVEN && !verification) {
    headline = 'Evidence is attached and acceptance criteria are checked; contents of links/attachments were not verified.';
  } else if (verdict === VERDICTS.PROVEN) {
    headline = 'Done, and the evidence backs it up.';
  } else if (!done && gaps.length > 0) {
    headline = `Not done yet. Biggest gap: ${gaps.slice().sort((a, b) => a.severity - b.severity)[0].title.toLowerCase()}.`;
  } else {
    headline = 'No gaps found.';
  }

  const applicable = signals.filter((s) => s.state !== 'na');
  const passed = applicable.filter((s) => s.state === 'pass').length;
  const score = applicable.length === 0 ? 0 : Math.round((passed / applicable.length) * 100);

  return {
    verdict,
    headline,
    score,
    statusName: e.statusName || null,
    isDone: done,
    isInReview: inReview,
    signals,
    gaps: gaps.sort((a, b) => a.severity - b.severity),
    counts: {
      subtasks: subtasks.length,
      openSubtasks: openSubtasks.length,
      blockers: blockers.length,
      unresolvedBlockers: unresolvedBlockers.length,
      remoteLinks: remoteLinks.length,
      attachments: attachments.length,
      criteria: criteria.length,
      checkedCriteria: checkedCriteria.length,
      uncheckedCriteria: uncheckedCriteria.length,
      comments: comments.length,
      evidenceKinds: evidenceKinds.length,
    },
    evidenceKinds,
    verification: {
      state: verificationRead.state,
      independent: Boolean(verification),
      selfOnly: Boolean(selfVerification),
      latest: verificationRead.latest
        ? {
            author: verificationRead.latest.author,
            class: verificationRead.latest.class,
            created: verificationRead.latest.created,
            updated: verificationRead.latest.updated,
            excerpt: verificationRead.latest.excerpt,
          }
        : null,
      supersededCount: verificationRead.superseded.length,
    },
  };
}
