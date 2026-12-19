// Citation layer: makes Rovo narration verifiable.
//
// The deterministic core fixes signals and verdicts; the agent only writes
// the story. This module closes the loop Forewarned-style: every signal,
// verdict, and warning the actions return carries a stable citation ID
// (sig-1, verdict-1, guard-1, area-1), and verifyCitations() checks a
// narrative draft against the citation set the server recomputes —
// unknown IDs, uncited key signals, date/issue-key mismatches, keys
// bound to the wrong citation, and claims whose content shares no
// keywords with the signal they cite are dropped or fixed before the
// answer reaches the user. The agent never
// supplies the ground truth it is checked against.
//
// Pure functions only: no Forge imports, no I/O.

const KEY_TIMELINE_KINDS = new Set([
  'decision-reversal',
  'decision',
  'reopened',
  'blocked',
]);

function dateOf(value) {
  if (!value) return null;
  const match = String(value).match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

function issueKeysIn(text) {
  return [...new Set(String(text || '').match(/[A-Z][A-Z0-9_]*-\d+/g) || [])];
}

// --- Citation builders ---------------------------------------------------------
//
// Each builder returns { citations, annotate } where annotate maps the
// original items to copies carrying their citationId, in the same order.
// IDs are positional within one bundle: stable for identical input, which
// is what lets verify-citations recompute the same set server-side.

export function evidenceCitations({ issueKey, evaluation, decisionWarnings }) {
  const citations = [];

  citations.push({
    id: 'verdict-1',
    kind: 'verdict',
    verdict: evaluation.verdict,
    issueKey: issueKey || null,
    issueKeys: [...new Set([issueKey, ...issueKeysIn(evaluation.headline)].filter(Boolean))],
    date: null,
    key: true,
    summary: `${evaluation.verdict}: ${evaluation.headline}`,
  });

  const signals = (evaluation.signals || []).map((signal, i) => {
    const id = `sig-${i + 1}`;
    citations.push({
      id,
      kind: 'evidence-signal',
      issueKey: issueKey || null,
      issueKeys: [...new Set([issueKey, ...issueKeysIn(signal.detail)].filter(Boolean))],
      date: null,
      // A failing check is the line that changes the conclusion; leaving
      // it uncited is exactly the omission the verifier exists to catch.
      key: signal.state === 'fail',
      summary: `${signal.label}: ${signal.state} (${signal.detail})`,
    });
    return { ...signal, citationId: id };
  });

  const warnings = (decisionWarnings || []).map((warning, i) => {
    const id = `guard-${i + 1}`;
    citations.push({
      id,
      kind: 'decision-guard',
      issueKey: warning.decisionIssueKey || issueKey || null,
      issueKeys: [
        ...new Set(
          [issueKey, warning.decisionIssueKey, ...issueKeysIn(warning.message)].filter(Boolean),
        ),
      ],
      date: dateOf(warning.created),
      key: true,
      summary: warning.message,
    });
    return { ...warning, citationId: id };
  });

  return {
    citations,
    evaluation: { ...evaluation, citationId: 'verdict-1', signals },
    decisionWarnings: warnings,
  };
}

export function blackBoxCitations({ timeline, knowledgeAreas }) {
  const citations = [];

  const annotatedTimeline = (timeline || []).map((event, i) => {
    const id = `sig-${i + 1}`;
    citations.push({
      id,
      kind: event.kind,
      issueKey: event.issueKey || null,
      issueKeys: [
        ...new Set([event.issueKey, ...issueKeysIn(event.detail)].filter(Boolean)),
      ],
      date: dateOf(event.at),
      dateConfidence: event.dateConfidence || 'estimated',
      dateSource: event.dateSource || null,
      key: KEY_TIMELINE_KINDS.has(event.kind),
      summary:
        event.dateConfidence === 'exact'
          ? event.detail
          : `${event.detail} (date estimated from ${event.dateSource || 'record state'})`,
    });
    return { ...event, citationId: id };
  });

  const annotatedAreas = (knowledgeAreas || []).map((area, i) => {
    const id = `area-${i + 1}`;
    citations.push({
      id,
      kind: 'knowledge-area',
      issueKey: null,
      issueKeys: [],
      date: null,
      key: Boolean(area.soleKnower),
      summary:
        `${area.area}: primary ${area.primary || 'none'}, ` +
        `backup ${area.backup || 'none'}` +
        (area.soleKnower ? `, sole knowledge held by ${area.soleKnower}` : ''),
    });
    return { ...area, citationId: id };
  });

  return { citations, timeline: annotatedTimeline, knowledgeAreas: annotatedAreas };
}

// --- Verification --------------------------------------------------------------

const CITATION_TOKEN = /\b(?:sig|verdict|guard|area)-\d+\b/g;
const DATE_TOKEN = /\b\d{4}-\d{2}-\d{2}\b/g;
const ISSUE_KEY_TOKEN = /\b[A-Z][A-Z0-9_]*-\d+\b/g;

export function citationIdsIn(text) {
  return [...new Set(String(text || '').match(CITATION_TOKEN) || [])];
}

// --- Keyword overlap -----------------------------------------------------------
//
// Date/issue-key checks cannot catch a claim that borrows the right key
// and date but describes a different signal's content ("keeping traffic
// on the old gateway (MOBL-65)", when MOBL-65 is onboarding docs). The
// overlap check compares the cited summary's content keywords with the
// sentence's; zero overlap means the sentence is probably describing
// something else. It is deliberately narrow to avoid false positives:
// only single-citation sentences that state a date or an issue key
// (factual claims, not synthesis), and never across scripts (a Korean
// sentence citing an English summary cannot be judged lexically).

const KEYWORD_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'was',
  'were', 'are', 'has', 'have', 'had', 'not', 'but', 'its', 'one', 'use',
  'using', 'used', 'than', 'then', 'when', 'what', 'which', 'while',
  // Generic signal vocabulary: every timeline detail says "added to
  // scope" or "moved", so these words tie a sentence to no signal in
  // particular and must not count as content overlap.
  'added', 'scope', 'moved', 'issue', 'issues', 'project', 'team',
  'signal', 'signals', 'recorded', 'summary', 'added to',
  // Verdict/status vocabulary: "done" alone once let a sentence that
  // flipped the verdict ("MOBL-58 is Proven and done") pass against a
  // Contradicted summary. Verdict names are checked separately and
  // exactly; they must never count as content overlap either.
  'done', 'complete', 'completed', 'verdict', 'proven', 'claimed',
  'contradicted', 'ready', 'status', 'state', 'marked', 'still',
]);

