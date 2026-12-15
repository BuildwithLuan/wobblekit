// WobbleKit core: pure functions over normalized Jira issues.
//
// Normalized issue shape (produced by collectProject.js, faked in tests):
// {
//   key, summary, issueType, statusName, statusCategory ('new'|'indeterminate'|'done'),
//   assignee, assigneeAccountId, created, updated,
//   components: [name], labels: [name],
//   description: 'plain text',
//   comments: [{ author, created, text }],
//   blockers: [{ key, summary, statusCategory }],   // issues blocking this one
//   changelog: [{ created, author, items: [{ field, fromString, toString }] }],
// }
//
// Honesty rules, same as ProveDone:
// - Knowledge concentration is approximated from current assignee distribution,
//   not from who truly "knows" an area. Callers must say so in the UI.
// - Decision extraction is pattern-based. Missing a decision is acceptable;
//   inventing one is not.

const DONE_LIKE = /done|complete|resolved|closed|완료/i;
const REOPEN_LIKE = /reopen|to do|backlog|in progress|다시|재오픈/i;
const REVERSAL_PATTERN =
  /supersede|revert|instead of|changed our mind|change of direction|번복|철회|대신/i;
const DECISION_PATTERN = /^\s*(?:decision|결정)\s*[:：]\s*(.+)$/im;

// --- Decisions ---------------------------------------------------------------

export function extractDecisions(issue) {
  const decisions = [];
  const sources = [
    { kind: 'description', author: issue.reporter || null, created: issue.created, text: issue.description || '' },
    ...(issue.comments || []).map((c) => ({
      kind: 'comment',
      author: c.author || null,
      created: c.created || null,
      text: c.text || '',
    })),
  ];

  for (const source of sources) {
    const match = source.text.match(DECISION_PATTERN);
    if (match) {
      decisions.push({
        issueKey: issue.key,
        text: match[1].trim().slice(0, 300),
        author: source.author,
        created: source.created,
        source: source.kind,
        reversal: REVERSAL_PATTERN.test(source.text),
      });
    } else if (REVERSAL_PATTERN.test(source.text) && source.kind === 'comment') {
      // A reversal mention without a Decision: marker is still a signal,
      // but keep the excerpt short and mark it as unmarked.
      const line = source.text
        .split('\n')
        .find((l) => REVERSAL_PATTERN.test(l));
      if (line) {
        decisions.push({
          issueKey: issue.key,
          text: line.trim().slice(0, 300),
          author: source.author,
          created: source.created,
          source: source.kind,
          reversal: true,
          unmarked: true,
        });
      }
    }
  }
  return decisions;
}

// --- Timeline ----------------------------------------------------------------

function transitionEvents(issue) {
  const events = [];
  for (const entry of issue.changelog || []) {
    for (const item of entry.items || []) {
      if ((item.field || '').toLowerCase() !== 'status') continue;
      const from = (item.fromString || '').trim();
      const to = (item.toString || '').trim();
      // Workflow edits and bulk operations record no-op transitions
      // (e.g. Architecture Review → Architecture Review). They are noise,
      // not signals.
      if (!from || !to || from.toLowerCase() === to.toLowerCase()) continue;
      const reopened = DONE_LIKE.test(from) && !DONE_LIKE.test(to);
      events.push({
        at: entry.created,
        kind: reopened ? 'reopened' : 'status-transition',
        issueKey: issue.key,
        summary: issue.summary,
        detail: reopened
          ? `${issue.key} reopened: ${from} → ${to}`
          : `${issue.key} moved ${from} → ${to}`,
        author: entry.author || null,
      });
    }
  }
  return events;
}

