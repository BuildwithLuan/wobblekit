#!/usr/bin/env node
// Seed the three ProveDone demo issues into a Jira site.
//
// Auth: reads the Jira API token from a file (never hard-coded, never printed).
//   PROVEDONE_JIRA_TOKEN_FILE  default ~/.config/provedone/jira-token
//   PROVEDONE_JIRA_EMAIL       required
//   PROVEDONE_JIRA_SITE        required, e.g. https://your-site.atlassian.net
//   PROVEDONE_PROJECT_KEY      optional; otherwise an existing software
//                              project is picked automatically.
//
// Scoped tokens must go through the api.atlassian.com gateway, so the script
// resolves the cloudId from /_edge/tenant_info and tries the gateway first,
// falling back to the site domain.
//
// Re-running is safe: issues are matched by summary + the provedone-demo
// label, and subtask / remote link / comment creation is skipped when an
// identical one already exists.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SITE = (process.env.PROVEDONE_JIRA_SITE || '').replace(/\/$/, '');
const EMAIL = process.env.PROVEDONE_JIRA_EMAIL || '';
if (!SITE || !EMAIL) {
  throw new Error('Set PROVEDONE_JIRA_SITE and PROVEDONE_JIRA_EMAIL');
}
const TOKEN_FILE = process.env.PROVEDONE_JIRA_TOKEN_FILE || join(homedir(), '.config/provedone/jira-token');
const LABEL = 'provedone-demo';

const token = readFileSync(TOKEN_FILE, 'utf8').trim();
if (!token) throw new Error(`Empty token file: ${TOKEN_FILE}`);
const auth = `Basic ${Buffer.from(`${EMAIL}:${token}`).toString('base64')}`;

let base = null;

async function rawRequest(baseUrl, method, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: auth,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: res.status, ok: res.ok, json, text };
}

async function api(method, path, body) {
  const r = await rawRequest(base, method, path, body);
  if (!r.ok) {
    throw new Error(`${method} ${path} -> HTTP ${r.status}: ${(r.text || '').slice(0, 500)}`);
  }
  return r.json;
}

async function resolveBase() {
  const candidates = [];
  try {
    const res = await fetch(`${SITE}/_edge/tenant_info`);
    if (res.ok) {
      const info = await res.json();
      if (info.cloudId) candidates.push(`https://api.atlassian.com/ex/jira/${info.cloudId}`);
    }
  } catch { /* gateway candidate unavailable */ }
  candidates.push(SITE);
  for (const candidate of candidates) {
    const r = await rawRequest(candidate, 'GET', '/rest/api/3/myself');
    console.log(`auth probe ${candidate} -> HTTP ${r.status}`);
    if (r.ok) {
      base = candidate;
      return r.json;
    }
  }
  throw new Error('Could not authenticate against gateway or site domain');
}

// --- ADF helpers ---------------------------------------------------------------

const text = (t) => ({ type: 'text', text: t });
const para = (t) => ({ type: 'paragraph', content: [text(t)] });
const heading = (t, level = 3) => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const doc = (...content) => ({ type: 'doc', version: 1, content });

function taskList(items) {
  return {
    type: 'taskList',
    attrs: { localId: `provedone-${Math.random().toString(36).slice(2, 10)}` },
    content: items.map((item, i) => ({
      type: 'taskItem',
      attrs: {
        localId: `provedone-item-${i}-${Math.random().toString(36).slice(2, 8)}`,
        state: item.checked ? 'DONE' : 'TODO',
      },
      content: [text(item.text)],
    })),
  };
}

function adfPlain(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  return (node.content || []).map(adfPlain).join(' ');
}

// --- Jira operations -------------------------------------------------------------

async function searchIssues(jql) {
  // New search endpoint; fall back to the legacy one if needed.
  let r = await rawRequest(base, 'POST', '/rest/api/3/search/jql', {
    jql, maxResults: 20, fields: ['summary', 'status', 'labels', 'subtasks'],
  });
  if (!r.ok) {
    r = await rawRequest(base, 'GET', `/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=20&fields=summary,status,labels,subtasks`);
  }
  if (!r.ok) throw new Error(`search -> HTTP ${r.status}: ${(r.text || '').slice(0, 400)}`);
  return r.json.issues || [];
}

async function findExisting(summary) {
  const jql = `labels = "${LABEL}" AND summary ~ "\\"${summary}\\""`;
  const issues = await searchIssues(jql);
  return issues.find((i) => i.fields?.summary === summary) || null;
}

