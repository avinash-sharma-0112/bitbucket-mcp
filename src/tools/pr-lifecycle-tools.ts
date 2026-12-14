import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BitbucketService } from '../services/bitbucket.service.js';
import { defineTool, prShape, repoShape } from './define-tool.js';

/** Create, merge and decline pull requests, plus PR insight (diffstat, CI, activity). */
export function registerPrLifecycleTools(server: McpServer, service: BitbucketService): void {
  defineTool(server, 'create_pull_request', 'Create a new pull request from a source branch.',
    {
      ...repoShape,
      title: z.string().min(1).describe('PR title'),
      source_branch: z.string().min(1).describe('Branch containing the changes'),
      destination_branch: z.string().min(1).optional()
        .describe("Target branch. Defaults to the repository's main branch."),
      description: z.string().optional().describe('PR description (markdown)'),
      reviewer_uuids: z.array(z.string().min(1)).optional()
        .describe('Reviewer UUIDs (see get_default_reviewers), e.g. "{1234-...}"'),
      close_source_branch: z.boolean().optional().describe('Delete the source branch after merge'),
    },
    (a) => service.createPullRequest(a.workspace, a.repo_slug, {
      title: a.title,
      source_branch: a.source_branch,
      ...(a.destination_branch !== undefined && { destination_branch: a.destination_branch }),
      ...(a.description !== undefined && { description: a.description }),
      ...(a.reviewer_uuids !== undefined && { reviewer_uuids: a.reviewer_uuids }),
      ...(a.close_source_branch !== undefined && { close_source_branch: a.close_source_branch }),
    }));

  defineTool(server, 'merge_pull_request',
    'Merge a pull request. This is irreversible: only call it when the user has explicitly asked to merge, ' +
      'and set confirm to true.',
    {
      ...prShape,
      confirm: z.literal(true).describe('Must be true. Confirms the user explicitly asked to merge this PR.'),
      merge_strategy: z.enum(['merge_commit', 'squash', 'fast_forward']).optional()
        .describe("Merge strategy. Defaults to the repository's default strategy."),
      message: z.string().optional().describe('Custom merge commit message'),
      close_source_branch: z.boolean().optional().describe('Delete the source branch after merge'),
    },
    (a) => service.mergePullRequest(a.workspace, a.repo_slug, a.pr_id, {
      ...(a.merge_strategy !== undefined && { merge_strategy: a.merge_strategy }),
      ...(a.message !== undefined && { message: a.message }),
      ...(a.close_source_branch !== undefined && { close_source_branch: a.close_source_branch }),
    }));

  defineTool(server, 'decline_pull_request',
    'Decline (close without merging) a pull request. Only call when the user has explicitly asked; set confirm to true.',
    {
      ...prShape,
      confirm: z.literal(true).describe('Must be true. Confirms the user explicitly asked to decline this PR.'),
      reason: z.string().optional().describe('Optional reason shown on the PR'),
    },
    (a) => service.declinePullRequest(a.workspace, a.repo_slug, a.pr_id, a.reason));

  defineTool(server, 'get_pull_request_diffstat',
    'List the files changed in a PR with status and added/removed line counts. Much cheaper than the full diff; use it to pick files to review.',
    prShape, (a) => service.getPullRequestDiffstat(a.workspace, a.repo_slug, a.pr_id));

  defineTool(server, 'get_pull_request_statuses',
    'Get CI/build statuses (pipelines, external checks) for a PR. Use to check whether it is safe to merge.',
    prShape, async (a) => {
      const st = await service.getPullRequestStatuses(a.workspace, a.repo_slug, a.pr_id);
      return st.length === 0 ? 'No build statuses reported for this PR.' : st;
    });

  defineTool(server, 'get_pull_request_activity',
    'Get the activity log of a PR: updates, approvals and comments in order.',
    prShape, (a) => service.getPullRequestActivity(a.workspace, a.repo_slug, a.pr_id));
}