function stem(word) {
  // Crude suffix stripping so "reversed" / "reversing" / "reversal"
  // meet at "revers". Applied to both sides, so consistency matters
  // more than linguistic correctness.
  for (const suffix of ['ingly', 'edly', 'ing', 'ed', 'al', 'es', 's']) {
    if (word.length - suffix.length >= 3 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

function contentKeywords(text) {
  // Strip tokens before lowercasing: the issue-key pattern is
  // uppercase-only, and a leftover "mobl" on both sides would count
  // as content overlap between any two MOBL signals.
  const cleaned = String(text || '')
    .replace(CITATION_TOKEN, ' ')
    .replace(ISSUE_KEY_TOKEN, ' ')
    .replace(DATE_TOKEN, ' ')
    .toLowerCase();
  return new Set(
    cleaned
      .split(/[^a-z0-9가-힣]+/i)
      .filter((w) => w.length >= 3 && !KEYWORD_STOPWORDS.has(w) && !/^\d+$/.test(w))
      .map(stem),
  );
}

// Issue keys written immediately next to a citation — "(MOBL-65)
// [sig-60]", "MOBL-65 [sig-60]", "[sig-60] (MOBL-65)" — are bound to
// that citation specifically. Checking keys only against the union of
// every citation in the sentence let a wrong key through whenever a
// second citation in the same sentence happened to allow it.
function boundKeys(sentence) {
  const bound = [];
  for (const match of sentence.matchAll(CITATION_TOKEN)) {
    const before = sentence.slice(0, match.index);
    const after = sentence.slice(match.index + match[0].length);
    const keyBefore = before.match(/([A-Z][A-Z0-9_]*-\d+)\W{0,3}$/);
    // After-binding only in the parenthesised form "[sig-60]
    // (MOBL-65)"; "[sig-2], MOBL-63 ..." starts a new clause about a
    // different issue and must not bind MOBL-63 to sig-2.
    const keyAfter = after.match(/^\]\s*\(\s*([A-Z][A-Z0-9_]*-\d+)\s*\)/);
    if (keyBefore) bound.push({ citationId: match[0], key: keyBefore[1] });
    if (keyAfter) bound.push({ citationId: match[0], key: keyAfter[1] });
  }
  return bound;
}

// Splits a draft into claim-sized sentences. Table rows count as one
// sentence each, so a verdict table row is checked as a unit.
function sentencesOf(narrative) {
  return String(narrative || '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
}

// --- Verdict claims ------------------------------------------------------------
//
// Keyword overlap cannot judge a verdict claim: "MOBL-58 is Proven and
// done [verdict-1]" shares vocabulary with a Contradicted summary while
// stating the opposite conclusion. A sentence citing a verdict must
// therefore name the verdict exactly — in English, even inside a Korean
// sentence — and must not negate it. Stating a different verdict name,
// negating the real one, or omitting the name are all mismatches. The
// agent is told to state the actual verdict positively.

const VERDICT_NAMES = ['Proven', 'Claimed only', 'Contradicted', 'Not ready'];

function actualVerdictOf(citation) {
  if (citation.verdict) return citation.verdict;
  // Citations rebuilt elsewhere may only carry the summary, whose
  // prefix is the verdict name ("Contradicted: Marked Done, ...").
  const prefix = String(citation.summary || '').split(':')[0].trim();
  return VERDICT_NAMES.find((v) => v.toLowerCase() === prefix.toLowerCase()) || null;
}

function verdictMentions(sentence) {
  const mentions = [];
  for (const name of VERDICT_NAMES) {
    const pattern = new RegExp(`\\b${name.replace(' ', '\\s+')}\\b`, 'gi');
    for (const match of sentence.matchAll(pattern)) {
      const before = sentence.slice(Math.max(0, match.index - 24), match.index);
      const after = sentence.slice(match.index + match[0].length, match.index + match[0].length + 16);
      const negated =
        /\b(?:not|never|no longer|isn'?t|aren'?t|wasn'?t|weren'?t)\s+(?:\w+\s+)?$/i.test(before) ||
        /^\s*(?:가|이|은|는)?\s*(?:아니|아님)/.test(after);
      mentions.push({ name, negated });
    }
  }
  return mentions;
}

function verdictProblems(sentence, citation) {
  const actual = actualVerdictOf(citation);
  if (!actual) return [];
  const mentions = verdictMentions(sentence);
  const problems = [];
  const positiveActual = mentions.some((m) => m.name === actual && !m.negated);
  for (const mention of mentions) {
    if (mention.name === actual && mention.negated) {
      problems.push(
        `Sentence negates the actual verdict "${actual}" cited as [${citation.id}]; state the verdict positively`,
      );
    } else if (mention.name !== actual && !mention.negated) {
      problems.push(
        `Sentence states verdict "${mention.name}" but [${citation.id}] is "${actual}": "${citation.summary}"`,
      );
    }
  }
  if (!positiveActual && problems.length === 0) {
    problems.push(
      `Sentence cites verdict [${citation.id}] without naming it; state the actual verdict "${actual}" (English verdict name, even in a Korean sentence)`,
    );
  }
  return problems;
}

// Person-name swaps ("sole knowledge held by Mitch Davis" when the
// summary names Yeonwoong Kim) share every other keyword with the
// summary, so overlap passes them. A capitalised two-word name in a
// single-citation sentence that appears nowhere in the summary, while
// the summary itself names someone, is a mismatch.
function nameProblems(sentence, citation) {
  const namePattern = /\b[A-Z][a-z]+ [A-Z][a-z]+\b/g;
  const summaryNames = String(citation.summary || '').match(namePattern) || [];
  if (summaryNames.length === 0) return [];
  const problems = [];
  for (const name of sentence.match(namePattern) || []) {
    if (VERDICT_NAMES.includes(name)) continue;
    if (!String(citation.summary).includes(name)) {
      problems.push(
        `Sentence names "${name}" but [${citation.id}] summary names ${summaryNames.join(', ')}: "${citation.summary}"`,
      );
    }
  }
  return problems;
}

// narrative: the agent's draft, with citation IDs inline like [sig-3].
// citationIds: optional extra IDs the agent declares it used.
// citations: the server-recomputed ground truth for the same bundle.
//
// Returns ok=false with the specific problems when the draft cites IDs
// that do not exist, omits a key signal, states a date or issue key that
// disagrees with the citation it leans on, or makes a dated/keyed factual
// claim with no citation at all.
export function verifyCitations({ narrative, citationIds, citations }) {
  const byId = new Map((citations || []).map((c) => [c.id, c]));
  const used = [...new Set([...citationIdsIn(narrative), ...(citationIds || [])])];

  const unknownIds = used.filter((id) => !byId.has(id));

  const uncitedKeyCitations = (citations || [])
    .filter((c) => c.key && !used.includes(c.id))
    .map((c) => ({ id: c.id, kind: c.kind, summary: c.summary }));

  const mismatches = [];
  const uncitedFactClaims = [];

  for (const sentence of sentencesOf(narrative)) {
    const citedHere = citationIdsIn(sentence).filter((id) => byId.has(id));
    const dates = [...new Set(sentence.match(DATE_TOKEN) || [])];
    const keys = [...new Set(sentence.match(ISSUE_KEY_TOKEN) || [])];

    if (citedHere.length === 0) {
      // A sentence naming a date or an issue key is a factual claim;
      // without a citation it is exactly what this layer drops.
      if (dates.length > 0 || keys.length > 0) {
        uncitedFactClaims.push(sentence.slice(0, 200));
      }
      continue;
    }

    const allowedDates = new Set(citedHere.map((id) => byId.get(id).date).filter(Boolean));
    for (const date of dates) {
      if (allowedDates.size > 0 && !allowedDates.has(date)) {
        mismatches.push({
          citationIds: citedHere,
          problem: `Date ${date} does not match the cited signal date(s): ${[...allowedDates].join(', ')}`,
          sentence: sentence.slice(0, 200),
        });
      }
    }

    const allowedKeys = new Set(citedHere.flatMap((id) => byId.get(id).issueKeys || []));
    for (const key of keys) {
      if (allowedKeys.size > 0 && !allowedKeys.has(key)) {
        mismatches.push({
          citationIds: citedHere,
          problem: `Issue key ${key} does not appear in the cited signal(s)`,
          sentence: sentence.slice(0, 200),
        });
      }
    }

    // A key bound to one citation must belong to that citation, even
    // when another citation in the sentence would allow it.
    for (const { citationId, key } of boundKeys(sentence)) {
      const citation = byId.get(citationId);
      if (!citation || !(citation.issueKeys || []).length) continue;
      if (!citation.issueKeys.includes(key) && allowedKeys.has(key)) {
        mismatches.push({
          citationIds: [citationId],
          problem:
            `Issue key ${key} is written next to [${citationId}], but that ` +
            `citation is about ${citation.issueKeys.join(', ')}: "${citation.summary}"`,
          sentence: sentence.slice(0, 200),
        });
      }
    }

    // Verdict claims are checked exactly, whatever else the sentence
    // states: a flipped or negated verdict is the conclusion changing.
    for (const id of citedHere) {
      const citation = byId.get(id);
      if (citation.kind !== 'verdict') continue;
      for (const problem of verdictProblems(sentence, citation)) {
        mismatches.push({ citationIds: [id], problem, sentence: sentence.slice(0, 200) });
      }
    }

    // Content check: a dated/keyed factual claim leaning on a single
    // citation must share content keywords with that citation's
    // summary, or it is describing a different signal. One shared word
    // is not enough for a sentence with real content — generic words
    // are stopwords, and a longer claim needs at least two ties.
    if (citedHere.length === 1) {
      const citation = byId.get(citedHere[0]);
      for (const problem of nameProblems(sentence, citation)) {
        mismatches.push({ citationIds: citedHere, problem, sentence: sentence.slice(0, 200) });
      }
    }
    if (citedHere.length === 1 && (dates.length > 0 || keys.length > 0)) {
      const citation = byId.get(citedHere[0]);
      const summaryKeywords = contentKeywords(citation.summary);
      const sentenceKeywords = contentKeywords(sentence);
      const sentenceHangul = /[가-힣]/.test(sentence);
      const summaryHangul = /[가-힣]/.test(citation.summary || '');
      const latinSentenceKeywords = [...sentenceKeywords].filter((w) => /^[a-z0-9]+$/.test(w));
      const crossScript = sentenceHangul && !summaryHangul && latinSentenceKeywords.length === 0;
      const overlap = [...summaryKeywords].filter((w) => sentenceKeywords.has(w)).length;
      const required = sentenceKeywords.size >= 4 ? 2 : 1;
      // A verdict sentence naming the exact verdict is already checked
      // precisely above; its content keywords may legitimately be only
      // the verdict name itself.
      const exactVerdict =
        citation.kind === 'verdict' &&
        verdictMentions(sentence).some(
          (m) => m.name === actualVerdictOf(citation) && !m.negated,
        );
      if (!crossScript && !exactVerdict && summaryKeywords.size >= 2 && overlap < required) {
        mismatches.push({
          citationIds: citedHere,
          problem:
            `Citation [${citedHere[0]}] summary ("${String(citation.summary).slice(0, 120)}") ` +
            `shares ${overlap} content keyword(s) with this sentence (needs ${required}); ` +
            `the claim may describe a different signal`,
          sentence: sentence.slice(0, 200),
        });
      }
    }
  }

  const ok =
    unknownIds.length === 0 &&
    uncitedKeyCitations.length === 0 &&
    mismatches.length === 0 &&
    uncitedFactClaims.length === 0;

  return {
    ok,
    usedCitationIds: used,
    unknownIds,
    uncitedKeyCitations,
    mismatches,
    uncitedFactClaims,
    instruction: ok
      ? 'Every factual claim is backed by a citation that exists. The draft may be sent as written.'
      : 'Fix the draft before sending: drop claims citing unknown IDs, cite or remove uncited factual claims, correct mismatched dates/issue keys/names, state each cited verdict by its exact English name without negating it, and include the uncited key signals. Then verify again.',
  };
}
