// Collects the evidence attached to a Jira issue via the Jira REST API.
// Shared by the issue panel resolver and the Rovo action so both surfaces
// judge from exactly the same bundle.
//
// Honesty rule: a remote link proves a link exists, not that its contents
// were verified. Pull-request merge state is not read (Jira's development
// info is not available through the public REST API), so links are reported
// as "linked", never as "merged" or "passed".

import api, { route } from '@forge/api';

const ISSUE_FIELDS = [
  'summary', 'status', 'resolution', 'assignee', 'reporter', 'subtasks',
  'issuelinks', 'attachment', 'description', 'project', 'issuetype',
  'labels', 'created', 'updated',
].join(',');

const MAX_COMMENTS = 10;
const MAX_COMMENT_CHARS = 500;
const MAX_DESCRIPTION_CHARS = 2000;

// client: 'asUser' (panel/agent — reads only what the invoking user can
// see) or 'asApp' (workflow validator — no interactive user context is
// guaranteed during a transition, so the tutorial pattern applies).
async function jiraGet(path, client = 'asUser') {
  const response = await api[client]().requestJira(path, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Jira request failed (${response.status}): ${body.slice(0, 300)}`);
  }
  return response.json();
}

// --- ADF helpers ---------------------------------------------------------------

function adfText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content || []).map(adfText).join('');
  if (['paragraph', 'heading', 'listItem', 'taskItem'].includes(node.type)) {
    return `${inner}\n`;
  }
  return inner;
}

export function adfToPlainText(adf) {
  if (!adf) return '';
  if (typeof adf === 'string') return adf;
  return adfText(adf).replace(/\n{3,}/g, '\n\n').trim();
}

// Extract acceptance criteria from the description ADF. Looks for a heading
// or paragraph mentioning "Acceptance Criteria" (or the Korean equivalent),
// then collects the list/task items that follow it until the next heading.
// Task items carry a checked state; plain bullets get checked: null.
// Any parsing surprise returns [] instead of throwing.
export function extractAcceptanceCriteria(adf) {
  try {
    if (!adf || typeof adf !== 'object') return [];
    const criteria = [];
    let inSection = false;

    const isCriteriaHeading = (text) =>
      /acceptance criteria|수용 기준|완료 조건/i.test(text);

    const visit = (node) => {
      if (!node || typeof node !== 'object') return;

      if (node.type === 'heading') {
        inSection = isCriteriaHeading(adfText(node));
        return;
      }
      if (node.type === 'paragraph' && isCriteriaHeading(adfText(node))) {
        inSection = true;
        return;
      }
      if (inSection && node.type === 'taskItem') {
        const text = adfText(node).trim();
        if (text) {
          criteria.push({ text, checked: node.attrs?.state === 'DONE' });
        }
        return;
      }
      if (inSection && node.type === 'listItem') {
        const text = adfText(node).trim();
        if (text) {
          const checkbox = text.match(/^\[(x| )\]\s*(.*)$/i);
          if (checkbox) {
            criteria.push({ text: checkbox[2], checked: checkbox[1].toLowerCase() === 'x' });
          } else {
            criteria.push({ text, checked: null });
          }
        }
        return;
      }
      (node.content || []).forEach(visit);
    };

    visit(adf);
    return criteria;
  } catch {
    return [];
  }
}

// --- Remote link classification --------------------------------------------------

function classifyRemoteLink(link) {
  const url = link?.object?.url || '';
  const title = link?.object?.title || url;
  const haystack = `${title} ${url}`.toLowerCase();
  let kind = 'link';
  if (/confluence|\/wiki\//.test(haystack)) kind = 'confluence';
  else if (/pull|bitbucket|github|gitlab/.test(haystack)) kind = 'pull-request';
  else if (/test|coverage|ci\b|pipeline|build/.test(haystack)) kind = 'test-report';
  else if (/deploy|release|production|staging/.test(haystack)) kind = 'deployment';
  return { title, url, kind };
}

// --- Main collector ----------------------------------------------------------------

export async function collectEvidence(issueKey, client = 'asUser') {
  if (!issueKey) throw new Error('issueKey is required');

  const issue = await jiraGet(
    route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS}`,
    client,
  );
  const fields = issue.fields || {};

  // Remote links and comments degrade to empty lists on failure: a missing
  // signal must never take the whole panel down.
  const [remoteLinksRaw, commentsRaw] = await Promise.all([
    jiraGet(route`/rest/api/3/issue/${issueKey}/remotelink`, client).catch(() => []),
    jiraGet(
      route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=${MAX_COMMENTS}`,
      client,
    ).catch(() => ({ comments: [] })),
  ]);

  const subtasks = (fields.subtasks || []).map((s) => ({
    key: s.key,
    summary: s.fields?.summary || '',
    statusName: s.fields?.status?.name || '',
    statusCategory: s.fields?.status?.statusCategory?.key || '',
  }));

  // Only issues that block this one count as blockers: in Jira link terms,
  // that is an inwardIssue on a "Blocks" link.
  const blockers = (fields.issuelinks || [])
    .filter((link) => /block/i.test(link.type?.name || '') && link.inwardIssue)
    .map((link) => ({
      key: link.inwardIssue.key,
      summary: link.inwardIssue.fields?.summary || '',
      statusName: link.inwardIssue.fields?.status?.name || '',
      statusCategory: link.inwardIssue.fields?.status?.statusCategory?.key || '',
    }));

  const comments = (commentsRaw.comments || []).slice(0, MAX_COMMENTS).map((c) => ({
    author: c.author?.displayName || 'unknown',
    authorAccountId: c.author?.accountId || null,
    authorAccountType: c.author?.accountType || null,
    created: c.created || null,
    // Edit time orders verification records: the readable text is the
    // edited text.
    updated: c.updated || null,
    text: adfToPlainText(c.body).slice(0, MAX_COMMENT_CHARS),
  }));

  return {
    issueKey: issue.key,
    summary: fields.summary || '',
    issueType: fields.issuetype?.name || '',
    projectKey: fields.project?.key || null,
    statusName: fields.status?.name || '',
    statusCategory: fields.status?.statusCategory?.key || '',
    resolution: fields.resolution?.name || null,
    assignee: fields.assignee?.displayName || null,
    assigneeAccountId: fields.assignee?.accountId || null,
    reporter: fields.reporter?.displayName || null,
    labels: fields.labels || [],
    created: fields.created || null,
    updated: fields.updated || null,
    description: adfToPlainText(fields.description).slice(0, MAX_DESCRIPTION_CHARS),
    acceptanceCriteria: extractAcceptanceCriteria(fields.description),
    subtasks,
    blockers,
    remoteLinks: (Array.isArray(remoteLinksRaw) ? remoteLinksRaw : []).map(classifyRemoteLink),
    attachments: (fields.attachment || []).map((a) => ({
      filename: a.filename || '',
      mimeType: a.mimeType || '',
      created: a.created || null,
    })),
    comments,
  };
}
