export const demoLabel = 'wobblekit-demo-v1';
const examples = [
  ['Gateway decision', 'Decision: We decided not to use the legacy payment gateway for checkout traffic.'],
  ['Route checkout traffic through the legacy payment gateway', 'Check this plan against the recorded gateway decision.'],
  ['Verify checkout on staging', 'Acceptance criteria:\n- [ ] Confirm payment receipt\n- [ ] Check refunds'],
];
export function demoPlan(projectKey, typeId, existing) {
  return examples.map(([title, body]) => ({
    project: { key: projectKey }, issuetype: { id: typeId },
    summary: '[WobbleKit demo] ' + title, labels: [demoLabel],
    description: { type: 'doc', version: 1, content: body.split('\n').map(text => ({
      type: 'paragraph', content: [{ type: 'text', text }],
    })) },
  })).filter(fields => !existing.some(i => i.fields?.summary === fields.summary));
}
