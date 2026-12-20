# Measured accuracy

Two measurements on public Jira data, using locally cached exports. They were added in the fourth review round (2026-12-20) because
unit tests written by the author only show that the rules do what the
author expected.

## 1. Verification comments (`verification-comments.json`)

**Question:** when the classifier says a comment is a sign-off, is it?
And does it call ordinary discussion a rejection?

**Sample.** 279 comments from 10 public Apache Jira projects (CAMEL,
CASSANDRA, FLINK, HBASE, HIVE, IGNITE, KAFKA, NIFI, SOLR, SPARK): the
last three human comments of issues resolved in 2026, 15–400 characters,
bot accounts removed, up to 30 per project chosen at random with a fixed
seed (NIFI had only 9). Each row names its source issue and comment id.

**Labels.** verified / rejected / requested / none, plus `ambiguous`
(4 rows, excluded from scoring). All labels were fixed before any rule
was changed. Rows were split by a hash of the comment id into `dev`
(143 scored) and `heldout` (132 scored). Rules were changed looking at
`dev` errors only; `heldout` was scored once after the change.

| | Before (rules at 436e582) | After, first held-out run |
|---|---|---|
| Held-out sign-off precision | 2/2 | 8/8 |
| Held-out sign-off recall | 2/9 | 8/9 |
| Held-out false sign-offs among other comments | 0/123 | 0/123 |
| Held-out false rejections among other comments | 2/131 | 1/131 |
| Dev sign-off recall | 0/8 | 8/8 |
| Dev false rejections | 8/141 | 0/141 |

The one held-out miss was "5.0 CI looks clean, and have +1 …": the
version number's `0` was read as a negator. That was fixed afterwards;
with the fix the held-out split scores 9/9 and 0/131, but that number is
no longer blind and is not the headline.

The repository includes IDs, labels and normalized text hashes in
`labels.json`. Raw comments stay local. To reproduce, retrieve each public
comment by issue key and comment ID from Apache Jira REST v2, collapse whitespace
to one space and trim. Replace sha256 with text in a local copy named
`verification-comments.json`. The scorer verifies every row before scoring.

```bash
node scripts/eval-verification.mjs heldout --errors
```

**What this does not show.**

- Only 17 of the 275 scored comments are sign-offs. Precision on "other"
  comments rests on 258 rows; recall rests on 17.
- Labels were assigned in one pass by the same AI assistant that edited
  the rules, not by independent annotators. The split keeps the rules
  from being fitted to the held-out rows; it does not make the labels
  independent.
- Apache projects review patches in public ("+1", "LGTM", "CI looks
  clean"). A product team's "verified on staging" dialect is covered by
  unit tests only. Korean is covered by unit tests only.
- Hand-written adversarial sentences ("I checked the calendar", "Approved
  budget is attached") went from 6/20 to 18/20. They were written before
  the change but used while making it, so they are regression tests
  (`test/review4.test.js`), not a held-out score.

## 2. Earliest visible wobble (`scripts/backtest-public-jira.mjs`)

**Question:** does the rule say anything, or does it fire on every
project?

**Sample.** 500 issues per project created January–October 2026 from
CASSANDRA, FLINK, HBASE, KAFKA and SOLR, with changelogs, cut into 25
windows of 100 issues ordered by last update — the shape the app sees.

| Rule | Windows with a wobble date |
|---|---|
| Old: first core signal, or first day with 3+ new issues after 30 days | 25 / 25 (three of them with no reopen, block or reversal) |
| New: first 7-day window holding max(2, 2 × typical week + 1) core signals | 10 / 25 |

22 of the 25 windows contain at least one core signal; under the new
rule 12 of those are reported as isolated signals, not wobbles.

**What this does not show.** There is no ground truth for "this project
wobbled", so this measures selectivity, not correctness. The threshold
is a rule of thumb. Open-source projects reopen and link issues
differently from product teams.

The raw exports are not in the repository. To reproduce, save Jira REST
v2 search results (`expand=changelog`) as `window_<PROJECT>.json` in a
directory and run:

```bash
node scripts/backtest-public-jira.mjs <dir> 100
```
