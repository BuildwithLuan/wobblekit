# Privacy Policy — WobbleKit

_Last updated: 20 December 2026_

WobbleKit is an Atlassian Forge app for Jira. It replays why a
project wobbled and checks whether "Done" claims are backed by evidence.

## What data the app accesses

The app requests two Jira scopes only:

- `read:jira-work` — to read issues, subtasks, issue links, remote links,
  attachments metadata, comments, and issue changelogs in projects the
  signed-in user can already access.
- `write:jira-work` — used only when a user explicitly clicks the button
  to create missing-evidence subtasks or confirms creation of up to three labelled demo issues (always as that user).

The issue panel, the project page, the Rovo agent actions, and the MCP
tools call Jira **as the signed-in user** (`api.asUser()`), so on those
surfaces the app never sees anything the user themselves cannot see.

One exception: the optional **ProveDone workflow gate**
(`jira:workflowValidator`). A workflow transition has no guaranteed
interactive user context, so the gate reads **as the app**
(`api.asApp()`), with the app's `read:jira-work` permission, which can
cover issues the transitioning user cannot see in full. The gate only
reads: it fetches the destination status and the evidence bundle of the
one issue being transitioned (subtasks, blocking links, remote links,
attachment metadata, the description's acceptance criteria, and recent
comments), evaluates it in memory, and returns at most the verdict
headline and up to two gap titles for that issue to the user moving it.
It writes nothing. It also writes one log line per transition (issue
key, destination status name, verdict, allowed or not) to the app's
Forge logs, which only the app's developers can see. The gate is inactive
until a project admin attaches it to a Done transition.

## What data the app stores

None. The app uses no Forge storage, no database, and no external
servers (apart from the gate's one-line Forge log entry described
above). Issue data is read, evaluated in memory by deterministic rules,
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
