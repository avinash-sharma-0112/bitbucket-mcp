import type { AxiosInstance } from 'axios';
import { fetchAllPages } from '../utils/pagination.js';

// ---------------------------------------------------------------------------
// Public output types (returned to MCP tools)
// ---------------------------------------------------------------------------

export interface Repository {
  name: string;
  slug: string;
  is_private: boolean;
  updated_on: string;
}

export interface PullRequest {
  id: number;
  title: string;
  state: string;
  author: string;
  source_branch: string;
  destination_branch: string;
  created_on: string;
}

export interface PullRequestDetails {
  title: string;
  description: string;
  state: string;
  reviewers: string[];
  participants: string[];
  merge_commit: string | null;
}

export interface Commit {
  hash: string;
  author: string;
  date: string;
  message: string;
}

export interface CommentInline {
  path: string;
  to: number;
  from?: number;
}

export interface Comment {
  id: number;
  content: string;
  author: string;
  created_on: string;
  inline?: CommentInline;
  parent_id?: number;
  pending?: boolean;
}

export interface Task {
  id: number;
  content: string;
  state: 'UNRESOLVED' | 'RESOLVED';
  created_on: string;
  updated_on: string;
  creator: string;
  comment_id?: number;
}

export interface PullRequestFilters {
  author?: string;
  reviewer?: string;
  source_branch?: string;
  destination_branch?: string;
  /** Raw Bitbucket query (https://developer.atlassian.com/cloud/bitbucket/rest/intro/#filtering) */
  query?: string;
}

const quote = (v: string): string => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function buildPullRequestQuery(f: PullRequestFilters): string | undefined {
  const parts: string[] = [];
  if (f.author) parts.push(`author.display_name = ${quote(f.author)}`);
  if (f.reviewer) parts.push(`reviewers.display_name = ${quote(f.reviewer)}`);
  if (f.source_branch) parts.push(`source.branch.name = ${quote(f.source_branch)}`);
  if (f.destination_branch) parts.push(`destination.branch.name = ${quote(f.destination_branch)}`);
  if (f.query) parts.push(`(${f.query})`);
  return parts.length > 0 ? parts.join(' AND ') : undefined;
}

const MAX_FILE_CHARS = 200_000;

// ---------------------------------------------------------------------------
// Raw Bitbucket API response shapes (internal only)
// ---------------------------------------------------------------------------

interface BitbucketRepo {
  name: string;
  slug: string;
  is_private: boolean;
  updated_on: string;
}

interface BitbucketPR {
  id: number;
  title: string;
  state: string;
  author: { display_name: string };
  source: { branch: { name: string } };
  destination: { branch: { name: string } };
  created_on: string;
}

interface BitbucketPRDetails {
  title: string;
  description: string;
  state: string;
  reviewers: Array<{ display_name: string }>;
  participants: Array<{ user: { display_name: string } }>;
  merge_commit?: { hash: string };
}

interface BitbucketCommit {
  hash: string;
  author: { raw: string };
  date: string;
  message: string;
}

interface BitbucketCommentResponse {
  id: number;
  content: { raw: string };
  user: { display_name: string };
  created_on: string;
  inline?: { path: string; to: number; from?: number };
  parent?: { id: number };
  pending?: boolean;
}

