import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosInstance } from 'axios';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { BitbucketService } from '../src/services/bitbucket.service.js';

// Config is read at import time; use dummy credentials (no network calls are made).
process.env['BITBUCKET_USERNAME'] ??= 'test-user';
process.env['BITBUCKET_APP_PASSWORD'] ??= 'test-password';
const { registerReviewTools } = await import('../src/tools/review-tools.js');
const { registerPrLifecycleTools } = await import('../src/tools/pr-lifecycle-tools.js');
const { registerRepoTools } = await import('../src/tools/repo-tools.js');

type Call = { method: string; url: string; body?: unknown; params?: unknown };

function fakeClient(responses: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const handle = (method: string) => async (url: string, a?: unknown, b?: unknown) => {
    const isBody = method === 'post' || method === 'put';
    calls.push({
      method,
      url,
      ...(isBody ? { body: a } : { params: (a as { params?: unknown } | undefined)?.params }),
      ...(b !== undefined && !isBody && { params: b }),
    });
    return { data: responses[`${method} ${url}`] ?? { values: [] } };
  };
  const client = {
    get: handle('get'),
    post: handle('post'),
    put: handle('put'),
    delete: handle('delete'),
  } as unknown as AxiosInstance;
  return { client, calls };
}

const base = '/repositories/acme/api/pullrequests/7';

test('approve / request-changes / resolve hit the right endpoints', async () => {
  const { client, calls } = fakeClient();
  const s = new BitbucketService(client);
  await s.approvePullRequest('acme', 'api', 7);
  await s.unapprovePullRequest('acme', 'api', 7);
  await s.requestChanges('acme', 'api', 7);
  await s.removeRequestChanges('acme', 'api', 7);
  await s.resolveCommentThread('acme', 'api', 7, 5);
  await s.reopenCommentThread('acme', 'api', 7, 5);
  await s.deletePullRequestComment('acme', 'api', 7, 5);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    [
      `post ${base}/approve`,
      `delete ${base}/approve`,
      `post ${base}/request-changes`,
      `delete ${base}/request-changes`,
      `post ${base}/comments/5/resolve`,
      `delete ${base}/comments/5/resolve`,
      `delete ${base}/comments/5`,
    ]
  );
});

test('publishPendingComments publishes only pending comments with original content', async () => {
  const comment = (id: number, pending?: boolean) => ({
    id,
    content: { raw: `c${id}` },
    user: { display_name: 'Ada' },
    created_on: 't',
    ...(pending && { pending }),
  });
  const { client, calls } = fakeClient({
    [`get ${base}/comments`]: { values: [comment(1, true), comment(2), comment(3, true)] },
    [`get ${base}/comments/1`]: comment(1, true),
    [`get ${base}/comments/3`]: comment(3, true),
    [`put ${base}/comments/1`]: comment(1),
    [`put ${base}/comments/3`]: comment(3),
  });
  const out = await new BitbucketService(client).publishPendingComments('acme', 'api', 7);
  assert.deepEqual(out.map((c) => c.id), [1, 3]);
  const puts = calls.filter((c) => c.method === 'put');
  assert.deepEqual(puts[0]?.body, { content: { raw: 'c1' }, pending: false });
  assert.equal(puts.length, 2);
});

test('createPullRequest / merge / decline build correct bodies', async () => {
  const pr = {
    id: 7, title: 'T', state: 'OPEN',
    source: { branch: { name: 'feat' } }, destination: { branch: { name: 'main' } },
  };
  const { client, calls } = fakeClient({
    'post /repositories/acme/api/pullrequests': pr,
    [`post ${base}/merge`]: pr,
    [`post ${base}/decline`]: pr,
  });
  const s = new BitbucketService(client);
  await s.createPullRequest('acme', 'api', {
    title: 'T', source_branch: 'feat', reviewer_uuids: ['{u1}'], close_source_branch: true,
  });
  assert.deepEqual(calls[0]?.body, {
    title: 'T',
    source: { branch: { name: 'feat' } },
    reviewers: [{ uuid: '{u1}' }],
    close_source_branch: true,
  });
  await s.mergePullRequest('acme', 'api', 7, { merge_strategy: 'squash' });
  assert.deepEqual(calls[1]?.body, { merge_strategy: 'squash' });
  await s.declinePullRequest('acme', 'api', 7, 'stale');
  assert.deepEqual(calls[2]?.body, { reason: 'stale' });
});

