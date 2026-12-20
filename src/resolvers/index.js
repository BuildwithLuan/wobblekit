import { demoLabel, demoPlan } from '../core/demo.js';
import ResolverModule from '@forge/resolver';

// @forge/resolver ships CommonJS; under the Forge bundler the default
// import can arrive as a namespace object instead of the constructor.
const Resolver = ResolverModule?.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { collectEvidence } from '../core/collect.js';
import { evaluateEvidence } from '../core/evaluate.js';
import {
  collectProjectIssues,
  collectProjectIssuesWithMeta,
  GUARD_MAX_ISSUES,
} from '../core/collectProject.js';
import {
  decisionGuard,
  extractDecisions,
  summarizeBlackBox,
} from '../core/blackbox.js';
import { replaySampleIncident } from '../core/sampleIncident.js';

// Decision Guard: collect decision records from the project's recent
// issues (a 50-issue window; the project page replays up to 100) and
// check whether this issue resembles a rejected/reversed direction.
// Degrades to no warnings on any failure — a missing warning must
// never break the panel.
export async function collectDecisionWarnings(evidence) {
  if (!evidence.projectKey) return [];
  try {
    const issues = await collectProjectIssues(evidence.projectKey, {
      limit: GUARD_MAX_ISSUES,
    });
    const decisions = issues.flatMap((i) => extractDecisions(i));
    return decisionGuard(
      {
        key: evidence.issueKey,
        summary: evidence.summary,
        description: evidence.description,
        comments: evidence.comments,
      },
      decisions,
    );
  } catch {
    return [];
  }
}

const resolver = new Resolver();

function issueKeyFrom(req) {
  return (
    req?.payload?.issueKey ||
    req?.context?.extension?.issue?.key ||
    null
  );
}

resolver.define('getReadiness', async (req) => {
  const issueKey = issueKeyFrom(req);
  if (!issueKey) return { error: 'Could not determine the current issue.' };
  const evidence = await collectEvidence(issueKey);
  const decisionWarnings = await collectDecisionWarnings(evidence);
  return { evidence, evaluation: evaluateEvidence(evidence), decisionWarnings };
});

async function findSubtaskIssueTypeId(projectKey) {
  try {
    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, {
        headers: { Accept: 'application/json' },
      });
    if (!response.ok) return null;
    const data = await response.json();
    const subtaskType = (data.issueTypes || data.values || []).find((t) => t.subtask);
    return subtaskType?.id || null;
  } catch {
    return null;
  }
}

// Creates one subtask per evidence gap. Re-collects and re-evaluates on the
// server instead of trusting gaps sent from the client, and skips gaps whose
// subtask title already exists as an open subtask.
resolver.define('createEvidenceTasks', async (req) => {
  const issueKey = issueKeyFrom(req);
  if (!issueKey) return { error: 'Could not determine the current issue.' };

  const evidence = await collectEvidence(issueKey);
  const evaluation = evaluateEvidence(evidence);

  const existingOpenTitles = new Set(
    evidence.subtasks
      .filter((s) => s.statusCategory !== 'done')
      .map((s) => s.summary.trim().toLowerCase()),
  );

  const subtaskTypeId = evidence.projectKey
    ? await findSubtaskIssueTypeId(evidence.projectKey)
    : null;

  const created = [];
  const skipped = [];

  for (const gap of evaluation.gaps) {
    if (existingOpenTitles.has(gap.title.trim().toLowerCase())) {
      skipped.push({ title: gap.title, reason: 'already exists as an open subtask' });
      continue;
    }
    const fields = {
      project: { key: evidence.projectKey },
      parent: { key: issueKey },
      summary: gap.title,
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `${gap.detail} (Created by WobbleKit / ProveDone sensor: Done is a claim. Prove it.)`,
              },
            ],
          },
        ],
      },
    };
    if (subtaskTypeId) {
      fields.issuetype = { id: subtaskTypeId };
    } else {
      fields.issuetype = { name: 'Subtask' };
    }

    const response = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (response.ok) {
      const createdIssue = await response.json();
      created.push({ key: createdIssue.key, title: gap.title });
    } else {
      const body = await response.text().catch(() => '');
      skipped.push({
        title: gap.title,
        reason: `create failed (${response.status}): ${body.slice(0, 200)}`,
      });
    }
  }

  // Return a fresh evaluation so the panel can re-render immediately.
  const refreshed = await collectEvidence(issueKey);
  return {
    created,
    skipped,
    evidence: refreshed,
    evaluation: evaluateEvidence(refreshed),
    decisionWarnings: await collectDecisionWarnings(refreshed),
  };
});

// WobbleKit page: signal timeline, knowledge concentration, and the
// normalized issues the leave simulator runs on client-side.
resolver.define('createDemo', async ({context, payload}) => {
  const key = context?.extension?.project?.key;
  if (!key || !/^[A-Z][A-Z0-9_]*$/i.test(key) || payload?.confirm !== key) {
    return { message: 'Confirm the current project first.' };
  }
  const user = api.asUser();
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const jql = 'project = "' + key + '" AND labels = "' + demoLabel + '"';
  const [project, search] = await Promise.all([
    user.requestJira(route`/rest/api/3/project/${key}?expand=issueTypes`),
    user.requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=50`),
  ]);
  if (!project.ok || !search.ok) return { message: 'Cannot check project or existing demos. No changes made.' };
  const types = (await project.json()).issueTypes || [];
  const type = types.find(t => !t.subtask && /^(task|story|작업|스토리)$/i.test(t.name));
  const found = await search.json();
  if (!type || !Array.isArray(found.issues) || found.nextPageToken || found.isLast === false) {
    return { message: 'Use a software sandbox with Task or Story enabled. No changes made.' };
  }
  const pending = demoPlan(key, type.id, found.issues);
  const keys = found.issues.map(i => i.key);
  if (!pending.length) return { message: 'Already available: ' + keys.join(', ') };
  const response = await user.requestJira(route`/rest/api/3/issue/bulk`, {
    method: 'POST', headers,
    body: JSON.stringify({issueUpdates: pending.map(fields => ({fields}))}),
  });
  const result = await response.json();
  const created = (result.issues || []).map(i => i.key);
  const complete = response.ok && created.length === pending.length;
  return {message: (complete ? 'Demo ready. Open the routing issue to check Decision Guard. ' :
    'Some examples may be missing. Check required fields and permissions before retrying. ') +
    [...keys,...created].join(', ') + ' Allow time for Jira search indexing.'};
});

resolver.define('getBlackBox', async (req) => {
  // "Replay a sample incident": fictional data, analysed by the same
  // functions as a real project, always flagged sample: true.
  if (req?.payload?.sample) {
    return replaySampleIncident();
  }
  const projectKey =
    req?.payload?.projectKey ||
    req?.context?.extension?.project?.key ||
    null;
  if (!projectKey) return { error: 'Could not determine the current project.' };

  try {
    const collected = await collectProjectIssuesWithMeta(projectKey);
    const { issues } = collected;
    return {
      projectKey,
      summary: summarizeBlackBox(issues, collected),
      // Comment authors ride along (text stripped) so the client-side
      // leave simulator sees the same comment-weighted knowledge
      // signal as the server-side summary.
      issues: issues.map(({ changelog, comments, description, ...rest }) => ({
        ...rest,
        comments: (comments || []).map((c) => ({
          author: c.author,
          authorAccountType: c.authorAccountType || null,
        })),
      })),
    };
  } catch (error) {
    return { error: `Could not load WobbleKit for ${projectKey}: ${error.message}` };
  }
});

export const handler = resolver.getDefinitions();