async function pickProject() {
  const data = await api('GET', '/rest/api/3/project/search?maxResults=50');
  const projects = data.values || [];
  console.log('projects:', projects.map((p) => `${p.key}(${p.projectTypeKey || '?'})`).join(', ') || '(none)');
  const wanted = process.env.PROVEDONE_PROJECT_KEY;
  if (wanted) {
    const found = projects.find((p) => p.key === wanted);
    if (!found) throw new Error(`Project ${wanted} not accessible`);
    return found;
  }
  const software = projects.filter((p) => p.projectTypeKey === 'software' && !p.archived);
  return software[0] || projects.find((p) => !p.archived) || null;
}

async function issueTypes(projectKey) {
  const data = await api('GET', `/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const types = data.issueTypes || data.values || [];
  const standard = types.find((t) => !t.subtask && /task/i.test(t.name))
    || types.find((t) => !t.subtask && /story/i.test(t.name))
    || types.find((t) => !t.subtask);
  const subtask = types.find((t) => t.subtask);
  return { standard, subtask, all: types.map((t) => `${t.name}${t.subtask ? '(subtask)' : ''}`) };
}

async function createIssue(projectKey, typeId, summary, description, extra = {}) {
  const existing = await findExisting(summary);
  if (existing) {
    console.log(`exists: ${existing.key} "${summary}"`);
    return { key: existing.key, created: false };
  }
  const created = await api('POST', '/rest/api/3/issue', {
    fields: {
      project: { key: projectKey },
      issuetype: { id: typeId },
      summary,
      description,
      labels: [LABEL],
      ...extra,
    },
  });
  console.log(`created: ${created.key} "${summary}"`);
  return { key: created.key, created: true };
}

async function ensureSubtask(parentKey, subtaskTypeId, summary) {
  const parent = await api('GET', `/rest/api/3/issue/${parentKey}?fields=subtasks`);
  const existing = (parent.fields.subtasks || []).find((s) => s.fields?.summary === summary);
  if (existing) {
    console.log(`subtask exists: ${existing.key} "${summary}"`);
    return existing.key;
  }
  const created = await api('POST', '/rest/api/3/issue', {
    fields: {
      project: { key: parentKey.split('-')[0] },
      issuetype: { id: subtaskTypeId },
      parent: { key: parentKey },
      summary,
      labels: [LABEL],
    },
  });
  console.log(`subtask created: ${created.key} "${summary}"`);
  return created.key;
}

async function ensureRemoteLink(issueKey, url, title) {
  const links = await api('GET', `/rest/api/3/issue/${issueKey}/remotelink`);
  if ((links || []).some((l) => l.object?.url === url)) {
    console.log(`remote link exists on ${issueKey}: ${title}`);
    return;
  }
  await api('POST', `/rest/api/3/issue/${issueKey}/remotelink`, {
    globalId: `provedone-${issueKey}-${Buffer.from(url).toString('base64url').slice(0, 24)}`,
    object: { url, title },
  });
  console.log(`remote link added on ${issueKey}: ${title}`);
}

async function ensureComment(issueKey, bodyText) {
  const data = await api('GET', `/rest/api/3/issue/${issueKey}/comment?maxResults=50`);
  const exists = (data.comments || []).some((c) => adfPlain(c.body).includes(bodyText.slice(0, 40)));
  if (exists) {
    console.log(`comment exists on ${issueKey}`);
    return;
  }
  await api('POST', `/rest/api/3/issue/${issueKey}/comment`, { body: doc(para(bodyText)) });
  console.log(`comment added on ${issueKey}`);
}

// Walk the workflow toward a target status, one transition at a time.
async function transitionTo(issueKey, matcher, label) {
  const visited = new Set();
  for (let step = 0; step < 6; step += 1) {
    const issue = await api('GET', `/rest/api/3/issue/${issueKey}?fields=status`);
    const current = issue.fields.status;
    if (matcher(current)) return current.name;
    if (visited.has(current.name)) break;
    visited.add(current.name);
    const data = await api('GET', `/rest/api/3/issue/${issueKey}/transitions?expand=transitions.fields`);
    const transitions = data.transitions || [];
    let next = transitions.find((t) => matcher(t.to));
    if (!next) {
      // Move forward through intermediate states, preferring In Progress / In Review.
      next = transitions.find((t) => /in progress/i.test(t.to.name))
        || transitions.find((t) => /review/i.test(t.to.name))
        || transitions.find((t) => t.to.statusCategory?.key === 'indeterminate');
    }
    if (!next) {
      console.log(`no transition toward ${label} from ${current.name}; available: ${transitions.map((t) => t.to.name).join(', ')}`);
      return current.name;
    }
    const body = { transition: { id: next.id } };
    if (next.fields?.resolution) body.fields = { resolution: { name: 'Done' } };
    const r = await rawRequest(base, 'POST', `/rest/api/3/issue/${issueKey}/transitions`, body);
    if (!r.ok) {
      console.log(`transition ${issueKey} -> ${next.to.name} failed HTTP ${r.status}: ${(r.text || '').slice(0, 300)}`);
      return current.name;
    }
    console.log(`transition ${issueKey}: ${current.name} -> ${next.to.name}`);
  }
  const issue = await api('GET', `/rest/api/3/issue/${issueKey}?fields=status`);
  return issue.fields.status.name;
}

const isDone = (s) => s.statusCategory?.key === 'done' || /^(done|resolved|closed)$/i.test(s.name);
const isReview = (s) => /review/i.test(s.name);
const isInProgress = (s) => /in progress/i.test(s.name);

// --- Main ------------------------------------------------------------------------

const me = await resolveBase();
console.log(`authenticated as ${me.displayName} via ${base}`);

const project = await pickProject();
if (!project) throw new Error('No accessible project found');
console.log(`project: ${project.key} "${project.name}"`);

const types = await issueTypes(project.key);
console.log('issue types:', types.all.join(', '));
if (!types.standard) throw new Error('No standard issue type available');
if (!types.subtask) console.log('WARNING: no subtask issue type in this project');

const results = [];

// A — Contradicted: Done claim, open subtask, no evidence links.
const a = await createIssue(
  project.key, types.standard.id, 'Release payment fix',
  doc(para('Fix the payment retry bug and release it to production.')),
  { assignee: { accountId: me.accountId } },
);
let aSubtask = null;
if (types.subtask) {
  aSubtask = await ensureSubtask(a.key, types.subtask.id, 'Update release notes');
  await transitionTo(aSubtask, isInProgress, 'In Progress');
}
await ensureComment(a.key, 'Deployed, all done.');
const aStatus = await transitionTo(a.key, isDone, 'Done');
results.push({ demo: 'A Contradicted', key: a.key, status: aStatus, extra: `open subtask ${aSubtask || 'none'}, claim comment, no links` });

// B — Proven: Done, checked criteria, linked page, verification comment.
// Left unassigned so the verification comment is not an assignee self-report.
const b = await createIssue(
  project.key, types.standard.id, 'Update onboarding docs',
  doc(
    para('Refresh the onboarding guide for new team members.'),
    heading('Acceptance Criteria'),
    taskList([
      { text: 'Guide published to Confluence', checked: true },
      { text: 'Screenshots updated', checked: true },
      { text: 'Links checked', checked: true },
    ]),
  ),
);
await ensureRemoteLink(b.key, `${SITE}/wiki/spaces/DEMO/pages/1/Onboarding+guide`, 'Confluence: Onboarding guide');
await ensureComment(b.key, 'Verified against the published page. Approved.');
const bStatus = await transitionTo(b.key, isDone, 'Done');
results.push({ demo: 'B Proven', key: b.key, status: bStatus, extra: '3/3 criteria checked, Confluence link, verification comment' });

// C — Not ready: In Review, test report linked, criteria unchecked.
const c = await createIssue(
  project.key, types.standard.id, 'Add export button',
  doc(
    para('Add a CSV export button to the reports page.'),
    heading('Acceptance Criteria'),
    taskList([
      { text: 'Export produces a valid CSV', checked: false },
      { text: 'Button visible to admins only', checked: false },
    ]),
  ),
  { assignee: { accountId: me.accountId } },
);
await ensureRemoteLink(c.key, 'https://example.com/reports/export-button-test-report', 'Test report: export button');
let cStatus = await transitionTo(c.key, isReview, 'In Review');
if (!/review/i.test(cStatus)) cStatus = await transitionTo(c.key, isInProgress, 'In Progress');
results.push({ demo: 'C Not ready', key: c.key, status: cStatus, extra: '0/2 criteria checked, test report link' });

console.log('\n=== RESULT ===');
console.log(`project ${project.key} (${project.name})`);
for (const r of results) {
  console.log(`${r.demo} | ${r.key} | ${r.status} | ${SITE}/browse/${r.key} | ${r.extra}`);
}
