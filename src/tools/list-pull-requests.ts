import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BitbucketService } from '../services/bitbucket.service.js';
import { normalizeError, formatError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

const PR_STATES = ['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED'] as const;

const inputSchema = {
  workspace: z.string().min(1).describe('The Bitbucket workspace slug'),
  repo_slug: z.string().min(1).describe('The repository slug'),
  state: z
    .enum(PR_STATES)
    .optional()
    .describe('Filter by PR state. Defaults to OPEN when omitted.'),
  author: z.string().min(1).optional().describe('Only PRs by this author (display name)'),
  reviewer: z.string().min(1).optional().describe('Only PRs with this reviewer (display name)'),
  source_branch: z.string().min(1).optional().describe('Only PRs from this source branch'),
  destination_branch: z.string().min(1).optional().describe('Only PRs targeting this branch'),
  query: z
    .string()
    .min(1)
    .optional()
    .describe('Raw Bitbucket query, e.g. title ~ "login" AND created_on > 2026-01-01T00:00:00Z'),
};

export function registerListPullRequests(server: McpServer, service: BitbucketService): void {
  server.registerTool(
    'list_pull_requests',
    {
      description:
        'List pull requests for a Bitbucket repository. Optionally filter by state (OPEN, MERGED, DECLINED, SUPERSEDED), author, reviewer, branches, or a raw Bitbucket query. Auto-paginates.',
      inputSchema,
    },
    async ({ workspace, repo_slug, state, author, reviewer, source_branch, destination_branch, query }) => {
      logger.info({ workspace, repo_slug, state }, 'Executing list_pull_requests');
      try {
        const prs = await service.listPullRequests(workspace, repo_slug, state, {
          ...(author !== undefined && { author }),
          ...(reviewer !== undefined && { reviewer }),
          ...(source_branch !== undefined && { source_branch }),
          ...(destination_branch !== undefined && { destination_branch }),
          ...(query !== undefined && { query }),
        });
        logger.info({ workspace, repo_slug, count: prs.length }, 'list_pull_requests completed');
        return {
          content: [{ type: 'text', text: JSON.stringify(prs, null, 2) }],
        };
      } catch (err) {
        const error = normalizeError(err);
        logger.warn({ workspace, repo_slug, error }, 'list_pull_requests failed');
        return {
          content: [{ type: 'text', text: formatError(error) }],
          isError: true,
        };
      }
    }
  );
}
