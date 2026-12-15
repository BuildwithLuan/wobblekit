import ResolverModule from '@forge/resolver';

// @forge/resolver ships CommonJS; under the Forge bundler the default
// import can arrive as a namespace object instead of the constructor.
const Resolver = ResolverModule?.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { collectEvidence } from '../core/collect.js';
import { evaluateEvidence } from '../core/evaluate.js';
import { collectProjectIssues } from '../core/collectProject.js';
import { summarizeBlackBox } from '../core/blackbox.js';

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
  return { evidence, evaluation: evaluateEvidence(evidence) };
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
  };
});

// WobbleKit page: signal timeline, knowledge concentration, and the
// normalized issues the leave simulator runs on client-side.
resolver.define('getBlackBox', async (req) => {
  const projectKey =
    req?.payload?.projectKey ||
    req?.context?.extension?.project?.key ||
    null;
  if (!projectKey) return { error: 'Could not determine the current project.' };

  try {
    const issues = await collectProjectIssues(projectKey);
    return {
      projectKey,
      summary: summarizeBlackBox(issues),
      issues: issues.map(({ changelog, comments, description, ...rest }) => rest),
    };
  } catch (error) {
    return { error: `Could not load WobbleKit for ${projectKey}: ${error.message}` };
  }
});

export const handler = resolver.getDefinitions();
