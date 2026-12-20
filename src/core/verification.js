// Verification-comment reading for ProveDone.
//
// Pure functions, no I/O. A comment that merely contains the word
// "verified" is not a verification: "Not tested. Do not release.",
// "Can you verify?" and "Not approved" all mention verification words and
// none of them is a sign-off. Each comment is read clause by clause and
// classified as one of:
//
//   verified   — a positive sign-off ("Verified on staging", "테스트 완료")
//   rejected   — failure or rejection ("tests failed", "Do not release",
//                "Not approved", "반려", "실패")
//   unverified — verification explicitly negated ("not tested yet",
//                "미검증", "검증 안 됨")
//   requested  — a question or a request for verification ("Can you
//                verify?", "Please test", "확인 부탁드립니다")
//   none       — no verification language at all
//
// Priority inside one comment is rejected > unverified > verified >
// requested: "verified on Android, failed on iOS" is a rejection.
//
// Across comments the latest decisive record (verified / rejected /
// unverified) wins — a later "Verified after the fix" supersedes an
// earlier "tests failed", and a later "regression found" supersedes an
// earlier "LGTM". Comment order uses the edit time when the comment was
// edited, because the text we can read is the edited text.
//
// Pattern-based and deliberately conservative: when in doubt a comment is
// not a sign-off.

export const VERIFICATION_CLASSES = {
  VERIFIED: 'verified',
  REJECTED: 'rejected',
  UNVERIFIED: 'unverified',
  REQUESTED: 'requested',
  NONE: 'none',
};

const C = VERIFICATION_CLASSES;

// Positive verification vocabulary (matched per clause).
const VERIFY_EN =
  /\b(verified|verify|verifying|tested|test(?:s)? pass(?:ed|es)?|qa pass(?:ed)?|approved?|reviewed|confirmed|checked|lgtm|signed off|sign-off)\b/i;
const VERIFY_KO = /(검증|확인|승인|테스트\s*(?:완료|통과|했|함)|리뷰\s*완료|검토\s*완료)/;

// Explicit rejection phrases. Several contain a negator themselves, so
// they are matched before the generic negation logic.
const REJECT_PHRASES_EN =
  /\bneeds?\s+(?:more\s+|some\s+)?(?:changes|rework|fixes|fixing|another pass)\b|\bchanges (?:needed|required)\b|\b(do not|don't|dont|cannot|can't|won't|must not|should not|shouldn't)\s+(release|ship|merge|deploy|close|approve|go live)\b|\bnot\s+(approved|accepted|ready to (?:ship|release|merge))\b|\b(no-go|no go|hold the release|send(?:ing)? (?:it )?back|changes requested|request(?:ing|ed)? changes)\b/i;
const REJECT_PHRASES_KO =
  /(반려|승인\s*불가|미승인|불합격|배포\s*(?:금지|보류|하지\s*마)|릴리스\s*(?:금지|보류)|머지\s*(?:금지|보류)|재작업|되돌려|돌려보냅)/;

// Failure vocabulary: a failure term that is itself negated ("no
// failures", "nothing failed", "didn't fail") or repaired ("fixed the
// failing test") is not a failure.
const FAILURE_EN =
  /\b(fail(?:s|ed|ure|ures)?|failing(?!\s+tests?\b)|rejected|broken|breaks|crash(?:es|ed|ing)?|does(?:n't| not) (?:work|pass)|did(?:n't| not) (?:work|pass)|not working|bug(?:s)? found|still (?:broken|failing|reproduces|seeing|getting|hitting))\b/i;
// A defect that is present: "confirmed the bug", "found one bug", "the
// bug is still there". Verification verbs aimed at a defect report the
// defect, not a sign-off. A defect followed by fixed/resolved/gone is a
// fix report and is left alone; a negated one ("no bugs") is not a defect.
const DEFECT_EN =
  /\b(?:bug|defect|error|problem|regression|crash)(?:s)?\b(?![\s-]*(?:fix|fixes|fixed|is fixed|was fixed|are fixed|has been fixed|is resolved|was resolved|resolved|is gone|no longer|patch|handling|messages?|codes?|logs?|reports?|tracker|page|state|path|cases?|rate|budget))|\bfound (?:a|an|one|two|three|another|some|new|\d+)\b.{0,20}?\b(?:issue|issues)\b|\bstill (?:there|happens|happening|occurs|present|reproducible)\b/i;