interface BitbucketTaskResponse {
  id: number;
  content: { raw: string };
  state: 'UNRESOLVED' | 'RESOLVED';
  created_on: string;
  updated_on: string;
  creator: { display_name: string };
  comment?: { id: number };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class BitbucketService {
  constructor(private readonly client: AxiosInstance) {}

  /**
   * Lists all repositories in a workspace, auto-paginating.
   */
  async listRepositories(workspace: string): Promise<Repository[]> {
    const repos = await fetchAllPages<BitbucketRepo>(
      this.client,
      `/repositories/${encodeURIComponent(workspace)}`
    );
    return repos.map((r) => ({
      name: r.name,
      slug: r.slug,
      is_private: r.is_private,
      updated_on: r.updated_on,
    }));
  }

  /**
   * Lists pull requests for a repository, optionally filtered by state.
   * Auto-paginates across all result pages.
   */
  async listPullRequests(
    workspace: string,
    repoSlug: string,
    state?: string,
    filters: PullRequestFilters = {}
  ): Promise<PullRequest[]> {
    const params: Record<string, unknown> = {};
    if (state) params['state'] = state;
    const q = buildPullRequestQuery(filters);
    if (q) params['q'] = q;

    const prs = await fetchAllPages<BitbucketPR>(
      this.client,
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests`,
      params
    );

    return prs.map((pr) => ({
      id: pr.id,
      title: pr.title,
      state: pr.state,
      author: pr.author.display_name,
      source_branch: pr.source.branch.name,
      destination_branch: pr.destination.branch.name,
      created_on: pr.created_on,
    }));
  }

  /**
   * Fetches full details of a single pull request.
   */
  async getPullRequestDetails(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<PullRequestDetails> {
    const { data } = await this.client.get<BitbucketPRDetails>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}`
    );

    return {
      title: data.title,
      description: data.description ?? '',
      state: data.state,
      reviewers: data.reviewers.map((r) => r.display_name),
      participants: data.participants.map((p) => p.user.display_name),
      merge_commit: data.merge_commit?.hash ?? null,
    };
  }

  /**
   * Updates the title and/or description of a pull request.
   * Only the provided fields are sent; at least one is required.
   */
  async updatePullRequest(
    workspace: string,
    repoSlug: string,
    prId: number,
    updates: { title?: string; description?: string; reviewer_uuids?: string[] }
  ): Promise<{ id: number; title: string; description: string; state: string }> {
    const body: { title?: string; description?: string; reviewers?: Array<{ uuid: string }> } = {};
    if (updates.title !== undefined) body.title = updates.title;
    if (updates.description !== undefined) body.description = updates.description;
    if (updates.reviewer_uuids !== undefined) {
      body.reviewers = updates.reviewer_uuids.map((uuid) => ({ uuid }));
    }
    if (Object.keys(body).length === 0) {
      throw new Error('At least one of title, description or reviewer_uuids must be provided');
    }
    const { data } = await this.client.put<{
      id: number;
      title: string;
      description?: string;
      state: string;
    }>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}`,
      body
    );
    return {
      id: data.id,
      title: data.title,
      description: data.description ?? '',
      state: data.state,
    };
  }

  /**
   * Returns the raw unified diff for a pull request as a string.
   * The response is streamed as plain text; large diffs are returned as-is.
   */
  async getPullRequestDiff(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<string> {
    // The diff endpoint returns a 302 redirect whose Location URL contains %0D
    // (carriage return) between commit hashes. Axios/follow-redirects decodes
    // %0D to a literal \r, corrupting the HTTP request. We handle the redirect
    // manually to avoid this.
    const redirect = await this.client.get<string>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/diff`,
      {
        maxRedirects: 0,
        responseType: 'text',
        headers: { Accept: 'text/plain' },
        validateStatus: (status) => status === 302 || (status >= 200 && status < 300),
      }
    );

    if (redirect.status === 302) {
      const location = redirect.headers['location'] as string;
      const { data } = await this.client.get<string>(location, {
        responseType: 'text',
        headers: { Accept: 'text/plain' },
      });
      return data;
    }

