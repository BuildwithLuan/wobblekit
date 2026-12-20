// WobbleKit core: pure functions over normalized Jira issues.
//
// Normalized issue shape (produced by collectProject.js, faked in tests):
// {
//   key, summary, issueType, statusName, statusCategory ('new'|'indeterminate'|'done'),
//   assignee, assigneeAccountId, created, updated, duedate,
//   components: [name], labels: [name],
//   description: 'plain text',
//   comments: [{ author, created, updated, edited, dateConfidence, text }],
//   blockers: [{ key, summary, statusCategory }],   // issues blocking this one
//   changelog: [{ created, author, items: [{ field, fromString, toString }] }],
// }
//
// Honesty rules, same as ProveDone:
// - Knowledge concentration is approximated from assignee distribution
//   (weight 1 per issue) plus comment authorship (0.25 per issue a person
//   commented on), not from who truly "knows" an area. Callers must say
//   so in the UI.
// - Decision extraction is pattern-based. Missing a decision is acceptable;
//   inventing one is not. The explicit `Decision:` marker is the reliable
//   path; plain decision language ("we decided to …", "going with …") is
//   also caught, but only with a direction attached and never from a
//   question or a proposal. WobbleKit provides the frame; how a team
//   records decisions is theirs to choose.

const DONE_LIKE = /done|complete|resolved|closed|완료/i;
const REOPEN_LIKE = /reopen|to do|backlog|in progress|다시|재오픈/i;
const DECISION_PATTERN = /^\s*(?:decision|결정)\s*[:：]\s*(.+)$/im;