// Builds the signal timeline, oldest first. Every event is traceable to a
// changelog entry, a creation date, a blocker link, or a decision marker.
export function buildTimeline(issues) {
  const events = [];

  for (const issue of issues) {
    if (issue.created) {
      events.push({
        at: issue.created,
        kind: 'scope-added',
        issueKey: issue.key,
        summary: issue.summary,
        detail: `${issue.key} added to scope: ${issue.summary}`,
        author: issue.reporter || null,
      });
    }

    events.push(...transitionEvents(issue));

    const openBlockers = (issue.blockers || []).filter(
      (b) => b.statusCategory !== 'done',
    );
    if (openBlockers.length > 0 && issue.statusCategory !== 'done') {
      events.push({
        at: issue.updated || issue.created,
        kind: 'blocked',
        issueKey: issue.key,
        summary: issue.summary,
        detail: `${issue.key} is blocked by ${openBlockers.map((b) => b.key).join(', ')}`,
        author: null,
      });
    }

    for (const decision of extractDecisions(issue)) {
      events.push({
        at: decision.created || issue.created,
        kind: decision.reversal ? 'decision-reversal' : 'decision',
        issueKey: issue.key,
        summary: issue.summary,
        detail: decision.reversal
          ? `Decision reversed on ${issue.key}: ${decision.text}`
          : `Decision on ${issue.key}: ${decision.text}`,
        author: decision.author,
      });
    }
  }

  const sorted = events
    .filter((e) => e.at)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));

  // Collapse consecutive duplicates (same issue, kind and detail — e.g.
  // repeated blocked markers or bulk transitions) into one event with a
  // repeat count, so the timeline reads as signals, not log spam.
  const collapsed = [];
  for (const event of sorted) {
    const prev = collapsed[collapsed.length - 1];
    if (
      prev &&
      prev.kind === event.kind &&
      prev.issueKey === event.issueKey &&
      prev.detail === event.detail
    ) {
      prev.repeats = (prev.repeats || 1) + 1;
      prev.lastAt = event.at;
    } else {
      collapsed.push({ ...event });
    }
  }
  return collapsed;
}

// --- Knowledge concentration ---------------------------------------------------

// Labels that describe the demo/test harness, not a knowledge area.
const META_LABEL = /^(provedone|blackbox)([-_].*)?$/i;
// Subtask types (English + localized) say how work is structured, not
// what knowledge it needs, so they never name an area.
const SUBTASK_TYPE = /sub-?task|하위\s*작업|서브\s*태스크/i;

// Area priority: component → meaningful label → issue type (last resort,
// subtask types excluded) → Uncategorized.
export function areaOf(issue) {
  const component = (issue.components || []).find((c) => c && c.trim());
  if (component) return component.trim();

  const label = (issue.labels || []).find(
    (l) => l && l.trim() && !META_LABEL.test(l.trim()) && !/-demo$/i.test(l.trim()),
  );
  if (label) return label.trim();

  const type = (issue.issueType || '').trim();
  if (type && !SUBTASK_TYPE.test(type)) return type;

  return 'Uncategorized';
}

// Per-area assignee distribution. HHI is the sum of squared shares (0..1);
// 1.0 means one person holds everything in the area.
export function knowledgeConcentration(issues) {
  const areas = new Map();

  for (const issue of issues) {
    const area = areaOf(issue);
    if (!areas.has(area)) {
      areas.set(area, { area, issueCount: 0, openCount: 0, people: new Map() });
    }
    const bucket = areas.get(area);
    bucket.issueCount += 1;
    if (issue.statusCategory !== 'done') bucket.openCount += 1;
    if (issue.assignee) {
      const person = bucket.people.get(issue.assignee) || {
        name: issue.assignee,
        accountId: issue.assigneeAccountId || null,
        count: 0,
        openCount: 0,
      };
      person.count += 1;
      if (issue.statusCategory !== 'done') person.openCount += 1;
      bucket.people.set(issue.assignee, person);
    }
  }

  return [...areas.values()]
    .map((bucket) => {
      const people = [...bucket.people.values()].sort((a, b) => b.count - a.count);
      const assigned = people.reduce((sum, p) => sum + p.count, 0);
      const hhi = assigned
        ? people.reduce((sum, p) => sum + (p.count / assigned) ** 2, 0)
        : 0;
      const top = people[0] || null;
      return {
        area: bucket.area,
        issueCount: bucket.issueCount,
        openCount: bucket.openCount,
        people,
        assignedCount: assigned,
        hhi: Math.round(hhi * 100) / 100,
        topShare: top && assigned ? Math.round((top.count / assigned) * 100) / 100 : 0,
        soleKnower: people.length === 1 && assigned >= 2 ? top.name : null,
        // HHI is trivially 1.00 for a single assigned issue; only areas
        // with at least two assigned issues carry a real concentration
        // signal. Trivial areas sort last instead of shouting HHI 1.00.
        meaningful: assigned >= 2,
      };
    })
    .sort(
      (a, b) =>
        Number(b.meaningful) - Number(a.meaningful) ||
        b.hhi - a.hhi ||
        b.issueCount - a.issueCount,
    );
}