test('listPullRequests builds a q filter and escapes quotes', async () => {
  const { client, calls } = fakeClient();
  await new BitbucketService(client).listPullRequests('acme', 'api', 'OPEN', {
    author: 'Ada "A" L',
    source_branch: 'feat',
    query: 'title ~ "x"',
  });
  const params = calls[0]?.params as { q: string; state: string };
  assert.equal(params.state, 'OPEN');
  assert.equal(
    params.q,
    'author.display_name = "Ada \\"A\\" L" AND source.branch.name = "feat" AND (title ~ "x")'
  );
});

test('diffstat, statuses, activity are mapped', async () => {
  const { client } = fakeClient({
    [`get ${base}/diffstat`]: { values: [{ status: 'renamed', lines_added: 2, lines_removed: 1, old: { path: 'a.ts' }, new: { path: 'b.ts' } }] },
    [`get ${base}/statuses`]: { values: [{ key: 'ci', state: 'SUCCESSFUL', url: 'u' }] },
    [`get ${base}/activity`]: { values: [{ approval: { user: { display_name: 'Ada' }, date: 'd' } }] },
  });
  const s = new BitbucketService(client);
  assert.deepEqual(await s.getPullRequestDiffstat('acme', 'api', 7), [
    { status: 'renamed', path: 'b.ts', old_path: 'a.ts', lines_added: 2, lines_removed: 1 },
  ]);
  assert.deepEqual(await s.getPullRequestStatuses('acme', 'api', 7), [
    { key: 'ci', name: 'ci', state: 'SUCCESSFUL', url: 'u' },
  ]);
  assert.deepEqual(await s.getPullRequestActivity('acme', 'api', 7), [
    { type: 'approval', user: 'Ada', date: 'd' },
  ]);
});

test('getFileContent encodes path segments', async () => {
  const { client, calls } = fakeClient({
    'get /repositories/acme/api/src/feat%2Fx/src/a%20b.ts': 'hello',
  });
  const text = await new BitbucketService(client).getFileContent('acme', 'api', 'feat/x', 'src/a b.ts');
  assert.equal(text, 'hello');
  assert.equal(calls[0]?.url, '/repositories/acme/api/src/feat%2Fx/src/a%20b.ts');
});

test('tools register over MCP and destructive tools require confirm', async () => {
  const { client: http, calls } = fakeClient();
  const service = new BitbucketService(http);
  const server = new McpServer({ name: 't', version: '1' });
  registerReviewTools(server, service);
  registerPrLifecycleTools(server, service);
  registerRepoTools(server, service);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(st), mcp.connect(ct)]);

  const names = (await mcp.listTools()).tools.map((t) => t.name);
  for (const n of [
    'approve_pull_request', 'unapprove_pull_request', 'request_changes_pull_request',
    'remove_request_changes_pull_request', 'update_pull_request_comment',
    'delete_pull_request_comment', 'publish_pending_comments', 'resolve_comment_thread',
    'reopen_comment_thread', 'create_pull_request', 'merge_pull_request', 'decline_pull_request',
    'get_pull_request_diffstat', 'get_pull_request_statuses', 'get_pull_request_activity',
    'get_file_content', 'list_branches', 'list_tags', 'get_commit', 'get_default_reviewers',
    'list_pipelines', 'get_pipeline', 'trigger_pipeline',
  ]) {
    assert.ok(names.includes(n), `missing tool ${n}`);
  }

  const ok = await mcp.callTool({
    name: 'approve_pull_request',
    arguments: { workspace: 'acme', repo_slug: 'api', pr_id: 7 },
  });
  assert.notEqual(ok.isError, true);
  assert.equal(calls.at(-1)?.url, `${base}/approve`);

  const before = calls.length;
  const denied = await mcp.callTool({
    name: 'merge_pull_request',
    arguments: { workspace: 'acme', repo_slug: 'api', pr_id: 7 },
  });
  assert.equal(denied.isError, true);
  assert.equal(calls.length, before, 'merge must not hit the API without confirm');
});
