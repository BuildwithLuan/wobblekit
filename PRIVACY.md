# Privacy Policy — WobbleKit

_Last updated: 15 December 2026_

WobbleKit is an Atlassian Forge app for Jira. It replays why a
project wobbled and checks whether "Done" claims are backed by evidence.

## What data the app accesses

The app requests two Jira scopes only:

- `read:jira-work` — to read issues, subtasks, issue links, remote links,
  attachments metadata, comments, and issue changelogs in projects the
  signed-in user can already access.
- `write:jira-work` — used only when a user explicitly clicks the button
  that creates missing-evidence subtasks.

All Jira API calls run **as the signed-in user** (`api.asUser()`), so the
app can never see anything the user themselves cannot see.

## What data the app stores

None. The app uses no Forge storage, no database, and no external
servers. Issue data is read, evaluated in memory by deterministic rules,
and shown back to the user in the same request. Nothing is retained
after the request completes.

## What data leaves Atlassian

Nothing. The app makes no calls to third-party services. When a user
asks the WobbleKit Rovo agent a question, the evidence bundle
the app returns is processed by Atlassian Rovo under Atlassian's own
terms and privacy policy.

## Analytics and tracking

The app contains no analytics, advertising, or tracking code.

## People, not evaluation

Knowledge-concentration and leave-simulation views are computed from
current assignee distribution to help teams plan handovers and long
leave. They are approximations about work allocation, not evaluations
of individuals, and no such data is stored.

## Contact

Questions about this policy: open an issue on the project repository
(see SUPPORT.md).
