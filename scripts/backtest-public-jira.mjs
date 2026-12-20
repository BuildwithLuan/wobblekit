// Runs the WobbleKit core over public Jira exports (Jira REST v2 search
// results saved as window_<PROJECT>.json) and reports how selective the
// "earliest visible wobble" rule is. No Forge, no Jira login needed.
// Usage: node scripts/backtest-public-jira.mjs <data-dir> [windowSize=100]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline, earliestVisible } from '../src/core/blackbox.js';

const dir = process.argv[2];
const windowSize = Number(process.argv[3] || 100);
if (!dir) throw new Error('data dir required');

const BOT = /bot\b|hudson|jenkins|hadoop qa|subversion and git|genericqa/i;
function normalize(issue) {
  const f = issue.fields || {};
  return {
    key: issue.key,
    summary: f.summary || '',
    issueType: f.issuetype?.name || '',
    statusName: f.status?.name || '',
    statusCategory: f.status?.statusCategory?.key || '',
    assignee: f.assignee?.displayName || null,
    assigneeAccountId: f.assignee?.name || null,
    reporter: f.reporter?.displayName || null,
    created: f.created || null,
    updated: f.updated || null,
    duedate: f.duedate || null,
    components: (f.components || []).map((c) => c.name),
    labels: f.labels || [],
    description: String(f.description || '').slice(0, 2000),
    comments: (f.comment?.comments || [])
      .filter((c) => !BOT.test(c.author?.displayName || ''))
      .slice(-10)
      .map((c) => ({
        author: c.author?.displayName || 'unknown',
        created: c.created,
        updated: c.updated,
        edited: c.created !== c.updated,
        dateConfidence: c.created === c.updated ? 'exact' : 'estimated',
        text: String(c.body || '').slice(0, 500),
      })),
    blockers: (f.issuelinks || [])
      .filter((l) => /block/i.test(l.type?.name || '') && l.inwardIssue)
      .map((l) => ({
        key: l.inwardIssue.key,
        summary: l.inwardIssue.fields?.summary || '',
        statusCategory: l.inwardIssue.fields?.status?.statusCategory?.key || '',
      })),
    changelog: (issue.changelog?.histories || []).map((h) => ({
      created: h.created,
      author: h.author?.displayName || null,
      items: (h.items || []).map((i) => ({ field: i.field, fromString: i.fromString, toString: i.toString })),
    })),
  };
}

const CORE = new Set(['decision-reversal', 'reopened', 'blocked']);
const rows = [];
for (const file of readdirSync(dir).filter((n) => /^window_.*\.json$/.test(n)).sort()) {
  const project = file.replace(/^window_|\.json$/g, '');
  const issues = JSON.parse(readFileSync(join(dir, file))).map(normalize)
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  for (let i = 0; i + windowSize <= issues.length; i += windowSize) {
    const timeline = buildTimeline(issues.slice(i, i + windowSize));
    const core = timeline.filter((e) => CORE.has(e.kind) && e.dateConfidence === 'exact');
    const ev = earliestVisible(timeline);
    rows.push({
      project,
      window: i / windowSize + 1,
      coreSignals: core.length,
      reopened: core.filter((e) => e.kind === 'reopened').length,
      blocked: core.filter((e) => e.kind === 'blocked').length,
      reversals: core.filter((e) => e.kind === 'decision-reversal').length,
      firstSignal: ev.firstSignal?.date ?? ev.date ?? null,
      wobble: ev.date,
      kind: ev.kind,
      threshold: ev.cluster?.threshold ?? null,
    });
  }
}
console.table(rows);
const fired = rows.filter((r) => r.wobble).length;
const any = rows.filter((r) => r.coreSignals > 0).length;
console.log(`windows=${rows.length} (size ${windowSize})`);
console.log(`windows with any core signal: ${any}/${rows.length}`);
console.log(`windows where an earliest visible wobble is reported: ${fired}/${rows.length}`);