// Fourth-round review, 2026-12-20 (public Jira sample, eval/): bug
// tickets talk about bugs. "The regression is also in 4.22.x" on a
// merged fix, "bug-fix releases", "Solr should reject such names" are
// discussion, not a failed verification. A defect noun reports a live
// defect only next to a verification or discovery verb ("confirmed the
// bug", "found one bug", "the bug is still there").
const DEFECT_CONTEXT =
  /\b(?:confirm\w*|verif\w*|tested|testing|checked|reviewed|qa|found|finding|seeing|saw|hit|hitting|reproduc\w*|still|another)\b/i;
// A failure the same sentence calls unrelated or already repaired is not
// a live failure: "usual simulator failures but nothing related to this",
// "check style failed in CI, I patched and pushed".
const FAILURE_UNRELATED =
  /\b(?:unrelated|not related|nothing related|pre-?existing|usual|known flak\w+)\b/i;
const FAILURE_REPAIRED_AFTER =
  /\b(?:fail\w*|broken|breaks)\b.*\b(?:patched|fixed|resolved|addressed|re-?ran)\b/i;
const DEFECT_KO = /(?:문제|버그|오류|결함)\s*(?:가|이|는|은)?\s*(?:있|남아|여전|재현|발생|발견)/;
// Words that, just before a failure term, mean it was repaired.
const REPAIRED_EN = /\b(fixed|fix|fixes|fixing|resolved|repaired|addressed|patched|removed|deflaked)\b/i;

const FAILURE_KO = /(실패|오류\s*(?:발생|남|재현)|깨짐|깨져|재현됨|안\s*됨|안\s*돼|안\s*되(?:네|요|고)|동작\s*안|작동\s*안|버그\s*발견)/;

