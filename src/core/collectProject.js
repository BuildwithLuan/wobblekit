// Collects recent issues of one Jira project, normalized for WobbleKit
// core functions. Uses only the existing read:jira-work scope.

import { identifyPeople } from './identity.js';
import api, { route } from '@forge/api';
import { adfToPlainText } from './collect.js';
import { collectPages } from './pagination.js';
import { commentDateInfo } from './commentDates.js';

const FIELDS = [
  'summary', 'status', 'assignee', 'reporter', 'created', 'updated', 'duedate',
  'components', 'labels', 'issuetype', 'issuelinks', 'description', 'comment',
].join(',');

// The replay window pages up to 100 recent issues (50 per page) inside
// a time budget; WobbleKit replays recent signals, it is not a full
// audit, and truncation is reported instead of hidden. The issue
// panel's Decision Guard uses a smaller window to stay fast.
export const MAX_ISSUES = 100;
export const GUARD_MAX_ISSUES = 50;
const PAGE_SIZE = 50;
const TIME_BUDGET_MS = 15000;
const MAX_COMMENT_CHARS = 500;
const MAX_DESCRIPTION_CHARS = 2000;

function normalizeIssue(issue) {
  const fields = issue.fields || {};
  const comments = (fields.comment?.comments || []).slice(-10).map((c) => ({
    author: c.author?.displayName || 'unknown',
    authorAccountId: c.author?.accountId || null,
    authorAccountType: c.author?.accountType || null,
    ...commentDateInfo(c),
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
    duedate: fields.duedate || null,
    components: (fields.components || []).map((c) => c.name).filter(Boolean),
    labels: fields.labels || [],
    description: adfToPlainText(fields.description).slice(0, MAX_DESCRIPTION_CHARS),
    comments,
    blockers,
    changelog,
  };
}

// Returns { issues, truncated, total, limit }. New search endpoint
// first (cursor pagination via nextPageToken); if it fails on the
// first page, fall back to the classic endpoint (startAt pagination)
// for the whole collection. Changelog is requested via expand on both.
export async function collectProjectIssuesWithMeta(projectKey, options = {}) {
  if (!projectKey) throw new Error('projectKey is required');
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;
  let useClassic = false;

  const fetchPage = async ({ pageSize, token, startAt }) => {
    if (!useClassic) {
      const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jql,
          maxResults: pageSize,
          fields: FIELDS.split(','),
          expand: 'changelog',
          ...(token ? { nextPageToken: token } : {}),
        }),
      });
      if (response.ok) {
        const data = await response.json();
        return {
          issues: (data.issues || []).map(normalizeIssue),
          nextToken: data.nextPageToken || null,
          isLast: data.isLast !== false,
          total: typeof data.total === 'number' ? data.total : null,
        };
      }
      if (startAt > 0) {
        // A later page failed: keep what we have and report truncation
        // rather than failing the whole replay.
        return { issues: [], nextToken: null, isLast: false, total: null };
      }
      useClassic = true;
    }

    const response = await api.asUser().requestJira(
      route`/rest/api/3/search?jql=${jql}&startAt=${startAt}&maxResults=${pageSize}&fields=${FIELDS}&expand=changelog`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) {
      if (startAt > 0) {
        return { issues: [], nextToken: null, isLast: false, total: null };
      }
      const body = await response.text().catch(() => '');
      throw new Error(`Jira search failed (${response.status}): ${body.slice(0, 300)}`);
    }
    const data = await response.json();
    const issues = (data.issues || []).map(normalizeIssue);
    const total = typeof data.total === 'number' ? data.total : null;
    return {
      issues,
      nextToken: null,
      isLast: total === null || startAt + issues.length >= total,
      total,
    };
  };

  const result = await collectPages(fetchPage, {
    limit: options.limit ?? MAX_ISSUES,
    pageSize: PAGE_SIZE,
    timeBudgetMs: options.timeBudgetMs ?? TIME_BUDGET_MS,
  });
  return { ...result, issues: identifyPeople(result.issues) };
}

export async function collectProjectIssues(projectKey, options = {}) {
  const { issues } = await collectProjectIssuesWithMeta(projectKey, options);
  return issues;
}
