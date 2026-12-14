import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeError, formatError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export const repoShape = {
  workspace: z.string().min(1).describe('The Bitbucket workspace slug'),
  repo_slug: z.string().min(1).describe('The repository slug'),
};

export const prShape = {
  ...repoShape,
  pr_id: z.number().int().positive().describe('The pull request ID'),
};

/**
 * Registers a tool with the standard logging + error handling used across this server.
 * The handler returns either a string (sent as-is) or a JSON-serialisable value.
 */
export function defineTool<S extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  description: string,
  inputSchema: S,
  handler: (args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<unknown>
): void {
  server.registerTool(name, { description, inputSchema }, (async (
    args: z.objectOutputType<S, z.ZodTypeAny>
  ) => {
    const { workspace, repo_slug, pr_id } = args as Record<string, unknown>;
    logger.info({ workspace, repo_slug, pr_id }, `Executing ${name}`);
    try {
      const result = await handler(args);
      logger.info({ workspace, repo_slug, pr_id }, `${name} completed`);
      const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
      return { content: [{ type: 'text' as const, text }] };
    } catch (err) {
      const error = normalizeError(err);
      logger.warn({ workspace, repo_slug, pr_id, error }, `${name} failed`);
      return { content: [{ type: 'text' as const, text: formatError(error) }], isError: true };
    }
  }) as never);
}
