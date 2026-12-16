// Function-based jira:workflowValidator (Preview): the ProveDone gate.
//
// An admin adds "WobbleKit ProveDone gate" to a Done transition in a
// company-managed project. On transition, this handler collects the same
// evidence bundle as the panel, evaluates the issue as if it already had
// the destination status (src/core/gate.js), and blocks Contradicted /
// Not ready verdicts with the headline reason.
//
// No configuration UI, so no manage:jira-configuration scope: the gate
// runs on the existing read:jira-work / write:jira-work scopes. Reads use
// api.asApp() — a transition has no guaranteed interactive user context
// for offline impersonation (the Forge validator tutorial pattern). The
// only data returned to the user is the verdict headline for the issue
// they are already transitioning.
//
// Failure policy: fail open. If the destination status or the evidence
// cannot be read, the transition proceeds and the error is logged. A
// gate that bricks every Done transition on an API hiccup would be worse
// than the unsupported Done claims it exists to catch; it blocks only
// when the evidence actively contradicts the claim.

import api, { route } from '@forge/api';
import { collectEvidence } from './core/collect.js';
import { evaluateGate } from './core/gate.js';

async function destinationStatus(statusId) {
  const response = await api.asApp().requestJira(
    route`/rest/api/3/status/${statusId}`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Status lookup failed (${response.status})`);
  }
  const status = await response.json();
  return {
    statusName: status.name || '',
    statusCategory: status.statusCategory?.key || '',
  };
}

export async function validateDoneTransition(args) {
  const issueKey = args?.issue?.key;
  const destinationId = args?.transition?.to?.id;
  if (!issueKey || !destinationId) {
    console.log('ProveDone gate: missing issue key or destination, allowing');
    return { result: true };
  }

  try {
    const destination = await destinationStatus(destinationId);
    const evidence = await collectEvidence(issueKey, 'asApp');
    const decision = evaluateGate(evidence, destination);
    console.log(
      `ProveDone gate: ${issueKey} -> ${destination.statusName} ` +
        `verdict=${decision.verdict || 'n/a'} allowed=${decision.allowed}`,
    );
    return decision.allowed
      ? { result: true }
      : { result: false, errorMessage: decision.errorMessage };
  } catch (error) {
    console.log(`ProveDone gate: failing open for ${issueKey}: ${error.message}`);
    return { result: true };
  }
}
