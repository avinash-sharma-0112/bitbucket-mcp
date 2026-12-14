import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BitbucketService } from '../services/bitbucket.service.js';
import { defineTool, repoShape } from './define-tool.js';

const nameFilter = z.string().min(1).optional().describe('Only return names containing this text');

/** Repository content, refs, default reviewers and pipelines. */
export function registerRepoTools(server: McpServer, service: BitbucketService): void {
  defineTool(server, 'get_file_content',
    'Read a file from the repository at a given branch, tag or commit. Use it for full-file context around a diff hunk. Large files are truncated.',
    {
      ...repoShape,
      ref: z.string().min(1).describe('Branch name, tag or commit hash (for a PR, use its source branch or head commit)'),
      file_path: z.string().min(1).describe('Path relative to the repo root, e.g. "src/server.ts"'),
    },
    (a) => service.getFileContent(a.workspace, a.repo_slug, a.ref, a.file_path));

  defineTool(server, 'list_branches', 'List branches in a repository (most recently updated first).',
    { ...repoShape, name_contains: nameFilter },
    (a) => service.listBranches(a.workspace, a.repo_slug, a.name_contains));

  defineTool(server, 'list_tags', 'List tags in a repository (most recent first).',
    { ...repoShape, name_contains: nameFilter },
    (a) => service.listTags(a.workspace, a.repo_slug, a.name_contains));

  defineTool(server, 'get_commit', 'Get a single commit by hash.',
    { ...repoShape, hash: z.string().min(4).describe('Commit hash (full or abbreviated)') },
    (a) => service.getCommit(a.workspace, a.repo_slug, a.hash));

  defineTool(server, 'get_default_reviewers',
    'List the default reviewers (with UUIDs) configured for a repository. Pass the UUIDs to create_pull_request or update_pull_request.',
    repoShape, (a) => service.getDefaultReviewers(a.workspace, a.repo_slug));

  defineTool(server, 'list_pipelines', 'List recent Bitbucket Pipelines runs for a repository, newest first.',
    { ...repoShape, limit: z.number().int().min(1).max(100).optional().describe('Max runs to return (default 20)') },
    (a) => service.listPipelines(a.workspace, a.repo_slug, a.limit));

  defineTool(server, 'get_pipeline', 'Get the state and result of one pipeline run.',
    { ...repoShape, pipeline_uuid: z.string().min(1).describe('Pipeline UUID (from list_pipelines)') },
    (a) => service.getPipeline(a.workspace, a.repo_slug, a.pipeline_uuid));

  defineTool(server, 'trigger_pipeline',
    'Start a pipeline run on a branch. This runs CI/CD and may deploy: only call when the user explicitly asked; set confirm to true.',
    {
      ...repoShape,
      confirm: z.literal(true).describe('Must be true. Confirms the user explicitly asked to trigger a pipeline.'),
      branch: z.string().min(1).describe('Branch to run the pipeline on'),
      custom_pipeline: z.string().min(1).optional()
        .describe('Name of a custom pipeline from bitbucket-pipelines.yml. Omit for the branch default.'),
    },
    (a) => service.triggerPipeline(a.workspace, a.repo_slug, a.branch, a.custom_pipeline));
}
