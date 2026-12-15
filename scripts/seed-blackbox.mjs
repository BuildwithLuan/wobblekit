#!/usr/bin/env node
// Seed WobbleKit demo signals into a Jira project: decision + reversal
// comments, a blocker link, a reopened issue, and label-based knowledge
// areas. Re-running is safe (matched by summary + blackbox-demo label).
//
// Limitation, by design: changelog dates cannot be backdated, so every
// seeded signal lands "today". This script creates the *kinds and structure*
// of signals; the time spread appears naturally in a real project. The demo
// assumes a project where signals have already accumulated.
//
// Auth: token read from a file, never printed.
//   PROVEDONE_JIRA_TOKEN_FILE / PROVEDONE_JIRA_EMAIL / PROVEDONE_JIRA_SITE
//   PROVEDONE_PROJECT_KEY (required)

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SITE = (process.env.PROVEDONE_JIRA_SITE || '').replace(/\/$/, '');
const EMAIL = process.env.PROVEDONE_JIRA_EMAIL || '';
if (!SITE || !EMAIL) {
  throw new Error('Set PROVEDONE_JIRA_SITE and PROVEDONE_JIRA_EMAIL');
}
const TOKEN_FILE = process.env.PROVEDONE_JIRA_TOKEN_FILE || join(homedir(), '.config/provedone/jira-token');
const PROJECT = process.env.PROVEDONE_PROJECT_KEY;
const LABEL = 'blackbox-demo';

if (!PROJECT) throw new Error('Set PROVEDONE_PROJECT_KEY');
const token = readFileSync(TOKEN_FILE, 'utf8').trim();
const auth = `Basic ${Buffer.from(`${EMAIL}:${token}`).toString('base64')}`;
let base = null;

async function raw(baseUrl, method, path, body) {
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
  const r = await raw(base, method, path, body);
  if (!r.ok) throw new Error(`${method} ${path} -> HTTP ${r.status}: ${(r.text || '').slice(0, 400)}`);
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
  } catch { /* no gateway candidate */ }
  candidates.push(SITE);
  for (const candidate of candidates) {
    const r = await raw(candidate, 'GET', '/rest/api/3/myself');
    if (r.ok) { base = candidate; return r.json; }
  }
  throw new Error('Could not authenticate');
}

const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const doc = (...content) => ({ type: 'doc', version: 1, content });

async function findIssue(summary) {
  const jql = `project = "${PROJECT}" AND labels = "${LABEL}" AND summary ~ "${summary.replace(/"/g, '')}"`;
  let r = await raw(base, 'POST', '/rest/api/3/search/jql', { jql, maxResults: 5, fields: ['summary'] });
  if (!r.ok) {
    r = await raw(base, 'GET', `/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=5&fields=summary`);
  }
  if (!r.ok) return null;
  return (r.json.issues || []).find((i) => i.fields.summary === summary) || null;
}

let myAccountId = null;

async function ensureIssue(summary, areaLabel, description) {
  const existing = await findIssue(summary);
  if (existing) {
    // Assign to self so knowledge concentration has people to measure.
    if (myAccountId) {
      await api('PUT', `/rest/api/3/issue/${existing.key}/assignee`, { accountId: myAccountId })
        .catch(() => {});
    }
    return existing.key;
  }
  const created = await api('POST', '/rest/api/3/issue', {
    fields: {
      project: { key: PROJECT },
      summary,
      issuetype: { name: 'Task' },
      labels: [LABEL, areaLabel],
      ...(myAccountId ? { assignee: { accountId: myAccountId } } : {}),
      description: doc(para(description)),
    },
  });
  console.log(`created ${created.key} ${summary}`);
  return created.key;
}

async function addComment(key, text) {
  const existing = await api('GET', `/rest/api/3/issue/${key}/comment?maxResults=20`);
  const flat = JSON.stringify(existing.comments || []);
  if (flat.includes(text.slice(0, 40))) return;
  await api('POST', `/rest/api/3/issue/${key}/comment`, { body: doc(para(text)) });
  console.log(`comment on ${key}: ${text.slice(0, 60)}…`);
}

async function transitionTo(key, namePattern) {
  const data = await api('GET', `/rest/api/3/issue/${key}/transitions`);
  const target = (data.transitions || []).find((t) => namePattern.test(t.to?.name || t.name || ''));
  if (!target) { console.log(`no transition matching ${namePattern} for ${key}`); return false; }
  await api('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: target.id } });
  console.log(`${key} -> ${target.to?.name || target.name}`);
  return true;
}

const me = await resolveBase();
myAccountId = me.accountId;
console.log(`authenticated as ${me.displayName}, project ${PROJECT}`);

// Area "payments": sole-knowledge cluster with a decision and its reversal.
const gateway = await ensureIssue('Migrate to new payment gateway', 'payments',
  'Decision: use the new gateway for all checkout traffic.');
const retry = await ensureIssue('Payment retry logic', 'payments',
  'Retry failed charges with backoff.');
const refunds = await ensureIssue('Refund reconciliation', 'payments',
  'Nightly reconciliation of refunds against the ledger.');
await addComment(gateway, 'Decision: use the new gateway instead of the old one. This supersedes the October decision to stay.');
await addComment(retry, 'Blocked on gateway cutover; retry semantics change with the new gateway.');

// Area "docs": shared-looking work, plus the issue blocked behind payments.
const onboarding = await ensureIssue('Update onboarding docs', 'docs',
  'Refresh the onboarding guide for the new checkout flow.');
const releaseNotes = await ensureIssue('Write release notes', 'docs',
  'Release notes for the checkout release.');

// Blocker link: gateway blocks release notes.
await api('POST', '/rest/api/3/issueLink', {
  type: { name: 'Blocks' },
  inwardIssue: { key: gateway },
  outwardIssue: { key: releaseNotes },
}).catch((e) => console.log(`link skipped: ${e.message.slice(0, 120)}`));

// Reopen signal: move refunds to a Done-category status, then back.
// Match on status category, not name — status names are localized.
async function transitionToCategory(key, category) {
  const data = await api('GET', `/rest/api/3/issue/${key}/transitions`);
  const target = (data.transitions || []).find(
    (t) => t.to?.statusCategory?.key === category,
  );
  if (!target) { console.log(`no ${category} transition for ${key}`); return false; }
  await api('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: target.id } });
  console.log(`${key} -> ${target.to?.name} (${category})`);
  return true;
}
await transitionToCategory(refunds, 'done');
await transitionToCategory(refunds, 'indeterminate');

console.log('WobbleKit demo signals seeded:', { gateway, retry, refunds, onboarding, releaseNotes });
console.log('Note: all changelog dates are today — backdating is not possible. See BlackBox-design.md §8.');