// English negators that flip a following verification or failure word.
const NEGATOR_EN =
  /\b(not|never|no|none|nothing|without|cannot|can't|couldn't|didn't|don't|doesn't|hasn't|haven't|isn't|wasn't|weren't|won't|yet to|unable to|zero|(?<![\d.])0(?![\d.]))\b/i;
// Korean negation is mostly postfixed to the verb, plus a 미- prefix.
const UNVERIFIED_KO =
  /(미\s*(?:검증|확인|테스트)|(?:검증|확인|테스트|승인|리뷰|검토)\s*(?:을|를|이|가|은|는)?\s*(?:안|못|않|없|전|아직|필요|예정|대기|중)|아직\s*(?:검증|확인|테스트|승인))/;
const UNVERIFIED_EN = /\b(untested|unverified|unreviewed|unconfirmed|not yet (?:tested|verified|reviewed|approved))\b/i;

// Verification that is stale or must be redone: "verified last sprint,
// needs recheck". Treated as not verified now.
const STALE_EN =
  /\b(?:needs?|requires?|to be|should be|must be)\s+(?:a\s+)?(?:re-?check\w*|re-?verif\w*|re-?test\w*|re-?review\w*|re-?validat\w*|re-?confirm\w*)\b|\b(?:stale|outdated|out of date)\b/i;
const STALE_KO = /(재\s*(?:검증|확인|테스트)|다시\s*(?:검증|확인|테스트))\s*(?:필요|해야|요망)/;

// Base/imperative verbs and future or conditional wording: "Approve once
// CI is green", "will verify tomorrow" — a promise or a condition, not a
// sign-off. An explicit "I approve" / "we verify" stays a sign-off.
const VERIFY_BASE = /^(verify|verifying|approve|sign-off)$/i;
const FIRST_PERSON_SIGNOFF = /\b(?:i|we)\s+(?:hereby\s+)?(?:approve|verify)\b(?!.*\b(?:once|when|if|after|until|as soon as|provided)\b)/i;
const FUTURE_OR_CONDITION_EN =
  /\b(?:will|'ll|going to|shall|to be|should be|must be|(?:could|can|would|might|may) be|once|until|as soon as|provided|pending|if)\b/i;
const FUTURE_KO = /(다음\s*(?:주|달|스프린트|번)|내일|나중에|추후|이후에|예정|하겠|할게|할\s*것|할\s*계획|할\s*거)/;

// Sign-off dialect that carries no verification verb: "+1", "LGTM",
// "looks good", "works as expected", "CI looks clean", "10 runs of the
// test passed", "Successful TC suite run". Fourth-round review: on a
// public Jira sample the old vocabulary found 2 of 17 real sign-offs.
const SIGNOFF_EN =
  /(?:^|[\s(])\+1(?=$|[\s.,!)])|\blgtm\b|\blooks good\b|\bship it\b|\bworks (?:as expected|fine|well|now|for me|on|in)\b|\bsign(?:ed)?[- ]?off (?:complete|completed|done|given|received)\b|\b(?:tests?|test runs?|runs?|iterations?|suite|ci|build|checks?|pipeline)\b[^.;]{0,40}?\b(?:pass(?:ed|es|ing)?|(?:is|are|was|were|looks?)(?: not|n't)? (?:ok|okay|green|clean))\b|\bsuccessful\w*\b[^.;]{0,40}?\b(?:run|suite|build)\b/i;
const SIGNOFF_CONDITION = /\b(?:once|until|as soon as|provided|pending|if|assuming|will|'ll|going to)\b/i;

// Weak verification verbs are ordinary words too: "I checked the
// calendar", "Reviewed the requirements doc before starting", "Approved
// budget is attached". They count as a sign-off only when they stand
// alone ("Reviewed and approved."), point at the work ("checked the
// fix", "confirmed on staging") or state a clean result ("checked — no
// issues found"). Used as an adjective ("the verified badge", a
// "tested" label) no verification word is a sign-off.
const WEAK_VERB = /^(?:checked|reviewed|confirmed|approved?|approve)$/i;
const ADJECTIVE_BEFORE = /(?:\b(?:a|an|the|this|that|our|your|its|their)\s+|["'“‘`])$/i;
const PARTICIPLE = /^(?:verified|tested|approved|reviewed|confirmed|checked)$/i;
const WORK_OBJECT =
  /^(?:$|(?:and|by|on|in|against|with|locally|manually|working|ok|okay|fine|good|no)\b|(?:it|this|that|these|those|them|everything|all)\b|(?:(?:the|this|that|your|his|her|their|my|our)\s+)?(?:(?:latest|new|updated|final)\s+)?(?:fix|fixes|change|changes|patch|pr|pull request|mr|merge request|build|feature|branch|release|behaviou?r|page|output|results?|code|diff|commit|implementation|ticket|issue|story|work|deployment|deploy|version|flow|screen|ui|api|endpoint|tests?|bug|defect|problem|regression|error|crash)\b)/i;

// Requests and questions.
const REQUEST_EN =
  /^\s*(?:(?:@\S+|\[~[^\]]+\])[\s,]*)*(?:can|could|would|will|did|has|have|is|was|does|should)\s+(?:you|someone|anyone|we|it|this|they|qa)\b|^\s*(?:(?:@\S+|\[~[^\]]+\])[\s,]*)*(?:please|pls|plz|kindly)\b|\b(?:needs?|requires?|waiting (?:for|on)|pending|awaiting|ready for|request(?:ing)?)\s+(?:a\s+|an\s+)?(?:review|verification|testing|qa|approval|sign-?off|test)\b|\b(?:needs?|requires?) to be (?:verified|tested|reviewed|approved)\b/i;
const REQUEST_KO =
  /(부탁|요청|해\s*주세요|해주세요|해\s*주실|해주실|해\s*주시|해주시|바랍니다|필요합니다|가능할까요|가능한가요|나요|까요|습니까|했어요\s*\?|됐나요|되었나요)/;

function sentencesOf(text) {
  // Keep the terminator so questions stay recognizable.
  return String(text || '')
    .split(/(?<=[.!?。？！])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clausesOf(sentence) {
  return sentence
    .split(/[,;:]|\s+(?:but|however|although|though|yet)\s+|\s+(?:하지만|그러나|다만)\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

// True when a negator appears within `window` words before the match.
function negatedBefore(clause, match, window = 3) {
  if (!match) return false;
  const before = clause.slice(0, match.index).trim().split(/\s+/).filter(Boolean);
  const scope = before.slice(-window).join(' ');
  return NEGATOR_EN.test(scope);
}

function failureIsLive(clause, match, sentence = clause, window = 3) {
  if (!match || negatedBefore(clause, match)) return false;
  if (FAILURE_UNRELATED.test(sentence) || FAILURE_REPAIRED_AFTER.test(sentence)) return false;
  const before = clause.slice(0, match.index).trim().split(/\s+/).filter(Boolean).slice(-window).join(' ');
  return !REPAIRED_EN.test(before);
}

// The first verification word in the clause that is really used as one:
// not an adjective ("the verified badge"), and for weak verbs only with
// the work or a result as its object.
function verificationMatch(clause) {
  const pattern = new RegExp(VERIFY_EN.source, 'gi');
  for (const match of clause.matchAll(pattern)) {
    const before = clause.slice(0, match.index);
    if (PARTICIPLE.test(match[1]) && ADJECTIVE_BEFORE.test(before)) continue;
    if (WEAK_VERB.test(match[1])) {
      const after = clause
        .slice(match.index + match[0].length)
        .replace(/^[\s—–\-:.!)]+/, '');
      if (!WORK_OBJECT.test(after)) continue;
    }
    return match;
  }
  return null;
}

function classifyClause(clause, sentence = clause) {
  if (REJECT_PHRASES_EN.test(clause) || REJECT_PHRASES_KO.test(clause)) return C.REJECTED;

  if (STALE_EN.test(clause) || STALE_KO.test(clause)) return C.UNVERIFIED;

  // A future or scheduled verification in Korean ("검증은 다음 주에").
  if (VERIFY_KO.test(clause) && FUTURE_KO.test(clause)) return C.REQUESTED;

  if (UNVERIFIED_EN.test(clause) || UNVERIFIED_KO.test(clause)) {
    // "아직 확인 중" / "검증 필요" read as requests, not as a negation of
    // something that happened.
    if (/(필요|예정|대기|중)/.test(clause) && !/(안|못|않|없|미)/.test(clause)) {
      return C.REQUESTED;
    }
    return C.UNVERIFIED;
  }

  if (failureIsLive(clause, clause.match(FAILURE_EN), sentence)) return C.REJECTED;
  if (
    DEFECT_CONTEXT.test(sentence) &&
    failureIsLive(clause, clause.match(DEFECT_EN), sentence, 5)
  ) {
    return C.REJECTED;
  }
  if (FAILURE_KO.test(clause) || DEFECT_KO.test(clause)) return C.REJECTED;

  const signoff = clause.match(SIGNOFF_EN);
  if (signoff) {
    if (NEGATOR_EN.test(signoff[0]) || negatedBefore(clause, signoff)) return C.REJECTED;
    if (SIGNOFF_CONDITION.test(clause)) return C.REQUESTED;
    return C.VERIFIED;
  }

  const verify = verificationMatch(clause);
  if (verify) {
    if (negatedBefore(clause, verify)) return C.UNVERIFIED;
    const before = clause.slice(0, verify.index);
    if (VERIFY_BASE.test(verify[1]) && !FIRST_PERSON_SIGNOFF.test(clause)) return C.REQUESTED;
    if (FUTURE_OR_CONDITION_EN.test(before)) return C.REQUESTED;
    if (VERIFY_BASE.test(verify[1]) && FUTURE_OR_CONDITION_EN.test(clause)) return C.REQUESTED;
    return C.VERIFIED;
  }
  if (VERIFY_KO.test(clause)) return C.VERIFIED;
  return C.NONE;
}

const PRIORITY = [C.REJECTED, C.UNVERIFIED, C.VERIFIED, C.REQUESTED, C.NONE];

// Classifies one comment's text. Returns { class, excerpt }.
export function classifyVerificationComment(text) {
  const found = [];
  for (const sentence of sentencesOf(text)) {
    const isQuestion = /[?？]\s*$/.test(sentence);
    const isRequest = REQUEST_EN.test(sentence) || REQUEST_KO.test(sentence);
    for (const clause of clausesOf(sentence)) {
      let cls = classifyClause(clause, sentence);
      // A question or request about verification is not a verification.
      // Failures stay failures even inside a question ("Why did tests fail?"
      // still reports a failure).
      if ((cls === C.VERIFIED || cls === C.UNVERIFIED) && (isQuestion || isRequest)) {
        cls = C.REQUESTED;
      }
      if (cls === C.NONE && (isQuestion || isRequest) && /(verif|test|review|approv|qa|검증|확인|테스트|승인|리뷰|검토)/i.test(clause)) {
        cls = C.REQUESTED;
      }
      if (cls !== C.NONE) found.push({ cls, excerpt: sentence.slice(0, 160) });
    }
  }
  for (const cls of PRIORITY) {
    const hit = found.find((f) => f.cls === cls);
    if (hit) return { class: cls, excerpt: hit.excerpt };
  }
  return { class: C.NONE, excerpt: null };
}

function commentTime(comment) {
  const t = new Date(comment.updated || comment.created || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

const DECISIVE = new Set([C.VERIFIED, C.REJECTED, C.UNVERIFIED]);

// Reads all comments and returns the effective verification state:
// {
//   state: 'verified' | 'rejected' | 'unverified' | 'requested' | 'none',
//   latest: { author, created, updated, class, excerpt, independent },
//   independent: boolean,   // state 'verified' backed by a non-assignee
//   selfOnly: boolean,      // state 'verified' only by the assignee
//   superseded: [records],  // earlier decisive records that disagree
//   records: [records],     // every classified comment, oldest first
// }
export function readVerification(comments, assigneeAccountId) {
  const records = (comments || [])
    .map((comment, index) => {
      const { class: cls, excerpt } = classifyVerificationComment(comment.text);
      return {
        index,
        author: comment.author || 'unknown',
        authorAccountId: comment.authorAccountId || null,
        created: comment.created || null,
        updated: comment.updated || null,
        class: cls,
        excerpt,
        // Unknown author ids are never treated as independent.
        independent: Boolean(
          comment.authorAccountId && comment.authorAccountId !== assigneeAccountId,
        ),
        at: commentTime(comment),
      };
    })
    .filter((r) => r.class !== C.NONE)
    .sort((a, b) => a.at - b.at || a.index - b.index);

  const decisive = records.filter((r) => DECISIVE.has(r.class));
  const latest = decisive[decisive.length - 1] || null;

  if (!latest) {
    const request = records.filter((r) => r.class === C.REQUESTED).pop() || null;
    return {
      state: request ? C.REQUESTED : C.NONE,
      latest: request,
      independent: false,
      selfOnly: false,
      superseded: [],
      records,
    };
  }

  const superseded = decisive.filter((r) => r !== latest && r.class !== latest.class);

  if (latest.class !== C.VERIFIED) {
    return { state: latest.class, latest, independent: false, selfOnly: false, superseded, records };
  }

  // Verified: only sign-offs after the last negative record count, and an
  // independent one among them is what makes it evidence.
  let lastNegativeIndex = -1;
  decisive.forEach((r, i) => {
    if (r.class !== C.VERIFIED) lastNegativeIndex = i;
  });
  const validSignOffs = decisive.slice(lastNegativeIndex + 1).filter((r) => r.class === C.VERIFIED);
  const independentSignOff = validSignOffs.filter((r) => r.independent).pop() || null;
  return {
    state: C.VERIFIED,
    latest: independentSignOff || latest,
    independent: Boolean(independentSignOff),
    selfOnly: !independentSignOff,
    superseded,
    records,
  };
}
