import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BitbucketService } from '../services/bitbucket.service.js';
import { normalizeError, formatError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function registerUpdatePullRequest(server: McpServer, service: BitbucketService): void {
  server.registerTool(
    'update_pull_request',
    {
      description:
        'Update the title, description and/or reviewers of a pull request. Provide at least one field; ' +
        'omitted fields are left unchanged. The description replaces the existing one (markdown supported). reviewer_uuids replaces the full reviewer list, so include existing reviewers you want to keep.',
      inputSchema: {
        workspace: z.string().min(1).describe('The Bitbucket workspace slug'),
        repo_slug: z.string().min(1).describe('The repository slug'),
        pr_id: z.number().int().positive().describe('The pull request ID'),
        title: z.string().min(1).optional().describe('New PR title'),
        description: z.string().optional().describe('New PR description (replaces the existing one)'),
        reviewer_uuids: z
          .array(z.string().min(1))
          .optional()
          .describe('Full replacement reviewer list as UUIDs (see get_default_reviewers / get_pull_request_details)'),
      },
    },
    async ({ workspace, repo_slug, pr_id, title, description, reviewer_uuids }) => {
      logger.info({ workspace, repo_slug, pr_id }, 'Executing update_pull_request');
      try {
        const pr = await service.updatePullRequest(workspace, repo_slug, pr_id, {
          ...(title !== undefined && { title }),
          ...(description !== undefined && { description }),
          ...(reviewer_uuids !== undefined && { reviewer_uuids }),
        });
        logger.info({ workspace, repo_slug, pr_id }, 'update_pull_request completed');
        return { content: [{ type: 'text', text: JSON.stringify(pr, null, 2) }] };
      } catch (err) {
        const error = normalizeError(err);
        logger.warn({ workspace, repo_slug, pr_id, error }, 'update_pull_request failed');
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    }
  );
}