// Plain decision language, for teams that never adopted the `Decision:`
// marker. Each pattern captures the direction that follows the decision
// verb; the capture must still name something concrete (see
// hasDirection) before the line counts as a decision record.
const DECISION_LANGUAGE = [
  /^\s*(?:team consensus|agreed approach)\s*:\s*(.+)$/i,
  /^\s*going forward[,]?\s+we will (?:use|adopt|require)\s+(.+)$/i,
  /^\s*([^\s]+(?:으로|로)\s*가기로)\s*했(?:습니다|다)/,
  /\b(?:we|team|i)\s+(?:have\s+)?decided\s+(?:to|on|that)\s+(.+)$/i,
  /\bdecided\s+(?:to|on)\s+(.+)$/i,
  /\b(?:we|team)\s+(?:have\s+)?agreed\s+(?:to|on|that)\s+(.+)$/i,
  /\bagreed\s+(?:to|on)\s+(.+)$/i,
  /\b(?:we(?:'re| are)?\s+)?going with\s+(.+)$/i,
  /\blet'?s go with\s+(.+)$/i,
  /\bchosen approach\s*(?:is|:)\s*(.+)$/i,
  /\bthe approach we (?:chose|picked|selected)\s*(?:is|:)?\s*(.+)$/i,
  /\bfinal call\s*(?:is|:)\s*(.+)$/i,
  /\bdecision\s+(?:is|was)\s+(?:to\s+)?(.+)$/i,
  // Korean decision language: "…하기로 결정했다 / 합의했다 / 채택했다".
  /(.+?)(?:으로|로|하기로)\s*(?:결정|합의|확정)(?:했|하였|함|합니다)/,
  /(.+?)(?:을|를)\s*(?:채택|선택)(?:했|하였|함|합니다)/,
];

// Reversal language without a marker. Same direction requirement.
//
// External review, 2026-12-17: weak reversal verbs alone invented
// decision reversals out of ordinary work — "Reverted the typo fix"
// and "abandoned cart email" became key timeline signals and fed the
// guard. A reversal now needs decision context: either the verb is
// inherently about a decision (supersede, changed our mind, dropping
// X in favour of Y, 철회/번복), the line names a decision object
// (approach, migration, gateway, ...), or the same issue already has
// a decision record the reversal can attach to. Code-maintenance and
// marketing phrases are excluded outright.
const REVERSAL_LANGUAGE = [
  /\b(?:supersed\w*|revert\w*|rolling back|rolled back|backing out of|abandon\w*|dropping|changed our mind(?: about)?|change of direction(?: from| away from)?)\b\s*(?:the\s+|to\s+|from\s+)?(.+)$/i,
  /\binstead of\s+(.+)$/i,
  /\bno longer\s+(?:using|going with|staying on|keeping)\s+(.+)$/i,
  /(.+?)(?:을|를)\s*(?:철회|번복)(?:했|하였|함|합니다)/,
];

const NOT_A_REVERSAL =
  /\b(?:typo|spelling|commit|pull request|merge conflict|hotfix|cherry[- ]?pick)\b|\bPR\s*#?\d|\babandoned\s+(?:cart|checkout|basket)\b|\bcart abandonment\b/i;

const INHERENT_REVERSAL =
  /\b(?:supersed\w*|changed our mind|change of direction|backing out of|decided not to|no longer\s+(?:using|going with|staying on|keeping))\b|\bdropping\b.+\bin favou?r of\b|철회|번복/i;

const DECISION_CONTEXT =
  /\b(?:decision|decided|agreed|approach|plan|direction|design|architecture|strategy|migration|policy|vendor|platform|stack|framework|library|database|gateway|service|api|model|workflow|process|rollout|adoption)\b|결정|방향|방식|계획|설계|게이트웨이|서비스|플랫폼|데이터베이스|아키텍처|마이그레이션|벤더|라이브러리|프레임워크/i;

// Third-round review, 2026-12-20: decision-object words like api,
// service, model and workflow let operational work through — "Reverted
// the API change that broke login", "Rolled back the deploy of the
// payment service", "Reverted the workflow config to fix CI",
// "Abandoned the flaky test for the gateway", "Dropping the old model
// files from the repo". Deploys, rollbacks of a build, tests, CI/config
// and file clean-up are operations, not a team reversing a decision.
// Only inherently decisional language (supersedes, changed our mind,
// decided not to, …) overrides this.
const OPERATIONAL_CONTEXT =
  /\b(?:deploy\w*|redeploy\w*|release build|build|builds|ci|pipeline|flaky|tests?|test suite|config|configs|configuration|files?|repo|repository|branch|logs?|cache|version bump|bump(?:ed)?|dependency|dependencies|package|hotfix|outage fix|incident fix)\b|\b(?:change|changes|commit|fix|patch|update)\s+that\s+(?:broke|breaks|caused|introduced)\b|\bto fix\b|\bbroke\b|배포|빌드|테스트|설정\s*파일|파일\s*(?:정리|삭제)|롤백/i;

// "instead of" inside a first decision ("We decided to use Postgres
// instead of MySQL") names the alternative that lost, not a reversal.
// It reads as a reversal only with stronger language or a reference back
// to an earlier direction ("instead of the old one", "go back to").
const STRONG_REVERSAL =
  /supersed\w*|revert\w*|changed our mind|change of direction|rolling back|rolled back|backing out|\breversed?\b|\bno longer\b|번복|철회/i;
const INSTEAD_OF = /\binstead of\b|대신/i;
const BACK_REFERENCE =
  /\b(?:the old|old one|the previous|the earlier|the original|the prior|our earlier|back to|switch(?:ing|ed)? back|go(?:ing)? back|return(?:ing|ed)? to|again|previous decision|earlier decision|last decision|staying on)\b|이전|기존|원래|다시/i;

export function reversalLanguageIn(text) {
  const value = text || '';
  if (STRONG_REVERSAL.test(value)) return true;
  return INSTEAD_OF.test(value) && BACK_REFERENCE.test(value);
}

function isOperational(line) {
  return OPERATIONAL_CONTEXT.test(line) && !INHERENT_REVERSAL.test(line);
}

function isConfirmedReversal(line, issueHasDecisionRecord) {
  if (NOT_A_REVERSAL.test(line)) return false;
  if (isOperational(line)) return false;
  // "instead of" without stronger language or a back reference is a
  // first decision's alternative, not a reversal.
  if (!reversalLanguageIn(line) && !INHERENT_REVERSAL.test(line) && INSTEAD_OF.test(line)) {
    const otherCue = /\b(?:supersed\w*|revert\w*|rolling back|rolled back|backing out of|abandon\w*|dropping|no longer)\b/i;
    if (!otherCue.test(line)) return false;
  }
  return (
    INHERENT_REVERSAL.test(line) ||
    DECISION_CONTEXT.test(line) ||
    Boolean(issueHasDecisionRecord)
  );
}

// Lines that talk *about* deciding are not decisions: questions,
// proposals, and hedges must never become decision records.
const NOT_A_DECISION =
  /\?\s*$|^\s*(?:should|could|would|can|do|does|did|is|are)\s+we\b|\b(?:proposal|propose|proposing|suggest|suggestion|considering|maybe|perhaps|might|thinking about|what if|options? (?:are|include))\b|제안|검토\s*중|고민/i;

// Words that describe process, not direction. "We decided to discuss the
// options tomorrow" decides nothing about where the project is going.
const PROCESS_WORDS = new Set([
  'discuss', 'discussion', 'talk', 'check', 'look', 'review', 'revisit',
  'meet', 'meeting', 'tomorrow', 'later', 'soon', 'today', 'options',
  'option', 'thing', 'things', 'stuff', 'it', 'this', 'that', 'them',
  'flow', 'ahead', 'forward', 'back', 'approach', 'plan', 'direction',
  '논의', '검토', '회의', '내일', '나중에',
]);

// A direction is concrete when at least two content keywords survive
// stopword/process removal, or one content keyword rides on a direction
// noun ("revert that approach" — the noun carries the reference).
const DIRECTION_NOUN =
  /\b(?:approach|plan|direction|design|architecture|strategy|migration|gateway|vendor|platform|stack|framework|library|database|service|api|model|policy|process|workflow)\b|방향|방식|계획|설계|게이트웨이|서비스|플랫폼|데이터베이스|아키텍처|마이그레이션|벤더|라이브러리|프레임워크/i;

function directionKeywords(text) {
  return keywordsOf(text).filter((w) => !PROCESS_WORDS.has(w));
}

function hasDirection(captured, wholeLine) {
  if (/\b(?:grab lunch|meeting time|coffee break)\b/i.test(captured)) return false;
  if (/^(?:redis|postgres(?:ql)?|mysql|kafka|mongodb)(?:으로|로)\s*가기로$/i.test(captured)) return true;
  const words = directionKeywords(captured);
  if (words.length >= 2) return true;
  // "revert that approach": the direction noun itself is the reference,
  // even though it is a process word for keyword purposes. Only when it
  // stands alone — "discuss the gateway options tomorrow" mentions a
  // gateway but decides nothing about it.
  return keywordsOf(captured).length === 1 && DIRECTION_NOUN.test(captured);
}

// --- Decisions ---------------------------------------------------------------

export function extractDecisions(issue) {
  const decisions = [];
  const seen = new Set();
  const sources = [
    {
      kind: 'description',
      author: issue.reporter || null,
      // A description carries no timestamp of its own: the decision
      // could have been written any time between creation and the last
      // edit. Use the last-edit bound and label it estimated — never
      // present it as the day the decision was made.
      created: issue.updated || issue.created || null,
      dateConfidence: 'estimated',
      dateSource: issue.updated
        ? 'issue-updated (description has no own timestamp)'
        : 'issue-created (description has no own timestamp)',
      text: issue.description || '',
    },
    ...(issue.comments || []).map((c) => ({
      kind: 'comment',
      author: c.author || null,
      created: c.created || null,
      // Comment creation time is a real timestamp only for an unedited
      // comment. An edited comment (collectProject sets dateConfidence
      // from created vs updated) may have gained this text at any time
      // up to the edit, with no edit history to tell, so it is estimated.
      dateConfidence: c.dateConfidence || (c.created && !c.edited ? 'exact' : 'estimated'),
      dateSource:
        c.dateSource || (c.created ? (c.edited ? 'comment-created (edited; no edit history)' : 'comment-created') : 'comment (no timestamp)'),
      text: c.text || '',
    })),
  ];

  const push = (source, text, extra) => {
    const trimmed = text.trim().slice(0, 300);
    const dedupeKey = trimmed.toLowerCase();
    if (!trimmed || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    decisions.push({
      issueKey: issue.key,
      text: trimmed,
      author: source.author,
      created: source.created,
      dateConfidence: source.dateConfidence,
      dateSource: source.dateSource,
      source: source.kind,
      ...extra,
    });
  };

  // A weak reversal verb ("reverted the checkout change") only counts
  // when the issue already carries a decision record it can attach to.
  const issueHasDecisionRecord = sources.some((source) => {
    if (DECISION_PATTERN.test(source.text)) return true;
    return source.text.split('\n').some((rawLine) => {
      const line = rawLine.trim();
      if (!line || NOT_A_DECISION.test(line)) return false;
      return DECISION_LANGUAGE.some((pattern) => {
        const m = line.match(pattern);
        return m && hasDirection(m[1], line);
      });
    });
  });

  for (const source of sources) {
    const explicit = source.text.match(DECISION_PATTERN);
    if (explicit) {
      // The marker itself is decision context, but reversal language
      // elsewhere in the comment ("Reverted the typo fix" under a
      // Decision:) must not flip this record into a reversal.
      const reversal =
        reversalLanguageIn(explicit[1]) &&
        !NOT_A_REVERSAL.test(explicit[1]) &&
        !isOperational(explicit[1]);
      push(source, explicit[1], {
        reversal,
        reversalConfirmed: reversal,
        pattern: 'explicit',
      });
      continue;
    }

    // Unmarked records: scan line by line so a decision buried in a
    // longer comment still counts, and cap per source so one verbose
    // comment cannot flood the timeline.
    let foundInSource = 0;
    for (const rawLine of source.text.split('\n')) {
      if (foundInSource >= 2) break;
      const line = rawLine.trim();
      if (!line || NOT_A_DECISION.test(line)) continue;

      let matched = false;
      for (const pattern of REVERSAL_LANGUAGE) {
        const m = line.match(pattern);
        if (
          m &&
          hasDirection(m[1], line) &&
          isConfirmedReversal(line, issueHasDecisionRecord)
        ) {
          push(source, line, {
            reversal: true,
            reversalConfirmed: true,
            unmarked: true,
            pattern: 'reversal-language',
          });
          matched = true;
          break;
        }
      }
      if (matched) {
        foundInSource += 1;
        continue;
      }
      for (const pattern of DECISION_LANGUAGE) {
        const m = line.match(pattern);
        if (m && hasDirection(m[1], line)) {
          const reversal =
            reversalLanguageIn(line) && !NOT_A_REVERSAL.test(line) && !isOperational(line);
          push(source, line, {
            reversal,
            reversalConfirmed: reversal,
            unmarked: true,
            pattern: 'decision-language',
          });
          foundInSource += 1;
          break;
        }
      }
    }
  }
  return decisions;
}

// --- Decision Guard ------------------------------------------------------------
//
// Warns before an issue walks back into a direction the team already
// rejected or reversed. Keyword overlap only: a warning means "this
// resembles a rejected direction, check the record", never "this is
// forbidden". Missing a resemblance is acceptable; inventing one is not.

const REJECTED_PATTERN =
  /reject|declined|do not|don't|avoid|never|decided not to|not going with|기각|반려|하지\s*말|금지/i;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'for', 'in', 'on', 'with',
  'we', 'our', 'this', 'that', 'it', 'is', 'are', 'be', 'as', 'at', 'by',
  'from', 'into', 'use', 'using', 'used', 'decision', 'decided', 'instead',
  'supersede', 'supersedes', 'superseded', 'revert', 'reverts', 'reverted',
  'reject', 'rejected', 'declined', 'avoid', 'never', 'all',
  // 'old'/'new' are NOT stopwords: they are often the whole difference
  // between the adopted direction and the rejected one ("the old
  // gateway" vs "the new gateway"). Dropping them made the guard blind
  // to exactly the resemblance it exists to catch.
  // Anaphoric stand-ins and calendar words carry no direction either:
  // "the old one" names nothing by itself, and "the October decision"
  // dates a decision without describing it.
  'one', 'january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december',
  '결정', '대신', '기각', '반려', '철회', '번복',
]);

export function keywordsOf(text) {
  return [
    ...new Set(
      String(text || '')
        .toLowerCase()
        .split(/[^a-z0-9가-힣]+/i)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
    ),
  ];
}

// The rejected direction is often named after the reversal marker:
// "use the new gateway instead of staying on the old gateway" rejects
// staying on the old gateway, not the new one. Extract that phrase when
// present so the guard matches the direction that was turned away from.
export function rejectedPhraseOf(decision) {
  const text = decision.text || '';

  // "use the new gateway instead of the old one" — the rejected phrase
  // is anaphoric: "the old one" only means something through its
  // antecedent. Resolve the stand-in to the last content word before
  // "instead of" so the phrase becomes "the old gateway". Without
  // this, the phrase has a single keyword, extraction falls through
  // to a later clause ("supersedes the October decision to stay"),
  // and the guard ends up matching on calendar noise instead of the
  // rejected direction.
  const instead = text.match(/^(.*?)\binstead of\s+(.+?)(?:\.|;|$)/i);
  if (instead) {
    let phrase = instead[2].trim();
    if (/\b(?:one|it|that|this)\b/i.test(phrase)) {
      const antecedent = keywordsOf(instead[1]).at(-1);
      if (antecedent) {
        phrase = phrase.replace(/\b(?:one|it|that|this)\b/i, antecedent);
      }
    }
    if (keywordsOf(phrase).length >= 2) return phrase;
  }

  const patterns = [
    /supersed\w*\s+(?:the\s+)?(?:\w+\s+){0,3}?(?:decision|call|plan)?\s*(?:to\s+)?(.+?)(?:\.|;|$)/i,
    /(?:rejected|declined|기각|반려)\s*[:：]?\s*(.+?)(?:\.|;|$)/i,
    /(?:decided|agreed)\s+not\s+to\s+(.+?)(?:\.|;|$)/i,
    /not\s+(?:going|moving|staying)\s+(?:with|on)\s+(.+?)(?:\.|;|$)/i,
    /dropping\s+(.+?)\s+in favou?r of\s+/i,
    /(?:do not|don't|avoid|never)\s+(.+?)(?:\.|;|$)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && keywordsOf(match[1]).length >= 2) return match[1].trim();
  }
  return null;
}

export function isRejectedDecision(decision) {
  // Guard warnings only come from confirmed reversals: an unmarked
  // reversal record that never passed the decision-context gate, or
  // ordinary code/marketing language, must not warn anyone.
  if (decision.reversal) {
    if (NOT_A_REVERSAL.test(decision.text || '')) return false;
    if (decision.pattern === 'reversal-language' && !decision.reversalConfirmed) {
      return false;
    }
    return true;
  }
  return REJECTED_PATTERN.test(decision.text || '');
}

// issue: { key, summary, description, comments: [{ text }] }
// decisions: output of extractDecisions across the project's issues.
// Returns warnings sorted by overlap score, at most 3.
export function decisionGuard(issue, decisions) {
  const issueKeywords = new Set(
    keywordsOf(
      [
        issue.summary || '',
        issue.description || '',
        ...(issue.comments || []).map((c) => c.text || ''),
      ].join('\n'),
    ),
  );
  if (issueKeywords.size === 0) return [];

  const warnings = [];
  for (const decision of decisions || []) {
    if (!isRejectedDecision(decision)) continue;
    // The issue that recorded the decision is not warned about itself.
    if (decision.issueKey && decision.issueKey === issue.key) continue;

    const phrase = rejectedPhraseOf(decision);
    const targetKeywords = keywordsOf(phrase || decision.text);
    if (targetKeywords.length < 2) continue;

    const matched = targetKeywords.filter((w) => issueKeywords.has(w));
    const score = matched.length / targetKeywords.length;
    if (matched.length < 2 || score < 0.34) continue;

    warnings.push({
      decisionIssueKey: decision.issueKey || null,
      decisionText: decision.text,
      rejectedPhrase: phrase,
      matchedKeywords: matched,
      score: Math.round(score * 100) / 100,
      created: decision.created || null,
      message:
        `This issue resembles a direction the team already turned away from: ` +
        `"${phrase || decision.text}"` +
        (decision.issueKey ? ` (recorded on ${decision.issueKey})` : '') +
        `. Check the decision record before proceeding.`,
    });
  }

  return warnings.sort((a, b) => b.score - a.score).slice(0, 3);
}

// --- Timeline ----------------------------------------------------------------

function transitionEvents(issue) {
  const events = [];
  for (const entry of issue.changelog || []) {
    for (const item of entry.items || []) {
      // A "blocked by" link added in the changelog has a real
      // timestamp; prefer it over estimating from last-updated.
      if ((item.field || '').toLowerCase() === 'link') {
        const to = (item.toString || '').trim();
        const blockedBy = to.match(/blocked by\s+([A-Z][A-Z0-9_]*-\d+)/i);
        if (blockedBy) {
          events.push({
            at: entry.created,
            dateConfidence: 'exact',
            dateSource: 'changelog-link',
            kind: 'blocked',
            issueKey: issue.key,
            summary: issue.summary,
            detail: `${issue.key} is blocked by ${blockedBy[1].toUpperCase()}`,
            author: entry.author || null,
          });
        }
        continue;
      }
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
        dateConfidence: 'exact',
        dateSource: 'changelog-status',
        kind: reopened ? 'reopened' : 'status-transition',
        issueKey: issue.key,
        summary: issue.summary,
        from,
        to,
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
        dateConfidence: 'exact',
        dateSource: 'issue-created',
        kind: 'scope-added',
        issueKey: issue.key,
        summary: issue.summary,
        detail: `${issue.key} added to scope: ${issue.summary}`,
        author: issue.reporter || null,
      });
    }

    const transitions = transitionEvents(issue);
    events.push(...transitions);
    const hasExactBlocked = transitions.some((e) => e.kind === 'blocked');

    const openBlockers = (issue.blockers || []).filter(
      (b) => b.statusCategory !== 'done',
    );
    if (openBlockers.length > 0 && issue.statusCategory !== 'done' && !hasExactBlocked) {
      events.push({
        at: issue.updated || issue.created,
        // Current blocker state is known; when it started is not.
        // Last-updated is an estimate and is labelled as one.
        dateConfidence: 'estimated',
        dateSource: 'issue-updated (blocker start unknown)',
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
        dateConfidence: decision.dateConfidence || 'estimated',
        dateSource: decision.dateSource || 'decision record',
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
    .sort(
      (a, b) =>
        new Date(a.at).getTime() - new Date(b.at).getTime() ||
        String(a.at).localeCompare(String(b.at)),
    );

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

// Per-area knowledge distribution. Assignees carry weight 1 per issue;
// comment authors carry COMMENT_WEIGHT per issue they commented on
// (distinct per issue, assignee excluded — commenting on your own issue
// is not extra knowledge). Reviewers and commenters are often where
// area knowledge actually sits, but a comment is weaker evidence than
// ownership, hence the low weight. HHI is the sum of squared weighted
// shares (0..1); 1.0 means one person holds everything in the area.
// Still an approximation: it cannot see reviews outside Jira, pairing,
// or who truly knows an area.
export const COMMENT_WEIGHT = 0.25;

// Bot/app accounts (Automation for Jira and friends) comment on issues
// without holding knowledge. Counting them invents a backup who does
// not exist, so their comments carry no knowledge signal. Jira marks
// app users with accountType "app"; when that is missing (older
// payloads, stripped client data) fall back to known bot name shapes.
const BOT_NAME =
  /automation for jira|jira automation|^\s*automation\b|\[bot\]|\(bot\)|\bbot\s*$|\b(bot|automation|integration|webhook)\s+(user|account)\b/i;

export function isBotAccount(name, accountType = null) {
  if (accountType && String(accountType).toLowerCase() === 'app') return true;
  return Boolean(name && BOT_NAME.test(name));
}

export function knowledgeConcentration(issues) {
  const areas = new Map();

  const personIn = (bucket, name, accountId = null) => {
    if (!bucket.people.has(name)) {
      bucket.people.set(name, {
        name,
        accountId,
        count: 0,
        openCount: 0,
        commentCount: 0,
        weight: 0,
      });
    }
    return bucket.people.get(name);
  };

  for (const issue of issues) {
    const area = areaOf(issue);
    if (!areas.has(area)) {
      areas.set(area, { area, issueCount: 0, openCount: 0, people: new Map() });
    }
    const bucket = areas.get(area);
    bucket.issueCount += 1;
    if (issue.statusCategory !== 'done') bucket.openCount += 1;
    if (issue.assignee) {
      const person = personIn(bucket, issue.assignee, issue.assigneeAccountId || null);
      person.count += 1;
      person.weight += 1;
      if (issue.statusCategory !== 'done') person.openCount += 1;
    }
    const commenters = new Set(
      (issue.comments || [])
        .filter((c) => !isBotAccount(c.author, c.authorAccountType))
        .map((c) => c.author)
        .filter((name) => name && name !== 'unknown' && name !== issue.assignee),
    );
    for (const name of commenters) {
      const person = personIn(bucket, name);
      person.commentCount += 1;
      person.weight += COMMENT_WEIGHT;
    }
  }

  return [...areas.values()]
    .map((bucket) => {
      const people = [...bucket.people.values()]
        .map((p) => ({ ...p, weight: Math.round(p.weight * 100) / 100 }))
        .sort((a, b) => b.weight - a.weight || b.count - a.count);
      const assigned = people.reduce((sum, p) => sum + p.count, 0);
      const totalWeight = people.reduce((sum, p) => sum + p.weight, 0);
      const hhi = totalWeight
        ? people.reduce((sum, p) => sum + (p.weight / totalWeight) ** 2, 0)
        : 0;
      const assignees = people.filter((p) => p.count > 0);
      const top = assignees[0] || people[0] || null;
      // Sole knowledge means one assignee holds the area and nobody else
      // has a real foothold: a commenter on 2+ issues (weight >= 0.5)
      // counts as a backup, a single drive-by comment does not.
      const hasBackup = people.some(
        (p) => p !== top && (p.count > 0 || p.weight >= 2 * COMMENT_WEIGHT),
      );
      return {
        area: bucket.area,
        issueCount: bucket.issueCount,
        openCount: bucket.openCount,
        people,
        assignedCount: assigned,
        hhi: Math.round(hhi * 100) / 100,
        topShare:
          top && totalWeight ? Math.round((top.weight / totalWeight) * 100) / 100 : 0,
        soleKnower:
          assignees.length === 1 && assigned >= 2 && !hasBackup ? top.name : null,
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

// --- Knowledge map (R&R) ---------------------------------------------------------
//
// The whole project's knowledge map: per area, who is primary, who is
// backup, and whether the area is held by one person alone; per person,
// which areas they hold and how much open work sits with them. Same
// approximation as knowledgeConcentration: assignees weighted 1,
// comment authors 0.25 per issue, not who truly knows an area. A backup
// must hold assigned work or have commented on 2+ issues in the area;
// a single comment makes a contributor, not a backup.
export function knowledgeMap(issues) {
  const concentration = knowledgeConcentration(issues);

  const holderOf = (p) =>
    p
      ? {
          name: p.name,
          count: p.count,
          openCount: p.openCount,
          commentCount: p.commentCount,
          weight: p.weight,
        }
      : null;

  const areas = concentration.map((a) => {
    const primary = a.people.find((p) => p.count > 0) || a.people[0] || null;
    const backup =
      a.people.find(
        (p) =>
          p !== primary && (p.count > 0 || p.weight >= 2 * COMMENT_WEIGHT),
      ) || null;
    return {
      area: a.area,
      issueCount: a.issueCount,
      openCount: a.openCount,
      hhi: a.hhi,
      meaningful: a.meaningful,
      primary: holderOf(primary),
      backup: holderOf(backup),
      soleKnower: a.soleKnower,
      sole: Boolean(a.soleKnower),
      // Matrix row: every holder with assigned count and comment signal.
      holders: a.people.map(holderOf),
    };
  });

  const peopleMap = new Map();
  for (const a of areas) {
    a.holders.forEach((holder) => {
      if (!peopleMap.has(holder.name)) {
        peopleMap.set(holder.name, {
          name: holder.name,
          areas: [],
          soleAreaCount: 0,
          issueCount: 0,
          openIssueCount: 0,
        });
      }
      const person = peopleMap.get(holder.name);
      const role =
        a.soleKnower === holder.name
          ? 'sole'
          : a.primary?.name === holder.name
            ? 'primary'
            : a.backup?.name === holder.name
              ? 'backup'
              : 'contributor';
      person.areas.push({
        area: a.area,
        role,
        count: holder.count,
        openCount: holder.openCount,
        commentCount: holder.commentCount,
        weight: holder.weight,
      });
      if (role === 'sole') person.soleAreaCount += 1;
      person.issueCount += holder.count;
      person.openIssueCount += holder.openCount;
    });
  }

  const people = [...peopleMap.values()].sort(
    (a, b) =>
      b.soleAreaCount - a.soleAreaCount ||
      b.openIssueCount - a.openIssueCount ||
      b.issueCount - a.issueCount,
  );

  return { areas, people };
}

// --- Leave simulator -----------------------------------------------------------

// What stops if `person` takes leave from `from` to `to` (ISO dates)?
// Returns sole-knowledge areas, their open issues, issues blocked behind
// those, and a handover list. Duration matters: work that would wait a
// day is not work that waits a month, and issues due inside the window
// cannot simply slide. Risk = base (sole areas, blocked dependents,
// open load) + duration exposure (open issues accumulate waiting time,
// roughly one extra risk point per week of absence, capped by the open
// load) + one point per issue due inside the leave window.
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
        reason: `No backup observed for ${areaOf(i)}`,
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

  const inWindow = (iso) => {
    if (!iso || !from || !to) return false;
    const day = String(iso).slice(0, 10);
    return day >= String(from).slice(0, 10) && day <= String(to).slice(0, 10);
  };
  const dueDuringLeave = [...myOpen, ...blockedBehind].filter((i) =>
    inWindow(i.duedate),
  );

  const baseScore = soleAreas.length * 2 + blockedBehind.length + Math.min(3, myOpen.length);
  const durationFactor = days
    ? Math.min(myOpen.length, Math.floor((days - 1) / 7) + (days > 1 ? 1 : 0))
    : 0;
  const dueFactor = dueDuringLeave.length;
  const queued = new Set(handover.map(item => item.key));
  for (const i of myOpen) {
    if (!queued.has(i.key)) handover.push({
      key: i.key, summary: i.summary,
      reason: inWindow(i.duedate) ? 'Due during leave' : 'Confirm coverage',
    });
  }
  const dueKeys = new Set(dueDuringLeave.map(i => i.key));
  handover.sort((a,b) => Number(dueKeys.has(b.key)) - Number(dueKeys.has(a.key)));
  const riskScore = baseScore + durationFactor + dueFactor;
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
      duedate: i.duedate || null,
      dueDuringLeave: inWindow(i.duedate),
    })),
    blockedBehind: blockedBehind.map((i) => ({
      key: i.key,
      summary: i.summary,
      statusName: i.statusName,
      assignee: i.assignee,
      duedate: i.duedate || null,
      dueDuringLeave: inWindow(i.duedate),
    })),
    dueDuringLeave: dueDuringLeave.map((i) => ({
      key: i.key,
      summary: i.summary,
      duedate: i.duedate,
    })),
    handover,
    risk,
    riskScore,
    riskBreakdown: { baseScore, durationFactor, dueFactor },
  };
}

// --- Earliest visible wobble ---------------------------------------------------
//
// Deterministic, not narrated. Fourth-round review, 2026-12-20: the old
// rule dated the wobble from the first core signal (or the first day with
// 3+ new issues after the initial 30 days). Run over 25 windows of 100
// issues from five public Jira projects it reported a wobble in 25 of 25
// — including windows with no reopen, block or reversal at all. A rule
// that always fires says nothing.
//
// A wobble is now a cluster, measured against the project's own rhythm:
//
//   - core signals are decision reversals, reopened issues and blocked
//     work with a changelog timestamp (exact-dated only; a flight
//     recorder must not date its first warning from a guess);
//   - the typical week is the median number of core signals per week
//     across the collected timeline;
//   - the wobble starts at the first core signal that opens a 7-day
//     window holding at least max(2, 2 × typical week + 1) core signals.
//
// A single reopen in a healthy project is reported as `firstSignal` and
// labelled isolated; it is not a wobble. Scope surges are context only
// (`scopeSurgeDays`): on an active project three new issues in a day is
// ordinary. The thresholds are rules of thumb, calibrated only as far as
// scripts/backtest-public-jira.mjs shows, and the UI says so.
export const SCOPE_SURGE_THRESHOLD = 3;
export const INITIAL_SCOPE_BURST_DAYS = 30;
export const WOBBLE_WINDOW_DAYS = 7;
export const WOBBLE_MIN_CLUSTER = 2;
const CORE_KINDS = ['decision-reversal', 'reopened', 'blocked'];

export function earliestVisible(timeline) {
  const events = timeline || [];
  const ms = (e) => new Date(e.at).getTime();
  const exact = events
    .filter((e) => e.dateConfidence === 'exact' && e.at)
    .sort((a, b) => ms(a) - ms(b) || String(a.at).localeCompare(String(b.at)));
  const estimatedKey = events.filter(
    (e) => e.dateConfidence !== 'exact' && CORE_KINDS.includes(e.kind),
  );
  const core = exact.filter((e) => CORE_KINDS.includes(e.kind));

  // Scope surges: context, never the onset.
  const scopeByDay = new Map();
  for (const e of exact) {
    if (e.kind !== 'scope-added') continue;
    const day = String(e.at).slice(0, 10);
    scopeByDay.set(day, (scopeByDay.get(day) || 0) + 1);
  }
  const firstScope = exact.find((e) => e.kind === 'scope-added') || null;
  const dayNumber = (day) => {
    const [year, month, date] = day.split('-').map(Number);
    return Date.UTC(year, month - 1, date) / 86400000;
  };
  const firstScopeDay = firstScope ? String(firstScope.at).slice(0, 10) : null;
  const surgeDays = [...scopeByDay.entries()]
    .filter(([, count]) => count >= SCOPE_SURGE_THRESHOLD)
    .map(([day, count]) => ({
      date: day,
      count,
      age: firstScopeDay ? dayNumber(day) - dayNumber(firstScopeDay) : null,
    }));
  // A surge day 30 or fewer days after the first collected issue is an
  // initial creation burst (project seeding / sample data), judged by
  // calendar day.
  const initialSurgeDays = surgeDays.filter(
    (d) => d.age !== null && d.age <= INITIAL_SCOPE_BURST_DAYS,
  );
  const scopeSurgeDays = surgeDays
    .filter((d) => d.age !== null && d.age > INITIAL_SCOPE_BURST_DAYS)
    .map(({ date, count }) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // The project's own rhythm: median core signals per week.
  const weekMs = WOBBLE_WINDOW_DAYS * 86400000;
  let typicalWeek = 0;
  let weeks = 0;
  if (exact.length > 0) {
    const start = ms(exact[0]);
    weeks = Math.floor((ms(exact[exact.length - 1]) - start) / weekMs) + 1;
    const counts = new Array(weeks).fill(0);
    for (const e of core) counts[Math.floor((ms(e) - start) / weekMs)] += 1;
    typicalWeek = median(counts) ?? 0;
  }
  const threshold = Math.max(WOBBLE_MIN_CLUSTER, Math.ceil(2 * typicalWeek) + 1);

  let onset = null;
  let clusterSignals = [];
  for (const candidate of core) {
    const from = ms(candidate);
    const inWindow = core.filter((e) => ms(e) >= from && ms(e) < from + weekMs);
    if (inWindow.length >= threshold) {
      onset = candidate;
      clusterSignals = inWindow;
      break;
    }
  }

  const brief = (e) =>
    e
      ? {
          at: e.at,
          date: String(e.at).slice(0, 10),
          kind: e.kind,
          issueKey: e.issueKey,
          detail: e.detail,
        }
      : null;
  const firstSignal = brief(core[0] || null);
  const estimatedNote = estimatedKey.length
    ? ` ${estimatedKey.length} estimated-date key signal(s) excluded from this calculation.`
    : '';
  const seedingNote = initialSurgeDays.length
    ? ` ${initialSurgeDays.length} initial scope-surge day(s) within ${INITIAL_SCOPE_BURST_DAYS} days of the first collected issue were set aside as project-seeding bursts.`
    : '';
  const rhythm = `typical week in this window: ${typicalWeek} core signal(s) over ${weeks} week(s); wobble threshold: ${threshold} within ${WOBBLE_WINDOW_DAYS} days`;
  const common = {
    firstSignal,
    coreSignalCount: core.length,
    cluster: {
      windowDays: WOBBLE_WINDOW_DAYS,
      threshold,
      typicalWeek,
      weeks,
      count: clusterSignals.length,
      signals: clusterSignals.map(brief),
    },
    scopeSurgeDays,
    excludedEstimatedKeySignals: estimatedKey.length,
    excludedInitialScopeSurgeDays: initialSurgeDays.length,
  };

  if (!onset) {
    const why =
      core.length === 0
        ? 'No exact-dated core signal (reversal, reopen, or changelog-dated block) in the collected window.'
        : `${core.length} exact-dated core signal(s), none clustered: no ${WOBBLE_WINDOW_DAYS}-day window holds ${threshold} of them, so they read as isolated events, not a wobble. First isolated signal: ${firstSignal.date} (${firstSignal.kind}, ${firstSignal.issueKey}).`;
    return {
      at: null,
      date: null,
      kind: null,
      issueKey: null,
      detail: null,
      isolated: core.length > 0,
      basis: `${why} (${rhythm}.)${seedingNote}${estimatedNote}`,
      ...common,
    };
  }

  return {
    ...brief(onset),
    isolated: false,
    basis:
      `First of ${clusterSignals.length} exact-dated core signals inside ${WOBBLE_WINDOW_DAYS} days (${onset.dateSource || 'exact timestamp'}; ${rhythm}).` +
      seedingNote +
      estimatedNote,
    ...common,
  };
}

// --- Review dwell time ---------------------------------------------------------
//
// How long work sat in a review status, from exact changelog status
// transitions: a stay starts when an issue moves into a status whose
// name contains "review" (or 검토/리뷰) and ends when it moves out.
// Stays still open at the end of the collected timeline are reported
// as open and kept out of medians — their length is not known yet.
const REVIEW_STATUS = /review|검토|리뷰/i;

export function reviewStays(timeline) {
  const byIssue = new Map();
  for (const e of timeline || []) {
    if (e.dateConfidence !== 'exact' || !e.at || !e.to) continue;
    if (e.kind !== 'status-transition' && e.kind !== 'reopened') continue;
    if (!byIssue.has(e.issueKey)) byIssue.set(e.issueKey, []);
    byIssue.get(e.issueKey).push(e);
  }
  const stays = [];
  for (const [issueKey, events] of byIssue) {
    events.sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
    let enteredAt = null;
    for (const e of events) {
      const intoReview = REVIEW_STATUS.test(e.to) && !REVIEW_STATUS.test(e.from || '');
      const outOfReview = REVIEW_STATUS.test(e.from || '') && !REVIEW_STATUS.test(e.to);
      if (intoReview && enteredAt === null) {
        enteredAt = e.at;
      } else if (outOfReview && enteredAt !== null) {
        const hours = (new Date(e.at).getTime() - new Date(enteredAt).getTime()) / 3600000;
        stays.push({ issueKey, enteredAt, exitedAt: e.at, hours, open: false });
        enteredAt = null;
      }
    }
    if (enteredAt !== null) {
      stays.push({ issueKey, enteredAt, exitedAt: null, hours: null, open: true });
    }
  }
  return stays.sort((x, y) => new Date(x.enteredAt).getTime() - new Date(y.enteredAt).getTime());
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 10) / 10;
}

// --- Reversal impact (before / after) ------------------------------------------
//
// For each exact-dated decision reversal, compares the 7 days before with
// the 7 days after. Windows are half-open: before = [t - 7d, t),
// after = [t, t + 7d). The reversal event itself is excluded from both
// sides — it is the event being examined, not something that followed it.
//
// Headline metrics are the wobble follow-ons: reopened issues, newly
// blocked work, further decision reversals, and the median review dwell
// time of review stays that started in each window. The all-signals
// count is secondary context only (it includes routine transitions and
// scope additions). Exact-dated signals only. Temporal, not causal: the
// numbers say what followed, never what the reversal caused. When the
// collected timeline does not cover a full window, sufficientData is
// false and the counts are partial.
export const REVERSAL_WINDOW_DAYS = 7;

export function reversalImpact(timeline) {
  const events = (timeline || []).filter((e) => e.at);
  const exact = events.filter((e) => e.dateConfidence === 'exact');
  const reversals = exact.filter((e) => e.kind === 'decision-reversal');
  if (reversals.length === 0) return [];

  const dayMs = 86400000;
  const windowMs = REVERSAL_WINDOW_DAYS * dayMs;
  const times = events.map((e) => new Date(e.at).getTime());
  const coverageStart = times.length ? Math.min(...times) : null;
  const coverageEnd = times.length ? Math.max(...times) : null;
  const stays = reviewStays(events);

  return reversals.map((reversal) => {
    const t = new Date(reversal.at).getTime();
    const others = exact.filter((e) => e !== reversal);
    const inWindow = (fromMs, toMs) =>
      others.filter((e) => {
        const at = new Date(e.at).getTime();
        return at >= fromMs && at < toMs;
      });
    const side = (fromMs, toMs) => {
      const windowEvents = inWindow(fromMs, toMs);
      const count = (kind) => windowEvents.filter((e) => e.kind === kind).length;
      const started = stays.filter((stay) => {
        const at = new Date(stay.enteredAt).getTime();
        return at >= fromMs && at < toMs;
      });
      const completed = started.filter((stay) => !stay.open);
      return {
        reopened: count('reopened'),
        newBlocked: count('blocked'),
        furtherReversals: count('decision-reversal'),
        reviewWaitMedianHours: median(completed.map((stay) => stay.hours)),
        reviewsCompleted: completed.length,
        reviewsStillOpen: started.length - completed.length,
        // Secondary: every other exact-dated signal, routine ones included.
        signals: windowEvents.length,
      };
    };
    const before = side(t - windowMs, t);
    const after = side(t, t + windowMs);
    const sufficientData =
      coverageStart !== null && coverageStart <= t - windowMs && coverageEnd >= t + windowMs;
    const reviewWaitRatio =
      before.reviewWaitMedianHours && after.reviewWaitMedianHours !== null
        ? Math.round((after.reviewWaitMedianHours / before.reviewWaitMedianHours) * 100) / 100
        : null;
    return {
      issueKey: reversal.issueKey,
      at: reversal.at,
      date: String(reversal.at).slice(0, 10),
      detail: reversal.detail,
      windowDays: REVERSAL_WINDOW_DAYS,
      before,
      after,
      reviewWaitRatio,
      sufficientData,
      note:
        (sufficientData
          ? 'Exact-dated signals only; the reversal itself is excluded from both windows. Temporal comparison, not proof of causation.'
          : 'Collected timeline does not cover the full 7-day windows; counts are partial. Exact-dated signals only; the reversal itself is excluded.') +
        (before.reviewsCompleted === 0 || after.reviewsCompleted === 0
          ? ' Review wait comparison needs a completed review stay on both sides.'
          : ''),
    };
  });
}

// --- Summary -------------------------------------------------------------------

// collection: optional { limit, truncated, total } from the collector,
// so surfaces can say "based on the most recent N issues" instead of
// silently presenting a window as the whole project.
export function summarizeBlackBox(issues, collection = null) {
  const timeline = buildTimeline(issues);
  const concentration = knowledgeConcentration(issues);
  const count = (kind) => timeline.filter((e) => e.kind === kind).length;
  const decisionCount = count('decision') + count('decision-reversal');

  return {
    issueCount: issues.length,
    collection: collection
      ? {
          count: issues.length,
          limit: collection.limit ?? null,
          truncated: Boolean(collection.truncated),
          total: collection.total ?? null,
        }
      : { count: issues.length, limit: null, truncated: false, total: null },
    decisionCount,
    hasDecisionRecords: decisionCount > 0,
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
    earliestVisible: earliestVisible(timeline),
    reversalImpact: reversalImpact(timeline),
    reviewStays: reviewStays(timeline),
    concentration,
    knowledgeMap: knowledgeMap(issues),
    people: [...new Set(issues.map((i) => i.assignee).filter(Boolean))].sort(),
  };
}
