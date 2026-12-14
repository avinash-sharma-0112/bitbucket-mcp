import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BitbucketService } from '../services/bitbucket.service.js';
import { defineTool, prShape } from './define-tool.js';

const commentId = z.number().int().positive().describe('The comment ID (from list_pull_request_comments)');

/** Review verdicts and comment management. */
export function registerReviewTools(server: McpServer, service: BitbucketService): void {
  defineTool(server, 'approve_pull_request', 'Approve a pull request as the authenticated user.', prShape,
    async (a) => {
      await service.approvePullRequest(a.workspace, a.repo_slug, a.pr_id);
      return `PR #${a.pr_id} approved.`;
    });

  defineTool(server, 'unapprove_pull_request', 'Remove your approval from a pull request.', prShape,
    async (a) => {
      await service.unapprovePullRequest(a.workspace, a.repo_slug, a.pr_id);
      return `Approval removed from PR #${a.pr_id}.`;
    });

  defineTool(server, 'request_changes_pull_request',
    'Mark a pull request as "changes requested" as the authenticated user.', prShape,
    async (a) => {
      await service.requestChanges(a.workspace, a.repo_slug, a.pr_id);
      return `Changes requested on PR #${a.pr_id}.`;
    });

  defineTool(server, 'remove_request_changes_pull_request',
    'Withdraw your "changes requested" verdict on a pull request.', prShape,
    async (a) => {
      await service.removeRequestChanges(a.workspace, a.repo_slug, a.pr_id);
      return `Change request withdrawn on PR #${a.pr_id}.`;
    });

  defineTool(server, 'update_pull_request_comment',
    'Edit the text of an existing PR comment (only your own comments can be edited).',
    { ...prShape, comment_id: commentId, content: z.string().min(1).max(10_000).describe('New comment body (markdown)') },
    (a) => service.updatePullRequestComment(a.workspace, a.repo_slug, a.pr_id, a.comment_id, a.content));

  defineTool(server, 'delete_pull_request_comment',
    'Delete a PR comment (only your own comments can be deleted).',
    { ...prShape, comment_id: commentId },
    async (a) => {
      await service.deletePullRequestComment(a.workspace, a.repo_slug, a.pr_id, a.comment_id);
      return `Comment ${a.comment_id} deleted.`;
    });

  defineTool(server, 'publish_pending_comments',
    'Publish (submit) pending/draft review comments so other people can see them. ' +
      'Comments are created as drafts by create_pull_request_comment and create_inline_pull_request_comment. ' +
      'Omit comment_ids to publish all of your pending comments on the PR.',
    {
      ...prShape,
      comment_ids: z.array(z.number().int().positive()).optional()
        .describe('Specific comment IDs to publish. Defaults to all pending comments.'),
    },
    async (a) => {
      const published = await service.publishPendingComments(a.workspace, a.repo_slug, a.pr_id, a.comment_ids);
      return published.length === 0 ? 'No pending comments to publish.' : published;
    });

  defineTool(server, 'resolve_comment_thread', 'Mark an inline comment thread as resolved.',
    { ...prShape, comment_id: commentId },
    async (a) => {
      await service.resolveCommentThread(a.workspace, a.repo_slug, a.pr_id, a.comment_id);
      return `Thread ${a.comment_id} resolved.`;
    });

  defineTool(server, 'reopen_comment_thread', 'Reopen a previously resolved comment thread.',
    { ...prShape, comment_id: commentId },
    async (a) => {
      await service.reopenCommentThread(a.workspace, a.repo_slug, a.pr_id, a.comment_id);
      return `Thread ${a.comment_id} reopened.`;
    });
}
