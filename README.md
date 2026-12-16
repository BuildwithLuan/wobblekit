# WobbleKit

**Why did this project wobble, and when could we first see it?**

WobbleKit is a flight recorder for Jira projects. Like an aircraft
black box, it records the signals a project emits — scope additions, status
transitions, reopened issues, blocked work, decision reversals, and Done
claims with no evidence behind them — and replays them as one causal story:
*"On March 4, a direction the team had rejected quietly came back. Review
waits doubled from that day."*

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

## The three sensors

Everything feeds one question: *why did this project wobble, and when could
we first see it?*

### Sensor 1 · ProveDone — Done is a claim. Prove it.

An issue panel (`jira:issuePanel`, UI Kit) checks whether an issue marked
Done is actually backed by evidence. Deterministic rules evaluate subtasks,
blocking issues, remote links, attachments, acceptance criteria, and
verification comments, and return one verdict — `Proven`, `Claimed only`,
`Contradicted`, or `Not ready` — led by the one line that changes the
conclusion. One button turns each evidence gap into a subtask, skipping gaps
that already have an open subtask. Unsupported Done claims piling up is
itself a wobble signal.

### Sensor 2 · Decision reversals

Decisions written as `Decision: …` in issue descriptions and comments are
extracted, and reversal language (`supersede`, `revert`, `instead`, …) flags
the quiet return of a rejected direction. A timeline without decision
context is just a list; this sensor attaches the *why* to the causal chain.

### Sensor 3 · Knowledge concentration

Per area (component → label → issue type), the app measures how work is
distributed across people: headcount, top-holder share, HHI, and
sole-knowledge areas where only one person holds everything. This connects
stalls to structure: "review stopped" becomes "review stopped because only
one person knows this area." Framing matters: this is knowledge resilience,
not people evaluation. Concentration is approximated from current assignee
distribution, and the UI says so.

## Leave simulator

On top of sensor 3: pick a person and leave dates, and WobbleKit
shows their sole-knowledge areas, the open issues that would wait, the work
blocked behind them, a handover list, and a risk rating. Long leave is a
feature of a healthy team; this makes it safe to take.

## Surfaces

| Surface | Module | What you get |
|---|---|---|
| Project page | `jira:projectPage` | Signal timeline, knowledge concentration, leave simulator |
| Issue panel | `jira:issuePanel` | ProveDone verdict, evidence checklist, gap subtasks |
| Rovo agent | `rovo:agent` + 2 GET `action`s | "Why did this project wobble?" causal replay; "Is this issue actually done?" claim-by-claim verdict table with citations |
| MCP tools | `rovo:mcp` | `get-evidence-bundle` and `get-project-blackbox` for Rovo Studio custom agents and third-party MCP clients |

## Design choices worth knowing

- **Deterministic core, Rovo narration.** Rules fix the signals and verdicts;
  the Rovo agent only writes the story from those signals and is instructed
  never to invent dates, causes, people, or decisions. No Forge LLM, no
  external APIs, no added usage cost.
- **Honesty rules.** A remote link proves a link exists, not that its
  contents were verified. Pull-request merge state is not readable through
  the public Jira REST API, so the app says "linked", never "merged".
  Decision extraction is pattern-based; missing a decision is better than
  inventing one.
- **Minimal scopes.** `read:jira-work` and `write:jira-work` only. The app
  runs on Atlassian infrastructure (Runs on Atlassian eligible) and reads
  only what the invoking user can already see.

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

1. **Replay.** Open the WobbleKit page in a project with some
   history. Read the header line (reopened count, decision reversals,
   sole-knowledge areas), then scan the signal timeline for a cluster.
2. **Ask the agent.** In Chat with the WobbleKit agent, ask
   *"Why did the \<PROJECT-KEY\> project wobble? Replay what happened."*
   Expect: the earliest visible date first, a dated causal chain with issue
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
"WobbleKit MCP") exposing both actions as read-only tools
(`actionVerb: GET`), running with the invoking user's own Jira permissions.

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

## Development

Prerequisites: Node.js 22.23.4+ or 24.22.1+, Forge CLI, an Atlassian account.

```bash
npm install -g @forge/cli
forge login            # Atlassian email + API token (Forge scopes)
forge site provision   # free 90-day demo site with Rovo Enterprise
npm install
npm test               # node:test unit tests for the rule engines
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
- `src/core/blackbox.js` — timeline, decision extraction, knowledge
  concentration, leave simulation (unit-tested).
- `src/resolvers/index.js` — panel and project-page resolvers.
- `src/actions.js` — Rovo/MCP actions.
- `src/frontend/index.jsx` / `blackbox.jsx` — UI Kit panel and project page.
- `prompts/agent-prompt.md` — Rovo agent prompt.

## Known limits

- Changelog dates cannot be backdated, so a freshly seeded demo shows
  signals clustered on one day. Real projects spread naturally over time.
- Knowledge concentration approximates "who knows" from current assignee
  distribution, not from history or reviews. The UI labels it as such.
- Decisions are extracted from the `Decision:` pattern; unmarked decisions
  are missed by design.
- Acceptance criteria are read from an "Acceptance Criteria" section in the
  description. Task-list items carry checked state; plain bullets are listed
  without state and never block a Proven verdict.
- Verification comments are a weak signal by design and are labelled as
  self-reported when they come from the assignee.
- The "Ask WobbleKit in Rovo" button uses the Forge bridge
  `rovo.open()` API (Preview). If it cannot open, the panel tells the user
  how to reach the agent manually.