// --- Leave simulator -----------------------------------------------------------

// What stops if `person` takes leave from `from` to `to` (ISO dates)?
// Returns sole-knowledge areas, their open issues, issues blocked behind
// those, and a handover list. Pure: dates only affect the reported length.
export function simulateLeave(issues, person, from, to) {
  const concentration = knowledgeConcentration(issues);
  const soleAreas = concentration
    .filter((a) => a.soleKnower === person)
    .map((a) => a.area);

  const myOpen = issues.filter(
    (i) => i.assignee === person && i.statusCategory !== 'done',
  );
  const myOpenKeys = new Set(myOpen.map((i) => i.key));

  const blockedBehind = issues.filter(
    (i) =>
      i.statusCategory !== 'done' &&
      !myOpenKeys.has(i.key) &&
      (i.blockers || []).some((b) => myOpenKeys.has(b.key)),
  );

  const handover = [
    ...myOpen
      .filter((i) => soleAreas.includes(areaOf(i)))
      .map((i) => ({
        key: i.key,
        summary: i.summary,
        reason: `Only ${person} knows the ${areaOf(i)} area`,
      })),
    ...blockedBehind.map((i) => ({
      key: i.key,
      summary: i.summary,
      reason: `Blocked behind ${(i.blockers || [])
        .filter((b) => myOpenKeys.has(b.key))
        .map((b) => b.key)
        .join(', ')}`,
    })),
  ];

  const days =
    from && to
      ? Math.max(
          0,
          Math.round((new Date(to) - new Date(from)) / 86400000) + 1,
        )
      : null;

  const riskScore = soleAreas.length * 2 + blockedBehind.length + myOpen.length;
  const risk = riskScore >= 8 ? 'high' : riskScore >= 4 ? 'medium' : 'low';

  return {
    person,
    from: from || null,
    to: to || null,
    days,
    soleAreas,
    myOpenIssues: myOpen.map((i) => ({
      key: i.key,
      summary: i.summary,
      statusName: i.statusName,
      area: areaOf(i),
    })),
    blockedBehind: blockedBehind.map((i) => ({
      key: i.key,
      summary: i.summary,
      statusName: i.statusName,
      assignee: i.assignee,
    })),
    handover,
    risk,
  };
}

// --- Summary -------------------------------------------------------------------

export function summarizeBlackBox(issues) {
  const timeline = buildTimeline(issues);
  const concentration = knowledgeConcentration(issues);
  const count = (kind) => timeline.filter((e) => e.kind === kind).length;

  return {
    issueCount: issues.length,
    openCount: issues.filter((i) => i.statusCategory !== 'done').length,
    doneCount: issues.filter((i) => i.statusCategory === 'done').length,
    signals: {
      scopeAdded: count('scope-added'),
      transitions: count('status-transition'),
      reopened: count('reopened'),
      blocked: count('blocked'),
      decisions: count('decision'),
      decisionReversals: count('decision-reversal'),
    },
    soleKnowledgeAreas: concentration
      .filter((a) => a.soleKnower)
      .map((a) => ({ area: a.area, soleKnower: a.soleKnower, issueCount: a.issueCount })),
    timeline,
    concentration,
    people: [...new Set(issues.map((i) => i.assignee).filter(Boolean))].sort(),
  };
}