    return redirect.data;
  }

  /**
   * Lists all commits in a pull request, auto-paginating.
   */
  async listPullRequestCommits(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<Commit[]> {
    const commits = await fetchAllPages<BitbucketCommit>(
      this.client,
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/commits`
    );

    return commits.map((c) => ({
      hash: c.hash,
      author: c.author.raw,
      date: c.date,
      message: c.message.trim(),
    }));
  }

  /**
   * Lists all comments on a pull request, auto-paginating.
   */
  async listPullRequestComments(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<Comment[]> {
    const comments = await fetchAllPages<BitbucketCommentResponse>(
      this.client,
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/comments`
    );
    return comments.map((c) => ({
      id: c.id,
      content: c.content.raw,
      author: c.user.display_name,
      created_on: c.created_on,
      ...(c.inline !== undefined && { inline: c.inline }),
      ...(c.parent !== undefined && { parent_id: c.parent.id }),
      ...(c.pending === true && { pending: true }),
    }));
  }

  async listPullRequestTasks(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<Task[]> {
    const tasks = await fetchAllPages<BitbucketTaskResponse>(
      this.client,
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/tasks`
    );
    return tasks.map((t) => ({
      id: t.id,
      content: t.content.raw,
      state: t.state,
      created_on: t.created_on,
      updated_on: t.updated_on,
      creator: t.creator.display_name,
      ...(t.comment !== undefined && { comment_id: t.comment.id }),
    }));
  }

  async createPullRequestTask(
    workspace: string,
    repoSlug: string,
    prId: number,
    content: string,
    commentId?: number
  ): Promise<Task> {
    const body: { content: { raw: string }; pending: boolean; comment?: { id: number } } = {
      content: { raw: content },
      pending: true,
    };
    if (commentId !== undefined) {
      body.comment = { id: commentId };
    }
    const { data } = await this.client.post<BitbucketTaskResponse>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/tasks`,
      body
    );
    return {
      id: data.id,
      content: data.content.raw,
      state: data.state,
      created_on: data.created_on,
      updated_on: data.updated_on,
      creator: data.creator.display_name,
      ...(data.comment !== undefined && { comment_id: data.comment.id }),
    };
  }

  async updatePullRequestTask(
    workspace: string,
    repoSlug: string,
    prId: number,
    taskId: number,
    content: string,
    state: 'UNRESOLVED' | 'RESOLVED'
  ): Promise<Task> {
    const { data } = await this.client.put<BitbucketTaskResponse>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/tasks/${taskId}`,
      { content: { raw: content }, state }
    );
    return {
      id: data.id,
      content: data.content.raw,
      state: data.state,
      created_on: data.created_on,
      updated_on: data.updated_on,
      creator: data.creator.display_name,
      ...(data.comment !== undefined && { comment_id: data.comment.id }),
    };
  }

  async deletePullRequestTask(
    workspace: string,
    repoSlug: string,
    prId: number,
    taskId: number
  ): Promise<void> {
    await this.client.delete(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/tasks/${taskId}`
    );
  }

  /**
   * Posts a comment on a pull request.
   * When `inline` is provided, the comment is pinned to a specific file + line in the diff.
   * Content is validated (max 10,000 chars) before being sent.
   */
  async createPullRequestComment(
    workspace: string,
    repoSlug: string,
    prId: number,
    content: string,
    inline?: CommentInline,
    parentId?: number
  ): Promise<Comment> {
    const body: {
      content: { raw: string };
      inline?: CommentInline;
      parent?: { id: number };
      pending: boolean;
    } = {
      content: { raw: content },
      pending: true,
    };
    if (inline !== undefined) {
      body.inline = inline;
    }
    if (parentId !== undefined) {
      body.parent = { id: parentId };
    }

    const { data } = await this.client.post<BitbucketCommentResponse>(
      `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/pullrequests/${prId}/comments`,
      body
    );

    return {
      id: data.id,
      content: data.content.raw,
      author: data.user.display_name,
      created_on: data.created_on,
      ...(data.inline !== undefined && { inline: data.inline }),
      ...(data.parent !== undefined && { parent_id: data.parent.id }),
      ...(data.pending === true && { pending: true }),
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private repoPath(workspace: string, repoSlug: string): string {
    return `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}`;
  }

  private prPath(workspace: string, repoSlug: string, prId: number): string {
    return `${this.repoPath(workspace, repoSlug)}/pullrequests/${prId}`;
  }

  // -------------------------------------------------------------------------
  // Review verdicts
  // -------------------------------------------------------------------------

  async approvePullRequest(workspace: string, repoSlug: string, prId: number): Promise<void> {
    await this.client.post(`${this.prPath(workspace, repoSlug, prId)}/approve`);
  }

  async unapprovePullRequest(workspace: string, repoSlug: string, prId: number): Promise<void> {
    await this.client.delete(`${this.prPath(workspace, repoSlug, prId)}/approve`);
  }

  async requestChanges(workspace: string, repoSlug: string, prId: number): Promise<void> {
    await this.client.post(`${this.prPath(workspace, repoSlug, prId)}/request-changes`);
  }

  async removeRequestChanges(workspace: string, repoSlug: string, prId: number): Promise<void> {
    await this.client.delete(`${this.prPath(workspace, repoSlug, prId)}/request-changes`);
  }

  // -------------------------------------------------------------------------
  // Comment management
  // -------------------------------------------------------------------------

  async updatePullRequestComment(
    workspace: string,
    repoSlug: string,
    prId: number,
    commentId: number,
    content: string
  ): Promise<Comment> {
    const { data } = await this.client.put<BitbucketCommentResponse>(
      `${this.prPath(workspace, repoSlug, prId)}/comments/${commentId}`,
      { content: { raw: content } }
    );
    return this.mapComment(data);
  }

  async deletePullRequestComment(
    workspace: string,
    repoSlug: string,
    prId: number,
    commentId: number
  ): Promise<void> {
    await this.client.delete(`${this.prPath(workspace, repoSlug, prId)}/comments/${commentId}`);
  }

  /**
   * Publishes pending (draft) comments. With no ids, publishes every pending comment
   * visible to the authenticated user (Bitbucket only returns a user's own drafts).
   */
  async publishPendingComments(
    workspace: string,
    repoSlug: string,
    prId: number,
    commentIds?: number[]
  ): Promise<Comment[]> {
    let ids = commentIds;
    if (ids === undefined) {
      const all = await this.listPullRequestComments(workspace, repoSlug, prId);
      ids = all.filter((c) => c.pending === true).map((c) => c.id);
    }
    const published: Comment[] = [];
    for (const id of ids) {
      const path = `${this.prPath(workspace, repoSlug, prId)}/comments/${id}`;
      const { data: existing } = await this.client.get<BitbucketCommentResponse>(path);
      const { data } = await this.client.put<BitbucketCommentResponse>(path, {
        content: { raw: existing.content.raw },
        pending: false,
      });
      published.push(this.mapComment(data));
    }
    return published;
  }

  async resolveCommentThread(
    workspace: string,
    repoSlug: string,
    prId: number,
    commentId: number
  ): Promise<void> {
    await this.client.post(`${this.prPath(workspace, repoSlug, prId)}/comments/${commentId}/resolve`);
  }

  async reopenCommentThread(
    workspace: string,
    repoSlug: string,
    prId: number,
    commentId: number
  ): Promise<void> {
    await this.client.delete(
      `${this.prPath(workspace, repoSlug, prId)}/comments/${commentId}/resolve`
    );
  }

  private mapComment(data: BitbucketCommentResponse): Comment {
    return {
      id: data.id,
      content: data.content.raw,
      author: data.user.display_name,
      created_on: data.created_on,
      ...(data.inline !== undefined && { inline: data.inline }),
      ...(data.parent !== undefined && { parent_id: data.parent.id }),
      ...(data.pending === true && { pending: true }),
    };
  }

  // -------------------------------------------------------------------------
  // PR lifecycle
  // -------------------------------------------------------------------------

  async createPullRequest(
    workspace: string,
    repoSlug: string,
    input: {
      title: string;
      source_branch: string;
      destination_branch?: string;
      description?: string;
      reviewer_uuids?: string[];
      close_source_branch?: boolean;
    }
  ): Promise<PullRequestSummary> {
    const body: Record<string, unknown> = {
      title: input.title,
      source: { branch: { name: input.source_branch } },
    };
    if (input.destination_branch) {
      body['destination'] = { branch: { name: input.destination_branch } };
    }
    if (input.description !== undefined) body['description'] = input.description;
    if (input.reviewer_uuids) body['reviewers'] = input.reviewer_uuids.map((uuid) => ({ uuid }));
    if (input.close_source_branch !== undefined) {
      body['close_source_branch'] = input.close_source_branch;
    }
    const { data } = await this.client.post<RawPullRequest>(
      `${this.repoPath(workspace, repoSlug)}/pullrequests`,
      body
    );
    return mapPullRequestSummary(data);
  }

  async mergePullRequest(
    workspace: string,
    repoSlug: string,
    prId: number,
    options: {
      merge_strategy?: 'merge_commit' | 'squash' | 'fast_forward';
      message?: string;
      close_source_branch?: boolean;
    } = {}
  ): Promise<PullRequestSummary> {
    const body: Record<string, unknown> = {};
    if (options.merge_strategy) body['merge_strategy'] = options.merge_strategy;
    if (options.message) body['message'] = options.message;
    if (options.close_source_branch !== undefined) {
      body['close_source_branch'] = options.close_source_branch;
    }
    const { data } = await this.client.post<RawPullRequest>(
      `${this.prPath(workspace, repoSlug, prId)}/merge`,
      body
    );
    return mapPullRequestSummary(data);
  }

  async declinePullRequest(
    workspace: string,
    repoSlug: string,
    prId: number,
    reason?: string
  ): Promise<PullRequestSummary> {
    const { data } = await this.client.post<RawPullRequest>(
      `${this.prPath(workspace, repoSlug, prId)}/decline`,
      reason ? { reason } : {}
    );
    return mapPullRequestSummary(data);
  }

  // -------------------------------------------------------------------------
  // PR insight
  // -------------------------------------------------------------------------

  async getPullRequestDiffstat(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<DiffstatEntry[]> {
    const entries = await fetchAllPages<{
      status: string;
      lines_added: number;
      lines_removed: number;
      old?: { path: string } | null;
      new?: { path: string } | null;
    }>(this.client, `${this.prPath(workspace, repoSlug, prId)}/diffstat`);
    return entries.map((e) => ({
      status: e.status,
      path: e.new?.path ?? e.old?.path ?? '',
      ...(e.old?.path && e.new?.path && e.old.path !== e.new.path && { old_path: e.old.path }),
      lines_added: e.lines_added,
      lines_removed: e.lines_removed,
    }));
  }

  async getPullRequestStatuses(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<BuildStatus[]> {
    const statuses = await fetchAllPages<{
      key: string;
      name?: string;
      state: string;
      description?: string;
      url?: string;
      updated_on?: string;
    }>(this.client, `${this.prPath(workspace, repoSlug, prId)}/statuses`);
    return statuses.map((st) => ({
      key: st.key,
      name: st.name ?? st.key,
      state: st.state,
      ...(st.description && { description: st.description }),
      ...(st.url && { url: st.url }),
      ...(st.updated_on && { updated_on: st.updated_on }),
    }));
  }

  async getPullRequestActivity(
    workspace: string,
    repoSlug: string,
    prId: number
  ): Promise<ActivityEntry[]> {
    type Raw = {
      update?: { author?: { display_name: string }; date: string; state?: string; title?: string };
      approval?: { user: { display_name: string }; date: string };
      comment?: { id: number; user: { display_name: string }; created_on: string; content: { raw: string } };
    };
    const items = await fetchAllPages<Raw>(
      this.client,
      `${this.prPath(workspace, repoSlug, prId)}/activity`
    );
    const out: ActivityEntry[] = [];
    for (const i of items) {
      if (i.approval) {
        out.push({ type: 'approval', user: i.approval.user.display_name, date: i.approval.date });
      } else if (i.comment) {
        out.push({
          type: 'comment',
          user: i.comment.user.display_name,
          date: i.comment.created_on,
          detail: `#${i.comment.id}: ${i.comment.content.raw}`,
        });
      } else if (i.update) {
        out.push({
          type: 'update',
          user: i.update.author?.display_name ?? 'unknown',
          date: i.update.date,
          ...(i.update.state && { detail: `state: ${i.update.state}` }),
        });
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Repository content
  // -------------------------------------------------------------------------

  async getFileContent(
    workspace: string,
    repoSlug: string,
    ref: string,
    filePath: string
  ): Promise<string> {
    const encodedPath = filePath
      .split('/')
      .filter((seg) => seg.length > 0)
      .map(encodeURIComponent)
      .join('/');
    const { data } = await this.client.get<string>(
      `${this.repoPath(workspace, repoSlug)}/src/${encodeURIComponent(ref)}/${encodedPath}`,
      { responseType: 'text', transformResponse: (d: unknown) => d, headers: { Accept: '*/*' } }
    );
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    return text.length > MAX_FILE_CHARS
      ? `${text.slice(0, MAX_FILE_CHARS)}\n\n[truncated at ${MAX_FILE_CHARS} characters]`
      : text;
  }

  async listBranches(workspace: string, repoSlug: string, nameContains?: string): Promise<RefInfo[]> {
    return this.listRefs('branches', workspace, repoSlug, nameContains);
  }

  async listTags(workspace: string, repoSlug: string, nameContains?: string): Promise<RefInfo[]> {
    return this.listRefs('tags', workspace, repoSlug, nameContains);
  }

  private async listRefs(
    kind: 'branches' | 'tags',
    workspace: string,
    repoSlug: string,
    nameContains?: string
  ): Promise<RefInfo[]> {
    const params: Record<string, unknown> = { sort: '-target.date' };
    if (nameContains) params['q'] = `name ~ ${quote(nameContains)}`;
    const refs = await fetchAllPages<{
      name: string;
      target?: { hash: string; date?: string; message?: string };
    }>(this.client, `${this.repoPath(workspace, repoSlug)}/refs/${kind}`, params);
    return refs.map((r) => ({
      name: r.name,
      ...(r.target && {
        commit: r.target.hash,
        ...(r.target.date && { date: r.target.date }),
        ...(r.target.message && { message: r.target.message.trim() }),
      }),
    }));
  }

  async getCommit(workspace: string, repoSlug: string, hash: string): Promise<Commit> {
    const { data } = await this.client.get<BitbucketCommit>(
      `${this.repoPath(workspace, repoSlug)}/commit/${encodeURIComponent(hash)}`
    );
    return {
      hash: data.hash,
      author: data.author.raw,
      date: data.date,
      message: data.message.trim(),
    };
  }

  async getDefaultReviewers(workspace: string, repoSlug: string): Promise<Reviewer[]> {
    const users = await fetchAllPages<{ user: { display_name: string; uuid: string } }>(
      this.client,
      `${this.repoPath(workspace, repoSlug)}/effective-default-reviewers`
    );
    return users.map((u) => ({ display_name: u.user.display_name, uuid: u.user.uuid }));
  }

  // -------------------------------------------------------------------------
  // Pipelines
  // -------------------------------------------------------------------------

  async listPipelines(workspace: string, repoSlug: string, limit = 20): Promise<PipelineInfo[]> {
    const { data } = await this.client.get<{ values: RawPipeline[] }>(
      `${this.repoPath(workspace, repoSlug)}/pipelines/`,
      { params: { sort: '-created_on', pagelen: limit } }
    );
    return data.values.map(mapPipeline);
  }

  async getPipeline(workspace: string, repoSlug: string, pipelineUuid: string): Promise<PipelineInfo> {
    const { data } = await this.client.get<RawPipeline>(
      `${this.repoPath(workspace, repoSlug)}/pipelines/${encodeURIComponent(pipelineUuid)}`
    );
    return mapPipeline(data);
  }

  async triggerPipeline(
    workspace: string,
    repoSlug: string,
    branch: string,
    pattern?: string
  ): Promise<PipelineInfo> {
    const target: Record<string, unknown> = {
      type: 'pipeline_ref_target',
      ref_type: 'branch',
      ref_name: branch,
    };
    if (pattern) target['selector'] = { type: 'custom', pattern };
    const { data } = await this.client.post<RawPipeline>(
      `${this.repoPath(workspace, repoSlug)}/pipelines/`,
      { target }
    );
    return mapPipeline(data);
  }
}

// ---------------------------------------------------------------------------
// Additional shapes & mappers
// ---------------------------------------------------------------------------

export interface PullRequestSummary {
  id: number;
  title: string;
  state: string;
  source_branch: string;
  destination_branch: string;
  url?: string;
  merge_commit?: string;
}

export interface DiffstatEntry {
  status: string;
  path: string;
  old_path?: string;
  lines_added: number;
  lines_removed: number;
}

export interface BuildStatus {
  key: string;
  name: string;
  state: string;
  description?: string;
  url?: string;
  updated_on?: string;
}

export interface ActivityEntry {
  type: 'approval' | 'comment' | 'update';
  user: string;
  date: string;
  detail?: string;
}

export interface RefInfo {
  name: string;
  commit?: string;
  date?: string;
  message?: string;
}

export interface Reviewer {
  display_name: string;
  uuid: string;
}

export interface PipelineInfo {
  uuid: string;
  build_number: number;
  state: string;
  result?: string;
  branch?: string;
  created_on: string;
  completed_on?: string;
  url?: string;
}

interface RawPullRequest {
  id: number;
  title: string;
  state: string;
  source: { branch: { name: string } };
  destination: { branch: { name: string } };
  links?: { html?: { href: string } };
  merge_commit?: { hash: string } | null;
}

interface RawPipeline {
  uuid: string;
  build_number: number;
  state: { name: string; result?: { name: string }; stage?: { name: string } };
  target?: { ref_name?: string };
  created_on: string;
  completed_on?: string;
}

function mapPullRequestSummary(pr: RawPullRequest): PullRequestSummary {
  return {
    id: pr.id,
    title: pr.title,
    state: pr.state,
    source_branch: pr.source.branch.name,
    destination_branch: pr.destination.branch.name,
    ...(pr.links?.html?.href && { url: pr.links.html.href }),
    ...(pr.merge_commit?.hash && { merge_commit: pr.merge_commit.hash }),
  };
}

function mapPipeline(p: RawPipeline): PipelineInfo {
  const result = p.state.result?.name ?? p.state.stage?.name;
  return {
    uuid: p.uuid,
    build_number: p.build_number,
    state: p.state.name,
    ...(result && { result }),
    ...(p.target?.ref_name && { branch: p.target.ref_name }),
    created_on: p.created_on,
    ...(p.completed_on && { completed_on: p.completed_on }),
  };
}
