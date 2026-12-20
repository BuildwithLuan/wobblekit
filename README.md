# WobbleKit

**Why did this project wobble, and when could we first see it?**

WobbleKit is a flight recorder for Jira projects. Like an aircraft
black box, it records the signals a project emits — scope additions, status
transitions, reopened issues, blocked work, decision reversals, and Done
claims with no evidence behind them — and replays them as a dated sequence:
*"On October 8, a direction the team had rejected quietly came back. In the
week after, an issue reopened, work got blocked, and the median review wait
went from 24 to 60 hours."* (That sentence is what the built-in sample
incident computes — see **Replay a sample incident** below.)

It does not predict the future. It rewinds a project that already wobbled and
shows the earliest date the wobble was visible in the signals. Replay is
provable; prediction is a claim. And because the recorder also knows where
knowledge is concentrated in one person, the same data answers a forward
question: **what stops if someone takes a long break — and what should they
hand over first?** The point is not judging people. The point is letting
people rest without the project stopping.

Built for Codegeist 2026 ("Build with context. Ship with confidence."),
Apps for Software Teams category, with the Best Agents (Rovo) and Best app
with Atlassian MCP bonuses.

For engineering leads preparing a retrospective or a handover.
[Try the sample](#judge-test-instructions-5-minutes) · [Review the evaluation](eval/README.md)

In live collections we group by account ID when available. Matching display names
get numbered labels within a replay. Missing IDs fall back to names.
Open workload contributes at most three base points. Dependencies, sole coverage,
duration and deadlines can raise the rating. These are planning heuristics.

## Replay → Explain → Prevent

Everything feeds one question: *why did this project wobble, and when could
we first see it?* The product is ordered the way a post-mortem runs:

- **Replay** — when did it start? Signal timeline, decision reversals,
  reopened and blocked work, and a deterministically computed
  *earliest visible wobble*. A wobble is a cluster, measured against
  the project's own rhythm: the first exact-dated core signal
  (reversal, reopen, or changelog-dated block) that opens a 7-day
  window holding at least max(2, 2 × the typical week + 1) core
  signals. One reopen in a healthy project is shown as an isolated
  signal, not a wobble; scope surges are context only. The threshold
  is a rule of thumb, not a calibrated value, and the UI says so.
  Estimated-date signals are labelled and excluded from the
  calculation, never silently dated.
- **Explain** — why? ProveDone evidence verdicts, decision context,
  knowledge concentration, and a before/after comparison around each
  reversal: 7 days each side, the reversal itself excluded, led by
  reopened issues, newly blocked work, further reversals, and the
  median review wait (time issues sat in a review status, from exact
  changelog transitions); the all-signals count is secondary. Temporal,
  not causal, and flagged partial when the window is short.
- **Prevent** — how does it not happen again? Decision Guard warnings,
  the optional workflow gate, and the leave simulator's handover risk.

Three sensors feed those three acts.

### Sensor 1 · ProveDone — Done is a claim. Prove it.

An issue panel (`jira:issuePanel`, UI Kit) checks whether an issue marked
Done is actually backed by evidence. Deterministic rules evaluate subtasks,
blocking issues, remote links, attachments, acceptance criteria, and
verification comments, and return one verdict — `Proven`, `Claimed only`,
`Contradicted`, or `Not ready` — led by the one line that changes the
conclusion. **Proven requires corroboration**: an artifact (link or
attachment — both only prove existence, contents are never verified)
plus checked acceptance criteria or an **independent** verification
comment. A lone `random.txt` attachment is *evidence attached*, not
proof, and stays `Claimed only`.

Verification comments are read, not keyword-matched. Each comment is
classified as *verified*, *rejected* (failed, rejected, "Do not release",
"Not approved", 반려, 실패), *not verified* ("Not tested", 미검증,
검증 안 됨), or *requested* (questions and requests: "Can you verify?",
"Please test", 확인 부탁드립니다). Only a sign-off from someone other
than the assignee counts toward Proven; the assignee's own "verified" is
shown as supporting context. When records conflict, the latest decisive
one wins (an edited comment is ordered by its edit time) and the panel
shows it. A rejection on a Done or In Review issue makes it
`Contradicted`. One button turns each evidence gap into a subtask, skipping gaps
that already have an open subtask. Unsupported Done claims piling up is
itself a wobble signal.

### Sensor 2 · Decision reversals

Decisions are extracted from issue descriptions and comments. The explicit
`Decision: …` marker is the reliable path, but teams that never adopted it
are not locked out: plain decision language ("we decided to …", "agreed
to …", "going with …", "chosen approach is …") is caught too, provided a
concrete direction follows the decision verb — questions, proposals, and
process talk ("we decided to discuss the options") never become decision
records. Reversal language (`supersede`, `revert`, `instead`, "decided not
to", …) flags the quiet return of a rejected direction — but only with
decision context: an inherently decisional verb, a named decision object
(approach, migration, gateway, …), or an existing decision record on the
same issue. Ordinary work language ("reverted the typo fix", "abandoned
cart email") and operations — deploys, rollbacks of a build, tests, CI
config, file clean-up ("Rolled back the deploy of the payment service")
— never become a reversal signal or a guard warning. "Instead of" in a
first decision ("use Postgres instead of MySQL") names the losing
alternative; it counts as a reversal only with stronger language or a
reference back to an earlier direction ("instead of the old one"). If a project has
no decision records at all, the project page says so and shows how to
start: WobbleKit provides the frame, the recording habit is the team's. A timeline without decision
context is just a list; this sensor attaches the *why* to the sequence of events.
**Decision Guard** turns the same records forward: when a new issue's text
resembles a rejected or reversed direction, the issue panel warns before
the team walks back into it — "check the decision record", with the matched
keywords and the recording issue cited.

### Sensor 3 · Knowledge concentration

Per area (component → label → issue type), the app measures how work is
distributed across people: headcount, top-holder share, HHI, and
sole-knowledge areas where only one person holds everything. This connects
stalls to structure: "review stopped" becomes "review stopped because only
one person knows this area." Framing matters: this is knowledge resilience,
not people evaluation. Concentration is approximated from assignees
(weight 1 per issue) plus comment authorship (0.25 per issue commented
on — reviewers and commenters often hold the knowledge, but a comment is
weaker evidence than ownership), and the UI says so. A backup must hold
assigned work or have commented on 2+ issues in the area; one drive-by
comment does not break sole knowledge. The project page also renders the whole
**knowledge map (R&R)**: per area the primary holder, the backup (or none),
and sole-knowledge flags; per person the areas they hold and their open
load.

## Replay a sample incident

The project page opens with a choice: **Analyze this project** or
**Replay a sample incident**. The sample is a fictional 21-day project
(issues `SAMPLE-1` … `SAMPLE-9`), labelled as fictional on every screen,
for sites with no project history yet. Its day-by-day story is written
by hand so you know what to look for — Day 1 start, Day 4 technical
decision, Day 8 reversal, Day 10 block, Day 12 Done with thin evidence,
Day 14 reopen, Day 18 the only payments holder goes on leave, Day 21
release slips — but every verdict, date and count shown for it is
computed by the same functions that analyse a real project
(`summarizeBlackBox`, `evaluateEvidence`, `simulateLeave`). Expected
result: earliest visible wobble on Day 8 (the reversal opens a 7-day
window with the Day 10 block and the Day 14 reopen), in the week after the reversal one reopen, one new
block and median review wait 24h → 60h, the Day 12 Done claim `Claimed
only` (assignee self-test plus a question) turning `Contradicted` on Day
13 ("Not tested on staging. Do not release."), and a high-risk leave
simulation for Mina.

## Leave simulator

On top of sensor 3: pick a person and leave dates, and WobbleKit
shows their sole-knowledge areas, the open issues that would wait, the work
blocked behind them, issues due inside the leave window, a handover list,
and a risk rating that grows with the length of the absence — one day and
thirty days are not the same risk. Long leave is a
feature of a healthy team; this makes it safe to take.

## Surfaces

| Surface | Module | What you get |
|---|---|---|
| Project page | `jira:projectPage` | Signal timeline, knowledge concentration, leave simulator |
| Issue panel | `jira:issuePanel` | ProveDone verdict, evidence checklist, gap subtasks |
| Rovo agent | `rovo:agent` + 3 GET `action`s | "Why did this project wobble?" dated replay; "Is this issue actually done?" claim-by-claim verdict table with citations |
| MCP tools | `rovo:mcp` | `get-evidence-bundle`, `get-project-blackbox`, and `verify-citations` for Rovo Studio custom agents and third-party MCP clients |
| Workflow gate | `jira:workflowValidator` (Preview) | Optional ProveDone gate an admin attaches to a Done transition; blocks Contradicted / Not ready verdicts |

## ProveDone workflow gate (optional, admin-attached)

Observation can become prevention. The app ships a function-based
`jira:workflowValidator` — **WobbleKit ProveDone gate** — with no
configuration UI, so it needs no `manage:jira-configuration` scope and runs
on the existing `read:jira-work` / `write:jira-work` scopes. Because a
transition has no guaranteed interactive user, the gate reads the issue
**as the app** (`asApp`) — read-only, one issue, nothing written. When an admin
adds it to a Done transition in a company-managed project, the transition
evaluates the issue *as if it already had the destination status* with the
same deterministic rules as the panel: **Contradicted** (open subtasks,
unresolved blockers, or a latest verification record that rejects) and
**Not ready** verdicts block the transition with
the headline reason; **Proven** and **Claimed only** pass. Thin evidence is
recorded and visible, not blocked — the gate stops only claims the evidence
actively contradicts. If the evidence cannot be read, the gate fails open
and logs, rather than bricking every Done transition on an API hiccup.

Honest limit: **installing the app does not enable the gate.** A project
admin must add the validator to a Done transition in the workflow editor
(company-managed projects only; the module is a Forge Preview feature), so
it is not reproducible from the install link alone. Everything else in this
README works immediately after install; the gate is depth for teams that
opt in, demonstrated in the video.

## Design choices worth knowing

- **Deterministic core, Rovo narration, verified citations.** Rules fix the
  signals and verdicts; the Rovo agent only writes the story from those
  signals. Every signal, verdict, and warning carries a citation ID
  (`sig-3`, `verdict-1`, `guard-1`, `area-1`), and before answering the
  agent passes its draft to the `verify-citations` action, which recomputes
  the bundle from Jira and deterministically flags unknown IDs, uncited key
  signals, mismatched dates, issue keys or person names, flipped or
  negated verdicts (a sentence citing a verdict must name it exactly),
  and factual claims with no citation. Flagged claims are fixed or dropped — the agent never supplies
  the ground truth it is checked against. No Forge LLM, no external APIs,
  no added usage cost.
- **Honesty rules.** A remote link or attachment proves it exists, not
  that its contents were verified; Proven therefore needs a second,
  independent kind of evidence. Signal dates carry a confidence label:
  changelog timestamps and unedited comments are exact; edited comments
  (Jira keeps no comment edit history, so the text may postdate the
  creation time), description decisions and current blocker state are
  estimated and marked as such. Pull-request merge state is not readable through
  the public Jira REST API, so the app says "linked", never "merged".
  Decision extraction is pattern-based; missing a decision is better than
  inventing one.
- **Minimal scopes.** `read:jira-work` and `write:jira-work` only. The app
  runs on Atlassian infrastructure (Runs on Atlassian eligible). The panel,
  project page, agent actions and MCP tools call Jira as the invoking user
  (`asUser`) and read only what that user can already see. The optional
  workflow gate is the exception: a transition has no guaranteed user
  context, so it reads the one issue being transitioned as the app
  (`asApp`), read-only, and returns only the verdict headline (see
  PRIVACY.md).

## Install (judges)

1. Open the [WobbleKit installation link](https://developer.atlassian.com/console/install/f158565e-7c58-4ddc-87a1-ee25bc1d9647?signature=AYABeLw1TjQ0NThlNjVlLTdjNTgtNGRkYy04N2ExLWVlMjViYzFkOTY0Nw==&product=jira) and install
   **WobbleKit** into a Jira Cloud site where Rovo is enabled.
   You must be a site admin to install.
2. Open any software project and choose **WobbleKit** from the
   project's app menu (under **More** / **Apps** in the project navigation).
3. Open any issue and enable the **WobbleKit** panel from the
   issue's app actions menu.
4. For the agent: open **Chat**, choose **Browse Agents**, and start a chat
   with **WobbleKit** (enable it first if your site requires it).

> Testing on a fresh site? Use a site with existing project history if you
> can — WobbleKit replays signals that have already accumulated, and
> Jira changelog dates cannot be backdated. On an empty project, use the
> demo recipe below to create the signal types; the timeline will show them
> clustered on the day you create them.

## Judge test instructions (5 minutes)

0. **No history yet?** Open the WobbleKit page and choose **Replay a
   sample incident** — a labelled, fictional project analysed by the real
   code. The sample stays in memory. Rovo and issue panels require live issues.
   In a software sandbox, choose **Create demo issues** and confirm the project.
   This writes up to three real tasks or stories as you. Open the routing issue
   to inspect Decision Guard once Jira has indexed the examples. Search for
   `labels = wobblekit-demo-v1` to review them. Existing labelled titles are
   skipped when visible in search. Avoid concurrent runs. No status history is fabricated.
1. **Replay.** Open the WobbleKit page in a project with some
   history. Read the header line (reopened count, decision reversals,
   sole-knowledge areas), then scan the signal timeline for a cluster.
2. **Ask the agent.** In Chat with the WobbleKit agent, ask
   *"Why did the \<PROJECT-KEY\> project wobble? Replay what happened."*
   Expect: the earliest visible date first, a dated sequence with issue
   keys, and one "what would have helped" intervention.
3. **Simulate leave.** On the project page, pick the person holding a
   sole-knowledge area, enter a three-week leave, and run **Simulate leave**.
   Expect: risk rating, issues that would wait, blocked dependents, and a
   handover list.
4. **Check a Done claim.** Open an issue marked Done that still has an open
   subtask (or create Issue A below). The panel should say **Contradicted**
   and name the open subtask. Click **Create evidence subtasks**, then click
   again — nothing duplicates.
5. **Ask about the issue.** Click **Ask WobbleKit in Rovo** on the
   panel, or ask the agent *"Is \<ISSUE-KEY\> actually done?"* Expect a
   claim-by-claim verdict table with citations and a final yes/no line.

### Demo issue recipe

**Issue A — "Release payment fix"** (expect: **Contradicted**)

- Status: Done. Comment: "Deployed, all done."
- One open subtask: "Update release notes" (In Progress).
- No links, no attachments.

**Issue B — "Update onboarding docs"** (expect: **Proven**)

- Status: Done.
- Description contains an "Acceptance Criteria" heading with a task list,
  all items checked.
- Link a Confluence page (or any web link) to the issue.
- A comment from someone other than the assignee: "Verified against the
  published page. Approved."

**Issue C — "Add export button"** (expect: **Not ready**)

- Status: In Review.
- Link a test report (any web link with "test" in the title).
- Acceptance criteria task list with two items unchecked.

**WobbleKit signals** (any project): add a comment
`Decision: use the new gateway for all checkout traffic.` to one issue, then
a second comment `Decision reversed: use the new gateway instead of the old
one. This supersedes the October decision to stay.` Reopen a Done issue,
link one issue as blocking another, and assign all issues in one label area
(e.g. `payments`) to a single person. The timeline, concentration map, and
leave simulator will pick all of it up.

## MCP bonus

The manifest declares one `rovo:mcp` module (`provedone-mcp`, displayed as
"WobbleKit MCP") exposing all three actions as read-only tools
(`actionVerb: GET`), running with the invoking user's own Jira permissions
(`asUser`; only the optional workflow gate reads as the app).

1. **Rovo Studio custom agent**: create or edit a custom agent, add the
   WobbleKit tools ("Get evidence bundle", "Get project wobble replay"),
   then ask it to check a demo issue or replay a project — pass the issue or
   project key explicitly, since outside Jira there is no ambient context.
2. **Third-party MCP client** (Preview): external exposure is off by
   default. A site or org admin enables it in Atlassian Administration under
   **Apps > Sites > your site > Connected apps**, selecting Project Black
   Box and turning on its tools. The client then connects to
   `https://mcp.atlassian.com/forge/<appId>` (`<appId>` is the UUID part of
   `app.id` in `manifest.yml`) and completes an OAuth consent flow scoped to
   sites where the app is installed.

## Measured on public Jira data

Unit tests show the rules do what the author expected. Two measurements
on public Apache Jira data show what they do on comments and histories
the author did not write (method, limits and every number in
[eval/README.md](eval/README.md)):

- **Verification comments.** 279 comments from 10 projects, labelled
  before the rules were changed, half held out. On the held-out half:
  sign-off precision 8/8 and recall 8/9 (was 2/9), no false sign-off in
  123 other comments, false rejections 1/131 (was 2/131). Only 17
  sign-offs in the sample, one labeller, open-source review dialect.
- **Earliest visible wobble.** Over 25 windows of 100 issues from five
  projects, the previous rule reported a wobble in 25 of 25 — it said
  nothing. The cluster rule reports one in 10 of 25. This is
  selectivity, not correctness: there is no ground truth for "wobbled".

## Tests

`npm test` runs the node:test suites for the rule engines (no Jira
needed). Latest run, 2026-12-20, Node 22: **118 tests, 118 pass, 0 fail**.
They include the second-round review counterexamples: negations ("Not
tested. Do not release."), questions ("Can you verify?"), "Not approved",
Korean 안 됨 / 미검증 / 반려, conflicting records (latest wins),
assignee self-verification (never Proven alone), edited comments
(estimated, excluded from the earliest-visible date), reversal window
boundaries (reversal excluded; `[t-7d, t)` before, `[t, t+7d)` after),
review dwell time, and the sample incident. Third-round additions:
verification verbs aimed at a live defect ("Confirmed the bug", "QA
passed, but found one bug", "reviewed the PR, needs changes") are
rejections; conditional, scheduled or stale ones ("Approve once CI is
green", 검증은 다음 주에, "verified last sprint, needs recheck") are not
sign-offs; and deploys, rollbacks, tests, CI config and file clean-up
("Rolled back the deploy of the payment service") or the alternative in
a first decision ("use Postgres instead of MySQL") are not decision
reversals. Fourth-round additions: ordinary uses of verification words
("I checked the calendar", "Approved budget is attached", "the verified
badge") are not sign-offs; sign-off dialect without a verification verb
("+1", "LGTM", "CI looks clean", "10 runs of the test passed") is; bug
talk on a bug ticket ("the regression is also in 4.22.x") is not a
failed verification; and the earliest visible wobble is a cluster
against the project's typical week, not the first signal.

## Development

Prerequisites: Node.js 22.23.4+ or 24.22.1+, Forge CLI, an Atlassian account.

```bash
npm install -g @forge/cli
forge login            # Atlassian email + API token (Forge scopes)
forge site provision   # free 90-day demo site with Rovo Enterprise
npm install
npm test               # node:test unit tests for the rule engines (118)
forge lint
forge deploy -e development
forge install --demo-site --product jira -e development
```

> Use the provisioned demo site, not a regular free developer-bundle site:
> the bundle site may not include Rovo Chat, so the agent cannot be tested
> there.

Demo data seeding (idempotent; token read from a file, never printed):

```bash
PROVEDONE_PROJECT_KEY=MOBL node scripts/seed-demo.mjs       # ProveDone issues
PROVEDONE_PROJECT_KEY=MOBL node scripts/seed-blackbox.mjs   # WobbleKit signals
```

Layout:

- `src/core/collect.js` / `collectProject.js` — Jira REST evidence and
  project signal collection.
- `src/core/evaluate.js` — ProveDone verdict rules (unit-tested).
- `src/core/verification.js` — verification-comment classification
  (verified / rejected / not verified / requested, latest record wins).
- `src/core/blackbox.js` — timeline, decision extraction, knowledge
  concentration, review dwell time, reversal before/after, leave
  simulation (unit-tested).
- `src/core/commentDates.js` — exact vs. estimated comment dates.
- `src/core/sampleIncident.js` — the labelled sample incident.
- `src/core/pagination.js` — bounded, time-budgeted issue collection
  with honest truncation reporting (unit-tested).
- `src/resolvers/index.js` — panel and project-page resolvers.
- `src/actions.js` — Rovo/MCP actions.
- `src/core/gate.js` / `src/validator.js` — ProveDone workflow gate
  (unit-tested decision, function-based validator handler).
- `src/frontend/index.jsx` / `blackbox.jsx` — UI Kit panel and project page.
- `prompts/agent-prompt.md` — Rovo agent prompt.

## Known limits

- Changelog dates cannot be backdated, so a freshly seeded demo shows
  signals clustered on one day. Real projects spread naturally over time.
- Knowledge concentration approximates "who knows" from assignees
  (weight 1) plus comment authors (0.25 per issue commented on), not from
  code reviews, pairing, or history outside Jira. The UI labels it as such.
- Decisions are extracted from the `Decision:` marker and from plain
  decision/reversal language with a concrete direction attached.
  Decisions recorded only in chat, meetings, or hedged language are still
  missed — missing one is better than inventing one.
- The replay covers the most recent 100 issues (paged, inside a time
  budget; the panel's Decision Guard scans 50). The project page states
  the window and flags truncation instead of presenting it as the whole
  project.
- Acceptance criteria are read from an "Acceptance Criteria" section in the
  description. Task-list items carry checked state; plain bullets are listed
  without state and do not count as corroboration for Proven.
- Description decisions have no timestamp of their own, so their date is
  estimated from the issue's last edit and excluded from the
  earliest-visible calculation. Current blocker state is likewise
  estimated unless the changelog records when the link was added.
- Verification comments are classified by patterns (English and Korean),
  not understood. Unusual phrasing can be misread; the rules lean
  conservative, so doubtful comments are not counted as sign-offs.
  The assignee's own verification is supporting context only.
- Review dwell time needs a workflow status whose name contains
  "review" (or 검토/리뷰). Teams without a review status get no
  review-wait comparison, and the page does not invent one.
- The timeline collapses consecutive identical events (same issue, kind
  and detail) into one with a repeat count; before/after counts count
  the collapsed event once.
- The "Ask WobbleKit in Rovo" button uses the Forge bridge
  `rovo.open()` API (Preview). If it cannot open, the panel tells the user
  how to reach the agent manually.
- The ProveDone workflow gate is inert until a project admin attaches it
  to a Done transition (company-managed projects only, Forge Preview
  module). It fails open if evidence collection errors, and it evaluates
  the issue as saved — changes typed on the transition screen itself are
  not included.
