// ProveDone workflow gate: the same deterministic verdict, applied before
// a Done transition completes instead of after it.
//
// Pure functions only. The validator handler (src/validator.js) collects
// the evidence and the destination status; this module decides.
//
// The issue is evaluated *as if* it already had the destination status:
// before the transition it is not Done yet, so evaluating the current
// status could never return Proven and would block everything. Simulating
// the destination asks the real question — "if this lands in Done now,
// does the evidence back it up?"
//
// Policy (harness, not judge): block only verdicts the evidence actively
// contradicts (Contradicted) or that are not ready (Not ready). Proven and
// Claimed only pass — a Done claim with thin evidence is recorded and
// visible in the panel, but the gate does not stop work over it. Teams
// that want a stricter line can tighten this in one place.

import { evaluateEvidence, isDoneStatus, VERDICTS } from './evaluate.js';

const BLOCKING_VERDICTS = new Set([VERDICTS.CONTRADICTED, VERDICTS.NOT_READY]);

export function gateDecision(evaluation) {
  const verdict = evaluation?.verdict;
  if (!BLOCKING_VERDICTS.has(verdict)) {
    return { allowed: true, verdict: verdict || null };
  }
  const gaps = (evaluation.gaps || [])
    .slice(0, 2)
    .map((g) => g.title)
    .join('; ');
  return {
    allowed: false,
    verdict,
    errorMessage:
      `WobbleKit ProveDone gate: ${evaluation.headline} ` +
      `Verdict: ${verdict}.` +
      (gaps ? ` Before moving to Done: ${gaps}.` : ''),
  };
}

// evidence: collect.js bundle for the issue being transitioned.
// destination: { statusName, statusCategory } of transition.to.
export function evaluateGate(evidence, destination) {
  const dest = destination || {};
  if (!isDoneStatus(dest.statusName, dest.statusCategory)) {
    // The validator only guards Done transitions; anywhere else it is a
    // no-op so an admin can attach it broadly without side effects.
    return { allowed: true, verdict: null, reason: 'not-a-done-transition' };
  }
  const evaluation = evaluateEvidence({
    ...(evidence || {}),
    statusName: dest.statusName || 'Done',
    statusCategory: dest.statusCategory || 'done',
  });
  return { ...gateDecision(evaluation), evaluation };
}
