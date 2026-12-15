// Collects recent issues of one Jira project, normalized for WobbleKit
// core functions. Uses only the existing read:jira-work scope.

import api, { route } from '@forge/api';
import { adfToPlainText } from './collect.js';

const FIELDS = [
  'summary', 'status', 'assignee', 'reporter', 'created', 'updated',
  'components', 'labels', 'issuetype', 'issuelinks', 'description', 'comment',
].join(',');

// 30 keeps the resolver well inside its time budget on cold start;
// WobbleKit replays recent signals, it is not a full audit.
const MAX_ISSUES = 30;
const MAX_COMMENT_CHARS = 500;
const MAX_DESCRIPTION_CHARS = 2000;

function normalizeIssue(issue) {
  const fields = issue.fields || {};
  const comments = (fields.comment?.comments || []).slice(-10).map((c) => ({
    author: c.author?.displayName || 'unknown',
    created: c.created || null,
    text: adfToPlainText(c.body).slice(0, MAX_COMMENT_CHARS),
  }));

  const blockers = (fields.issuelinks || [])
    .filter((link) => /block/i.test(link.type?.name || '') && link.inwardIssue)
    .map((link) => ({
      key: link.inwardIssue.key,
      summary: link.inwardIssue.fields?.summary || '',
      statusCategory: link.inwardIssue.fields?.status?.statusCategory?.key || '',
    }));

  const changelog = (issue.changelog?.histories || []).map((h) => ({
    created: h.created,
    author: h.author?.displayName || null,
    items: (h.items || []).map((item) => ({
      field: item.field,
      fromString: item.fromString,
      toString: item.toString,
    })),
  }));

  return {
    key: issue.key,
    summary: fields.summary || '',
    issueType: fields.issuetype?.name || '',
    statusName: fields.status?.name || '',
    statusCategory: fields.status?.statusCategory?.key || '',
    assignee: fields.assignee?.displayName || null,
    assigneeAccountId: fields.assignee?.accountId || null,
    reporter: fields.reporter?.displayName || null,
    created: fields.created || null,
    updated: fields.updated || null,
    components: (fields.components || []).map((c) => c.name).filter(Boolean),
    labels: fields.labels || [],
    description: adfToPlainText(fields.description).slice(0, MAX_DESCRIPTION_CHARS),
    comments,
    blockers,
    changelog,
  };
}

export async function collectProjectIssues(projectKey) {
  if (!projectKey) throw new Error('projectKey is required');
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;

  // New search endpoint first; fall back to the classic one. Changelog is
  // requested via expand on both.
  let response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql,
      maxResults: MAX_ISSUES,
      fields: FIELDS.split(','),
      expand: 'changelog',
    }),
  });

  if (!response.ok) {
    response = await api.asUser().requestJira(
      route`/rest/api/3/search?jql=${jql}&maxResults=${MAX_ISSUES}&fields=${FIELDS}&expand=changelog`,
      { headers: { Accept: 'application/json' } },
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Jira search failed (${response.status}): ${body.slice(0, 300)}`);
  }

  const data = await response.json();
  return (data.issues || []).map(normalizeIssue);
}
